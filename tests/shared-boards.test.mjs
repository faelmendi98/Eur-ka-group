import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createSharedBoardsService } from "../worker/shared-boards.ts";
import { importLocalBoardsAutomatically } from "../worker/shared-boards-client.ts";

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE global_projects (id TEXT PRIMARY KEY); INSERT INTO global_projects VALUES ('p1'), ('p2');");
  sqlite.exec(readFileSync(new URL("../drizzle/0019_shared_boards.sql", import.meta.url), "utf8"));
  const db = {
    async first(sql, params) { return sqlite.prepare(sql).get(...params) ?? null; },
    async all(sql, params) { return sqlite.prepare(sql).all(...params); },
  };
  const service = createSharedBoardsService({
    db, dialect: "sqlite",
    authorize: async (user, project, access) => user !== "blocked" && project === "p1" && (user !== "reader" || access === "read"),
  });
  return { sqlite, service };
}

const local = { id: "local-1", name: "Original", summary: "", pages: [{ id: "page", title: "Page", blocks: [{ id: "image", type: "image", content: "data:image/png;base64,abc" }] }] };
const rejects = (promise, code) => assert.rejects(promise, error => error.code === code);
const identity = { browserId: "browser-a", importKey: "import-a" };

test("import conserve chaque copie divergente et ne modifie pas les données locales", async () => {
  const { sqlite, service } = setup();
  try {
    const snapshot = JSON.stringify(local);
    const first = await service.importLocalBoard("alice", "p1", local, identity);
    const second = await service.importLocalBoard("alice", "p1", { ...local, name: "Divergent" }, { browserId: "browser-b", importKey: "import-b" });
    assert.notEqual(first.id, second.id);
    assert.equal(first.sourceBoardId, local.id);
    assert.equal(first.document.id, first.id);
    assert.deepEqual(first.document.pages, local.pages);
    assert.equal(second.document.name, "Divergent");
    assert.equal(JSON.stringify(local), snapshot);
    assert.equal((await service.list("reader", "p1")).length, 2);
    await rejects(service.importLocalBoard("reader", "p1", local, identity), "forbidden");
    await rejects(service.list("blocked", "p1"), "forbidden");
    await rejects(service.list("alice", "p2"), "forbidden");
  } finally { sqlite.close(); }
});

test("verrou exclusif, révision, expiration et contrôle de propriété atomiques", async () => {
  const { sqlite, service } = setup();
  try {
    const board = await service.importLocalBoard("alice", "p1", local, identity);
    const [a, b] = await Promise.allSettled([
      service.acquire("alice", "p1", board.id),
      service.acquire("bob", "p1", board.id),
    ]);
    assert.equal(a.status, "fulfilled");
    assert.equal(b.status, "rejected");
    assert.equal(b.reason.code, "conflict");
    const lock = a.value;
    await rejects(service.save("bob", "p1", board.id, lock.token, 1, board.document), "conflict");
    await rejects(service.release("bob", "p1", board.id, lock.token), "conflict");
    const saved = await service.save("alice", "p1", board.id, lock.token, 1, { ...board.document, name: "Modifié" });
    assert.equal(saved.revision, 2);
    await rejects(service.save("alice", "p1", board.id, lock.token, 1, board.document), "conflict");
    assert.ok((await service.renew("alice", "p1", board.id, lock.token)).expiresAt >= lock.expiresAt);
    sqlite.prepare("UPDATE shared_boards SET lock_expires_at=0 WHERE id=?").run(board.id);
    await rejects(service.renew("alice", "p1", board.id, lock.token), "conflict");
    await rejects(service.save("alice", "p1", board.id, lock.token, 2, saved.document), "conflict");
    const next = await service.acquire("bob", "p1", board.id);
    await rejects(service.release("alice", "p1", board.id, lock.token), "conflict");
    await service.release("bob", "p1", board.id, next.token);
    assert.ok((await service.acquire("alice", "p1", board.id)).token);
    assert.equal((await service.list("alice", "p1"))[0].document.name, "Modifié");
  } finally { sqlite.close(); }
});

test("validation et isolation des projets", async () => {
  const { sqlite, service } = setup();
  try {
    await rejects(service.importLocalBoard("alice", "p1", { id: "x", pages: [] }, identity), "invalid");
    const board = await service.importLocalBoard("alice", "p1", local, identity);
    const lock = await service.acquire("alice", "p1", board.id);
    await rejects(service.save("alice", "p1", board.id, lock.token, 1, { ...board.document, id: "other" }), "invalid");
    await rejects(service.save("alice", "p1", board.id, lock.token, 0, board.document), "invalid");
    await rejects(service.acquire("alice", "p2", board.id), "forbidden");
  } finally { sqlite.close(); }
});

test("import idempotent concurrent, clé unique et divergence du même navigateur", async () => {
  const { sqlite, service } = setup();
  try {
    const [a, b] = await Promise.all([
      service.importLocalBoard("alice", "p1", local, identity),
      service.importLocalBoard("alice", "p1", { summary: local.summary, pages: local.pages, name: local.name, id: local.id }, identity),
    ]);
    assert.equal(a.id, b.id);
    await rejects(service.importLocalBoard("alice", "p1", { ...local, name: "Changé" }, identity), "conflict");
    await rejects(service.importLocalBoard("alice", "p1", { ...local, id: "local-2" }, identity), "conflict");
    await rejects(service.importLocalBoard("alice", "p1", local, { ...identity, importKey: "other" }), "conflict");
    const lock = await service.acquire("alice", "p1", a.id);
    const saved = await service.save("alice", "p1", a.id, lock.token, 1, { ...a.document, name: "Serveur" });
    assert.deepEqual(await service.importLocalBoard("alice", "p1", local, identity), saved);
    assert.equal((await service.list("alice", "p1")).length, 1);
  } finally { sqlite.close(); }
});

test("suppression sous verrou et révision, sans résurrection à la reprise", async () => {
  const { sqlite, service } = setup();
  try {
    const board = await service.importLocalBoard("alice", "p1", local, identity);
    const lock = await service.acquire("alice", "p1", board.id);
    await rejects(service.delete("reader", "p1", board.id, lock.token, 1), "forbidden");
    await rejects(service.delete("bob", "p1", board.id, lock.token, 1), "conflict");
    await rejects(service.delete("alice", "p1", board.id, "bad", 1), "conflict");
    await rejects(service.delete("alice", "p1", board.id, lock.token, 2), "conflict");
    sqlite.prepare("UPDATE shared_boards SET lock_expires_at=0 WHERE id=?").run(board.id);
    await rejects(service.delete("alice", "p1", board.id, lock.token, 1), "conflict");
    const newLock = await service.acquire("bob", "p1", board.id);
    await service.delete("bob", "p1", board.id, newLock.token, 1);
    assert.deepEqual(await service.list("alice", "p1"), []);
    await rejects(service.acquire("alice", "p1", board.id), "conflict");
    await rejects(service.save("bob", "p1", board.id, newLock.token, 1, board.document), "conflict");
    await rejects(service.importLocalBoard("alice", "p1", local, identity), "conflict");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM shared_boards").get().n, 1);
  } finally { sqlite.close(); }
});

test("migration automatique : réponse perdue, snapshot persistant et données locales inchangées", async () => {
  const { sqlite, service } = setup();
  const data = new Map([["eureka-project-boards:p1", JSON.stringify([local])]]);
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  let loseResponse = true;
  const deps = {
    storage,
    withProjectLock: async (_project, work) => work(),
    send: async (project, board, ids) => {
      const result = await service.importLocalBoard("alice", project, board, ids);
      if (loseResponse) { loseResponse = false; throw new Error("réponse perdue"); }
      return result;
    },
  };
  try {
    const before = data.get("eureka-project-boards:p1");
    await assert.rejects(importLocalBoardsAutomatically("p1", deps), /réponse perdue/);
    assert.equal(data.get("eureka-project-boards:p1"), before);
    data.set("eureka-project-boards:p1", JSON.stringify([{ ...local, name: "Modification locale" }]));
    const [resumed] = await importLocalBoardsAutomatically("p1", deps);
    assert.equal(resumed.localChanged, true);
    assert.equal(resumed.result.document.name, "Original");
    assert.equal(JSON.parse(data.get("eureka-project-boards:p1"))[0].name, "Modification locale");
    assert.equal((await service.list("alice", "p1")).length, 1);
  } finally { sqlite.close(); }
});

test("erreur de stockage : aucune requête et aucun changement aux boards locaux", async () => {
  const raw = JSON.stringify([local]);
  let sent = false;
  const deps = {
    storage: {
      getItem: key => key === "eureka-project-boards:p1" ? raw : null,
      setItem: () => { throw new Error("quota"); },
    },
    withProjectLock: async (_project, work) => work(),
    send: async () => { sent = true; },
  };
  await assert.rejects(importLocalBoardsAutomatically("p1", deps), /quota/);
  assert.equal(sent, false);
  assert.equal(deps.storage.getItem("eureka-project-boards:p1"), raw);
});

test("migration PostgreSQL préparée avec accès direct restreint", () => {
  const migration = readFileSync(new URL("../supabase/migrations/0020_shared_boards.sql", import.meta.url), "utf8");
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(migration, /REVOKE ALL ON public\.shared_boards FROM anon, authenticated/i);
});
