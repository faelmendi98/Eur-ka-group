import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createSharedBoardsHttpHandler } from "../worker/shared-boards-http.ts";

const root = "/api/v1/global-projects/p1/boards";
const local = { id: "local", name: "Board", summary: "", pages: [] };
const payload = { document: local, browserId: "browser", importKey: "key" };

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE global_projects (id TEXT PRIMARY KEY); INSERT INTO global_projects VALUES ('p1'), ('p2');");
  sqlite.exec(readFileSync(new URL("../drizzle/0019_shared_boards.sql", import.meta.url), "utf8"));
  const handler = createSharedBoardsHttpHandler({
    dialect: "sqlite",
    db: {
      async first(sql, values) { return sqlite.prepare(sql).get(...values) ?? null; },
      async all(sql, values) { return sqlite.prepare(sql).all(...values); },
    },
    // Test double only; production must authenticate server-side.
    async authenticate(request) { return request.headers.get("x-test-user") || new Response("unauthenticated", { status: 401 }); },
    async allowMutation(request) { return request.headers.get("origin") === "https://example.test"; },
    async authorize(user, project, access) {
      return project === "p1" && ["alice", "bob", "reader"].includes(user) && (access === "read" || user !== "reader");
    },
  });
  async function send(path, { method = "GET", user = "alice", body, origin = "https://example.test", headers = {} } = {}) {
    const requestHeaders = new Headers(headers);
    if (user) requestHeaders.set("x-test-user", user);
    if (origin) requestHeaders.set("origin", origin);
    if (body !== undefined && !requestHeaders.has("content-type")) requestHeaders.set("content-type", "application/json");
    const response = await handler(new Request(`https://example.test${path}`, {
      method, headers: requestHeaders, ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
    }));
    return response;
  }
  return { sqlite, send, handler };
}

test("routes : import idempotent, verrou, révision, renouvellement et suppression", async () => {
  const { sqlite, send } = setup();
  try {
    const imported = await send(`${root}/import`, { method: "POST", body: payload });
    assert.equal(imported.status, 200);
    assert.equal(imported.headers.get("cache-control"), "no-store");
    const { board } = await imported.json();
    const again = await send(`${root}/import`, { method: "POST", body: payload });
    assert.equal((await again.json()).board.id, board.id);
    const divergent = await send(`${root}/import`, { method: "POST", body: { ...payload, document: { ...local, name: "Autre" }, browserId: "browser-2", importKey: "key-2" } });
    assert.notEqual((await divergent.json()).board.id, board.id);

    const path = `${root}/${encodeURIComponent(board.id)}`;
    const lockResponse = await send(`${path}/lock`, { method: "POST" });
    const { token, expiresAt } = await lockResponse.json();
    assert.equal(lockResponse.status, 200);
    assert.ok(token && expiresAt > 0);
    assert.equal((await send(`${path}/lock`, { method: "POST", user: "bob" })).status, 409);
    assert.equal((await send(`${path}/lock/renew`, { method: "POST", user: "bob", body: { token } })).status, 409);
    assert.equal((await send(`${path}/lock/renew`, { method: "POST", body: { token } })).status, 200);
    assert.equal((await send(path, { method: "PUT", user: "bob", body: { token, revision: 1, document: board.document } })).status, 409);
    const saved = await send(path, { method: "PUT", body: { token, revision: 1, document: { ...board.document, name: "Modifié" } } });
    assert.equal((await saved.json()).board.revision, 2);
    assert.equal((await send(path, { method: "PUT", body: { token, revision: 1, document: board.document } })).status, 409);
    assert.equal((await send(path, { method: "DELETE", body: { token, revision: 1 } })).status, 409);
    assert.equal((await send(path, { method: "DELETE", body: { token, revision: 2 } })).status, 200);
    const listing = await (await send(root, { user: "reader" })).json();
    assert.equal(listing.boards.length, 1);
    assert.ok(!JSON.stringify(listing).includes(token));
    assert.equal((await send(`${root}/import`, { method: "POST", body: payload })).status, 409);
  } finally { sqlite.close(); }
});

test("authentification, droits, origine et isolation projet", async () => {
  const { sqlite, send } = setup();
  try {
    assert.equal((await send(root, { user: "" })).status, 401);
    assert.equal((await send(root, { user: "intruder" })).status, 403);
    assert.equal((await send("/api/v1/global-projects/p2/boards")).status, 403);
    assert.equal((await send(`${root}/import`, { method: "POST", user: "reader", body: payload })).status, 403);
    assert.equal((await send(`${root}/import`, { method: "POST", body: payload, origin: "https://evil.test" })).status, 403);
    assert.equal((await send(`${root}/import`, { method: "POST", body: payload, origin: "" })).status, 403);
    assert.equal((await send(root, { method: "POST" })).status, 405);
    assert.equal((await send(`${root}/x/unknown`, { method: "POST" })).status, 404);
    assert.equal((await send("/api/v1/global-projects/p%2F1/boards")).status, 400);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM shared_boards").get().n, 0);
  } finally { sqlite.close(); }
});

test("expiration, libération et entrées HTTP invalides", async () => {
  const { sqlite, send, handler } = setup();
  try {
    assert.equal(await handler(new Request("https://example.test/api/v1/other")), null);
    assert.equal((await send(`${root}/import`, { method: "POST", body: "{" })).status, 400);
    assert.equal((await send(`${root}/import`, { method: "POST", body: "{}", headers: { "content-type": "text/plain" } })).status, 415);
    assert.equal((await send(`${root}/import`, { method: "POST", body: " ".repeat(6 * 1024 * 1024 + 1) })).status, 413);
    const board = (await (await send(`${root}/import`, { method: "POST", body: payload })).json()).board;
    const path = `${root}/${board.id}`;
    const lock = await (await send(`${path}/lock`, { method: "POST" })).json();
    assert.equal((await send(path, { method: "PUT", body: { token: lock.token, revision: "1", document: board.document } })).status, 400);
    sqlite.prepare("UPDATE shared_boards SET lock_expires_at=0 WHERE id=?").run(board.id);
    assert.equal((await send(`${path}/lock/renew`, { method: "POST", body: { token: lock.token } })).status, 409);
    assert.equal((await send(path, { method: "DELETE", body: { token: lock.token, revision: 1 } })).status, 409);
    const next = await (await send(`${path}/lock`, { method: "POST", user: "bob" })).json();
    assert.equal((await send(`${path}/lock/release`, { method: "POST", user: "bob", body: { token: next.token } })).status, 200);
    assert.equal((await send(`${path}/lock`, { method: "POST" })).status, 200);
  } finally { sqlite.close(); }
});

test("les erreurs internes ne divulguent pas les détails", async () => {
  const handler = createSharedBoardsHttpHandler({
    dialect: "sqlite",
    db: { async first() { throw new Error("secret"); }, async all() { throw new Error("secret"); } },
    async authenticate() { return "alice"; },
    async allowMutation() { return true; },
    async authorize() { return true; },
  });
  const response = await handler(new Request(`https://example.test${root}`));
  assert.equal(response.status, 500);
  assert.equal((await response.json()).code, "internal_error");
});
