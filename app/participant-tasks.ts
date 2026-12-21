type ParticipantTask = {
  assigneeUserId?: string;
  status: "todo" | "in_progress" | "done";
  activity: { eventType: string; actorUserId?: string }[];
};

export function isParticipantTask(task: ParticipantTask, userId: string): boolean {
  if (task.assigneeUserId === userId) return true;
  if (task.status !== "in_progress") return false;
  return task.activity.slice().reverse().find(event => event.eventType === "status")?.actorUserId === userId;
}

export function groupAssignedTasksByProject<
  T extends { subject?: string; assigneeUserId?: string },
  P extends { title: string; tasks: T[] },
>(projects: P[], userId: string): { project: P; subjects: { name: string; tasks: T[] }[] }[] {
  return projects.flatMap(project => {
    const subjects = new Map<string, { name: string; tasks: T[] }>();
    for (const task of project.tasks) {
      if (task.assigneeUserId !== userId) continue;
      const name = task.subject?.trim() || "Général";
      const key = name.toLocaleLowerCase("fr");
      const subject = subjects.get(key);
      if (subject) subject.tasks.push(task);
      else subjects.set(key, { name, tasks: [task] });
    }
    return subjects.size ? [{ project, subjects: [...subjects.values()].sort((a, b) => a.name.localeCompare(b.name, "fr")) }] : [];
  }).sort((a, b) => a.project.title.localeCompare(b.project.title, "fr"));
}
