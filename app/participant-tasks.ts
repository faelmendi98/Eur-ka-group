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
