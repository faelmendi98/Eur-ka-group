import assert from "node:assert/strict";
import test from "node:test";
import { groupAssignedTasksByProject, isParticipantTask } from "../app/participant-tasks.ts";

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

test("regroupe uniquement les tâches attribuées par projet puis par volet", () => {
  const task = (id, subject, assigneeUserId) => ({ id, subject, assigneeUserId });
  const projects = [
    { id: "b", title: "Projet B", tasks: [task("1", "Conception", "alice"), task("2", " conception ", "alice"), task("3", "Privé", "bob"), task("4", "", "alice")] },
    { id: "a", title: "Projet A", tasks: [task("5", "Conception", "alice")] },
    { id: "c", title: "Sans tâche personnelle", tasks: [task("6", "Test", "bob")] },
  ];
  const groups = groupAssignedTasksByProject(projects, "alice");
  assert.deepEqual(groups.map(group => group.project.id), ["a", "b"]);
  assert.deepEqual(groups[1].subjects.map(subject => [subject.name, subject.tasks.map(item => item.id)]), [
    ["Conception", ["1", "2"]], ["Général", ["4"]],
  ]);
  assert.deepEqual(groupAssignedTasksByProject(projects, "carol"), []);
});
