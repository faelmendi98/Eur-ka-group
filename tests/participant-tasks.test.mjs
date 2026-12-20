import assert from "node:assert/strict";
import test from "node:test";
import { isParticipantTask } from "../app/participant-tasks.ts";

test("les tâches attribuées et celles passées en cours par le participant sont retenues", () => {
  const task = { status: "todo", activity: [], assigneeUserId: "alice" };
  assert.equal(isParticipantTask(task, "alice"), true);
  assert.equal(isParticipantTask(task, "bob"), false);
  assert.equal(isParticipantTask({ ...task, status: "done" }, "alice"), true);
  const started = { ...task, status: "in_progress", activity: [{ eventType: "status", actorUserId: "bob" }, { eventType: "comment", actorUserId: "alice" }] };
  assert.equal(isParticipantTask(started, "bob"), true);
  assert.equal(isParticipantTask({ ...started, status: "done" }, "bob"), false);
  assert.equal(isParticipantTask({ ...started, activity: [...started.activity, { eventType: "status", actorUserId: "carol" }] }, "bob"), false);
});
