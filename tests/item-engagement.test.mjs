import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { createItemEngagement, handleItemEngagementRequest, zurichDeadlineReminderAt } from "../worker/item-engagement.ts";

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../drizzle/0021_item_engagement.sql", import.meta.url), "utf8"));
  sqlite.exec(`
    CREATE TABLE global_project_tasks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, due_at TEXT, status TEXT NOT NULL DEFAULT 'todo', subject TEXT);
    CREATE TABLE global_project_task_subjects (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL);
  `);
  sqlite.exec(readFileSync(new URL("../drizzle/0023_task_deadline_reminders.sql", import.meta.url), "utf8"));
  const db = {
    async all(sql, values) { return sqlite.prepare(sql).all(...values); },
    async run(sql, values) { sqlite.prepare(sql).run(...values); },
  };
  const access = new Set(["alice:p", "bob:p", "alice:q"]);
  let time = new Date("2026-03-28T07:59:59.999Z");
  const dependencies = {
    db,
    canAccess: async (user, item) => access.has(`${user}:${item.projectId}`),
    now: () => time,
    getLabel: async (_user, item) => `Label ${item.id}`,
  };
  return { sqlite, dependencies, service: createItemEngagement(dependencies), access, setTime: value => { time = new Date(value); } };
}
const project = { projectId: "p", kind: "project", id: "p" };
const task = { projectId: "p", kind: "task", id: "t" };

test("HTTP contrat, isolation des éléments et retrait des droits", async () => {
  const { dependencies, service, access } = setup();
  const request = (method, body) => new Request("https://example.test/api/v1/item-engagement", { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  const put = await handleItemEngagementRequest(request("PUT", { projectId: "p", kind: "project", itemId: "p", label: "non fiable", subscribed: true, pinned: true }), "alice", dependencies);
  assert.equal(put.status, 200);
  assert.deepEqual(await put.json(), { item: { projectId: "p", kind: "project", itemId: "p", label: "Label p", subscribed: true, pinned: true } });
  await service.setPreferences("alice", task, { subscribed: false, pinned: true });
  assert.deepEqual(await service.getPreferences("bob", project), { subscribed: false, pinned: false });
  let get = await handleItemEngagementRequest(request("GET"), "alice", dependencies);
  assert.equal((await get.json()).items.length, 2);
  access.delete("alice:p");
  get = await handleItemEngagementRequest(request("GET"), "alice", dependencies);
  assert.deepEqual(await get.json(), { items: [] });
  assert.equal((await handleItemEngagementRequest(request("PUT", { projectId: "p", kind: "project", itemId: "p", subscribed: false, pinned: false }), "alice", dependencies)).status, 404);
  await assert.rejects(service.getPreferences("alice", task), /not_found/);
  await assert.rejects(service.setPreferences("alice", task, { subscribed: false, pinned: false }), /not_found/);
});

test("événements idempotents, notifications privées et droits revérifiés", async () => {
  const { service, access, sqlite } = setup();
  await service.setPreferences("alice", task, { subscribed: true, pinned: false });
  await service.setPreferences("bob", task, { subscribed: true, pinned: false });
  const input = { eventId: "evt-1", item: task, type: "comment", message: "Message privé" };
  await service.createEvent("alice", input);
  await service.createEvent("alice", input);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM item_engagement_notifications").get().n, 2);
  await assert.rejects(service.createEvent("alice", { ...input, message: "autre" }), /event_conflict/);
  assert.equal((await service.listNotifications("bob"))[0].message, "Message privé");
  await service.markNotificationRead("bob", "evt-1");
  assert.ok((await service.listNotifications("bob"))[0].readAt);
  await assert.rejects(service.markNotificationRead("alice", "absent"), /not_found/);
  access.delete("bob:p");
  assert.deepEqual(await service.listNotifications("bob"), []);
  await assert.rejects(service.markNotificationRead("bob", "evt-1"), /not_found/);
  await assert.rejects(service.createEvent("bob", { ...input, eventId: "evt-2" }), /not_found/);
  access.add("bob:p");
  await service.cancelEvent("alice", "evt-1");
  assert.deepEqual(await service.listNotifications("bob"), []);
  await assert.rejects(service.createEvent("alice", input), /event_conflict/);
});

test("rappels Zurich, changements d'heure, visibilité et annulation", async () => {
  assert.equal(zurichDeadlineReminderAt("2026-03-29").toISOString(), "2026-03-28T08:00:00.000Z");
  assert.equal(zurichDeadlineReminderAt("2026-03-30").toISOString(), "2026-03-29T07:00:00.000Z");
  assert.equal(zurichDeadlineReminderAt("2026-10-25").toISOString(), "2026-10-24T07:00:00.000Z");
  assert.equal(zurichDeadlineReminderAt("2026-10-26").toISOString(), "2026-10-25T08:00:00.000Z");
  assert.equal(zurichDeadlineReminderAt("1800-01-01").toISOString(), "1799-12-31T08:25:52.000Z");
  assert.equal(zurichDeadlineReminderAt("0000-01-01").toISOString(), "-000001-12-31T08:25:52.000Z");
  assert.throws(() => zurichDeadlineReminderAt("2026-02-30"), /invalid_due_date/);
  const { service, setTime } = setup();
  await service.setPreferences("bob", project, { subscribed: true, pinned: false });
  await service.createDeadlineReminder("alice", { eventId: "deadline-1", item: project, type: "deadline", message: "Échéance", dueDate: "2026-03-29" });
  assert.deepEqual(await service.listNotifications("bob"), []);
  await assert.rejects(service.markNotificationRead("bob", "deadline-1"), /not_found/);
  setTime("2026-03-28T08:00:00.000Z");
  assert.equal((await service.listNotifications("bob")).length, 1);
  await service.cancelEvent("alice", "deadline-1");
  assert.deepEqual(await service.listNotifications("bob"), []);
});

test("activité des tâches : notifications transactionnelles du projet et déplacement", async () => {
  const { sqlite, service, access, setTime } = setup();
  setTime("2099-01-01T00:00:00.000Z");
  sqlite.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, status TEXT);
    CREATE TABLE global_projects (id TEXT PRIMARY KEY, created_by TEXT);
    CREATE TABLE projects (id TEXT PRIMARY KEY, trade_id TEXT, freelancer_membership_id TEXT, mandataire_membership_id TEXT);
    CREATE TABLE global_roles (user_id TEXT, role TEXT);
    CREATE TABLE global_project_participants (project_id TEXT, user_id TEXT, status TEXT);
    CREATE TABLE trade_memberships (id TEXT, user_id TEXT, trade_id TEXT, role TEXT, status TEXT);
    CREATE TABLE global_project_task_events (id TEXT PRIMARY KEY, project_id TEXT, task_id TEXT, event_type TEXT);
    CREATE TABLE shared_boards (id TEXT PRIMARY KEY, project_id TEXT, content_json TEXT, deleted INTEGER DEFAULT 0, lock_token TEXT);
    INSERT INTO users VALUES ('alice','active'),('bob','active'),('charlie','active'),('dave','active');
    INSERT INTO global_projects VALUES ('p','alice'),('q','alice'),('r','alice');
    INSERT INTO global_project_participants VALUES ('p','bob','accepted'),('p','charlie','accepted'),('p','dave','accepted');
    INSERT INTO global_project_task_subjects VALUES ('s','p','Volet');
  `);
  sqlite.exec(readFileSync(new URL("../drizzle/0022_task_project_activity.sql", import.meta.url), "utf8"));
  sqlite.exec(`
    INSERT INTO users VALUES ('admin','active'),('worker','active'),('freelancer','active');
    INSERT INTO global_projects VALUES ('trade','admin');
    INSERT INTO projects VALUES ('trade','job','assigned',NULL);
    INSERT INTO global_roles VALUES ('admin','admin_eureka');
    INSERT INTO trade_memberships VALUES ('assigned','freelancer','job','freelance','active'),('staff','worker','job','admin_metier','active');
    INSERT INTO item_engagement_preferences VALUES ('admin','trade','project','trade',1,0),('worker','trade','project','trade',1,0),('freelancer','trade','project','trade',1,0);
  `);
  assert.deepEqual(sqlite.prepare("SELECT user_id FROM item_activity_project_subscribers WHERE project_id='trade' ORDER BY user_id").all().map(row => row.user_id), ["freelancer", "worker"]);
  await service.setPreferences("alice", project, { subscribed: true, pinned: false });
  await service.setPreferences("bob", project, { subscribed: true, pinned: false });
  access.add("charlie:p");
  access.add("dave:p");
  await service.setPreferences("charlie", task, { subscribed: true, pinned: false });
  await service.setPreferences("dave", { projectId: "p", kind: "subject", id: "s" }, { subscribed: true, pinned: false });
  await service.setPreferences("bob", task, { subscribed: true, pinned: false });
  const otherProject = { projectId: "q", kind: "project", id: "q" };
  await service.setPreferences("alice", otherProject, { subscribed: true, pinned: false });
  sqlite.prepare("INSERT INTO global_project_tasks (id,project_id,title,subject) VALUES (?,?,?,?)").run("t", "p", "Première", "Volet");
  sqlite.prepare("UPDATE global_project_tasks SET title=? WHERE id=?").run("Modifiée", "t");
  sqlite.exec("INSERT INTO global_project_task_events VALUES ('comment','p','t','comment'),('document','p','t','document')");
  sqlite.prepare("UPDATE global_project_tasks SET project_id=? WHERE id=?").run("q", "t");
  sqlite.prepare("DELETE FROM global_project_tasks WHERE id=?").run("t");
  assert.deepEqual(
    sqlite.prepare("SELECT event_type FROM item_engagement_events ORDER BY rowid").all().map(row => row.event_type),
    ["task_added", "task_updated", "task_comment", "task_document", "task_moved_out", "task_moved_in", "task_deleted"],
  );
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM item_engagement_notifications").get().n, 22);
  const bobNotifications = await service.listNotifications("bob");
  assert.equal(bobNotifications.length, 5);
  assert.equal((await service.listNotifications("charlie")).length, 5);
  assert.equal((await service.listNotifications("dave")).length, 5);
  await service.markNotificationRead("bob", bobNotifications[0].eventId);
  assert.ok((await service.listNotifications("bob"))[0].readAt);
  access.delete("bob:p");
  assert.deepEqual(await service.listNotifications("bob"), []);
  access.delete("alice:p");
  assert.deepEqual((await service.listNotifications("alice")).map(event => event.item.projectId), ["q", "q"]);
  sqlite.prepare("INSERT INTO global_project_tasks (id,project_id,title) VALUES (?,?,?)").run("unwatched", "r", "Sans abonnement");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM item_engagement_events").get().n, 8);
  sqlite.exec("DELETE FROM global_project_participants WHERE project_id='p' AND user_id='bob'");
  sqlite.prepare("INSERT INTO global_project_tasks (id,project_id,title) VALUES (?,?,?)").run("private", "p", "Après retrait");
  sqlite.exec("INSERT INTO global_project_participants VALUES ('p','bob','accepted')");
  access.add("bob:p");
  assert.equal((await service.listNotifications("bob")).length, 5);
  sqlite.exec("BEGIN");
  sqlite.prepare("INSERT INTO global_project_tasks (id,project_id,title) VALUES (?,?,?)").run("rollback", "q", "Annulée");
  sqlite.exec("ROLLBACK");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM item_engagement_events").get().n, 9);
  sqlite.prepare("INSERT INTO global_project_task_subjects VALUES (?,?,?)").run("s2", "p", "Deux");
  await service.setPreferences("dave", { projectId: "p", kind: "subject", id: "s2" }, { subscribed: true, pinned: false });
  await service.setPreferences("charlie", { projectId: "p", kind: "task", id: "t2" }, { subscribed: true, pinned: false });
  sqlite.prepare("INSERT INTO global_project_tasks (id,project_id,title,subject) VALUES (?,?,?,?)").run("t2", "p", "Nouvelle", "Volet");
  const beforeMove = (await service.listNotifications("dave")).length;
  sqlite.prepare("UPDATE global_project_tasks SET subject='Deux' WHERE id='t2'").run();
  assert.equal((await service.listNotifications("dave")).length, beforeMove + 1);
  sqlite.prepare("DELETE FROM global_project_tasks WHERE id='t2'").run();
  assert.ok((await service.listNotifications("charlie")).some(event => event.type === "task_deleted" && event.message.includes("Nouvelle")));
  sqlite.prepare("DELETE FROM global_project_task_subjects WHERE id='s'").run();
  assert.ok((await service.listNotifications("dave")).some(event => event.type === "subject_deleted" && event.message.includes("Volet")));
  sqlite.prepare("INSERT INTO shared_boards (id,project_id,content_json) VALUES ('b','p','{}')").run();
  await service.setPreferences("dave", { projectId: "p", kind: "board", id: "b" }, { subscribed: true, pinned: true });
  const beforeBoard = (await service.listNotifications("dave")).length;
  sqlite.prepare("UPDATE shared_boards SET lock_token='lock' WHERE id='b'").run();
  assert.equal((await service.listNotifications("dave")).length, beforeBoard);
  sqlite.prepare("UPDATE shared_boards SET content_json='{\"name\":\"nouveau\"}' WHERE id='b'").run();
  sqlite.prepare("UPDATE shared_boards SET deleted=1 WHERE id='b'").run();
  const boardEvents = (await service.listNotifications("dave")).filter(event => event.type.startsWith("board_"));
  assert.deepEqual(boardEvents.map(event => event.type).sort(), ["board_deleted", "board_updated"]);
  access.delete("dave:p");
  assert.deepEqual(await service.listNotifications("dave"), []);
});

test("rappels automatiques des tâches : abonnements, date, lecture et changements", async () => {
  const { sqlite, service, setTime, access } = setup();
  sqlite.prepare("INSERT INTO global_project_task_subjects VALUES (?,?,?)").run("s", "p", "Volet");
  sqlite.prepare("INSERT INTO global_project_tasks (id,project_id,title,due_at,subject) VALUES (?,?,?,?,?)").run("t", "p", "Tâche", "2026-03-29", "Volet");
  await service.setPreferences("bob", project, { subscribed: true, pinned: false });
  await service.setPreferences("bob", task, { subscribed: true, pinned: false });
  await service.setPreferences("bob", { projectId: "p", kind: "subject", id: "s" }, { subscribed: true, pinned: false });
  assert.deepEqual(await service.listNotifications("bob"), []);
  setTime("2026-03-28T08:00:00.000Z");
  const before = sqlite.prepare("SELECT total_changes() n").get().n;
  const initial = await service.listNotifications("bob");
  assert.equal(sqlite.prepare("SELECT total_changes() n").get().n, before);
  assert.equal(initial.length, 1);
  assert.equal(initial[0].type, "task_deadline");
  await service.markNotificationRead("bob", initial[0].eventId);
  assert.ok((await service.listNotifications("bob"))[0].readAt);
  assert.deepEqual(await service.listNotifications("alice"), []);
  sqlite.prepare("UPDATE global_project_tasks SET due_at=? WHERE id=?").run("2026-03-30", "t");
  assert.deepEqual(await service.listNotifications("bob"), []);
  await assert.rejects(service.markNotificationRead("bob", initial[0].eventId), /not_found/);
  setTime("2026-03-29T07:00:00.000Z");
  assert.equal((await service.listNotifications("bob"))[0].readAt, null);
  sqlite.prepare("UPDATE global_project_tasks SET due_at=? WHERE id=?").run("2026-03-29", "t");
  const restored = await service.listNotifications("bob");
  assert.notEqual(restored[0].eventId, initial[0].eventId);
  assert.equal(restored[0].readAt, null);
  sqlite.prepare("UPDATE global_project_tasks SET status='done' WHERE id=?").run("t");
  assert.deepEqual(await service.listNotifications("bob"), []);
  sqlite.prepare("UPDATE global_project_tasks SET status='todo' WHERE id=?").run("t");
  access.delete("bob:p");
  assert.deepEqual(await service.listNotifications("bob"), []);
  await assert.rejects(service.markNotificationRead("bob", restored[0].eventId), /not_found/);
});

test("cloche projet : activation et désactivation sans modifier l’épingle", () => {
  const filename = fileURLToPath(new URL("../app/item-engagement.tsx", import.meta.url));
  const require = createRequire(filename);
  const source = readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded = new Module(filename);
  let saved;
  let context = {
    items: [{ projectId: "p", kind: "project", itemId: "p", label: "Projet", subscribed: false, pinned: true }],
    loading: false, error: "", busy: null, update: item => { saved = item; },
  };
  loaded.filename = filename;
  loaded.require = name => name === "react"
    ? { ...require("react"), useContext: () => context }
    : name.endsWith(".css") ? {} : require(name);
  loaded._compile(compiled, filename);
  const buttons = () => loaded.exports.ItemEngagementButtons({ projectId: "p", kind: "project", itemId: "p", label: "Projet" }).props.children;
  assert.equal(buttons()[0].props.disabled, false);
  buttons()[0].props.onClick();
  assert.equal(saved.subscribed, true);
  assert.equal(saved.pinned, true);
  context.items = [saved];
  assert.equal(buttons()[0].props["aria-pressed"], true);
  buttons()[0].props.onClick();
  assert.equal(saved.subscribed, false);
  assert.equal(saved.pinned, true);
  const taskBell = loaded.exports.ItemEngagementButtons({ projectId: "p", kind: "task", itemId: "t", label: "Tâche" }).props.children[0];
  assert.equal(taskBell.props.disabled, false);
  taskBell.props.onClick();
  assert.equal(saved.kind, "task");
  assert.equal(saved.subscribed, true);
  assert.equal(loaded.exports.ItemEngagementButtons({ projectId: "p", kind: "subject", itemId: "s", label: "Volet" }).props.children[0].props.disabled, false);
  assert.equal(loaded.exports.ItemEngagementButtons({ projectId: "p", kind: "board", itemId: "b", label: "Board" }).props.children[0].props.disabled, false);
  assert.equal(loaded.exports.ItemEngagementButtons({ projectId: "p", kind: "folder", itemId: "f", label: "Dossier" }).props.children[0].props.disabled, true);
  context = null;
  assert.equal(buttons()[0].props.disabled, true);
});
