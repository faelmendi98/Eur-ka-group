import assert from "node:assert/strict";
import test from "node:test";
import { collectCalendarEvents, calendarDateKey } from "../app/calendar-events.ts";

test("regroupe les événements personnels et les jalons des projets concernés", () => {
  const project = {
    id: "p1", title: "Projet", createdBy: "alice", myStatus: "accepted",
    milestones: [{ id: "m", title: "Livraison", dueAt: "2026-03-01" }],
    tasks: [
      { id: "a", title: "Ma tâche", dueAt: "2026-02-28T00:00:00.000Z", assigneeUserId: "alice", status: "done", activity: [] },
      { id: "b", title: "Autre tâche", dueAt: "2026-02-28", assigneeUserId: "bob", status: "todo", activity: [] },
      { id: "c", title: "Tâche prise", dueAt: "2026-02-27", status: "in_progress", activity: [{ eventType: "status", actorUserId: "alice" }] },
    ],
    sessions: [
      { id: "s1", title: "Réunion", scheduledAt: "2026-02-28T15:00:00Z", participantIds: ["alice"], status: "cancelled", sessionType: "session" },
      { id: "s2", title: "Autre réunion", scheduledAt: "2026-02-28T15:00:00Z", participantIds: ["bob"], status: "planned", sessionType: "session" },
    ],
  };
  const result = collectCalendarEvents([project], "alice", [{ id: "legacy", projectId: "old", title: "Ancien jalon", dueAt: "2 mars 2026", status: "planned" }], [{ id: "old", title: "Ancien projet" }]);
  assert.deepEqual(result.events.map(event => event.title), ["Tâche prise", "Ma tâche", "Réunion", "Livraison", "Ancien jalon"]);
  assert.equal(result.events.find(event => event.title === "Réunion").cancelled, true);
  assert.equal(result.events.find(event => event.title === "Ma tâche").date, "2026-02-28");
  assert.equal(result.events.find(event => event.title === "Ma tâche").time, undefined);
  assert.equal(result.events.find(event => event.title === "Réunion").date, calendarDateKey(new Date("2026-02-28T15:00:00Z")));
  assert.equal(result.invalidDates, 0);
});

test("ignore les projets non concernés et signale les dates invalides", () => {
  const project = { id: "p", title: "Projet", createdBy: "bob", myStatus: "pending", milestones: [{ id: "m", title: "Jalon", dueAt: "2026-03-01" }], tasks: [{ id: "t", title: "Tâche", assigneeUserId: "alice", status: "todo", activity: [], dueAt: "2026-02-30" }], sessions: [] };
  const result = collectCalendarEvents([project], "alice", [{ id: "m", projectId: "invisible", title: "Privé", dueAt: "2026-03-01", status: "planned" }], []);
  assert.deepEqual(result.events, []);
  assert.equal(result.invalidDates, 1);
});
