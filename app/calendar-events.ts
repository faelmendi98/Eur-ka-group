import { isParticipantTask } from "./participant-tasks.ts";

type CalendarProject = {
  id: string;
  title: string;
  createdBy: string;
  myStatus: "pending" | "accepted" | null;
  milestones: { id: string; title: string; dueAt?: string }[];
  tasks: { id: string; title: string; dueAt?: string; assigneeUserId?: string; status: "todo" | "in_progress" | "done"; activity: { eventType: string; actorUserId?: string }[] }[];
  sessions?: { id: string; title: string; scheduledAt: string; status: string; sessionType: "session" | "milestone"; participantIds: string[] }[];
};

export type CalendarEvent = {
  id: string;
  title: string;
  projectTitle: string;
  projectId?: string;
  kind: "session" | "task" | "milestone" | "personal";
  date: string;
  time?: string;
  description?: string;
  cancelled?: boolean;
};

export function calendarDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseCalendarDate(value: string): { date: string; time?: string } | null {
  const frenchDate = value.toLocaleLowerCase("fr").match(/^(\d{1,2})\s+(janv?|févr?|mars|avr?|mai|juin|juil?|août|sept?|oct|nov|déc)\.?\s+(\d{4})$/);
  if (frenchDate) {
    const months = ["jan", "fév", "mars", "avr", "mai", "juin", "juil", "août", "sep", "oct", "nov", "déc"];
    const month = months.findIndex(name => frenchDate[2].startsWith(name));
    if (month >= 0) return parseCalendarDate(`${frenchDate[3]}-${String(month + 1).padStart(2, "0")}-${frenchDate[1].padStart(2, "0")}`);
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? { date: value } : null;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return { date: calendarDateKey(date), time: date.toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" }) };
}

export function collectCalendarEvents(
  projects: CalendarProject[],
  userId: string,
  milestones: { id: string; projectId: string; title: string; dueAt?: string; status: string }[],
  acceptedProjects: { id: string; title: string }[],
): { events: CalendarEvent[]; invalidDates: number } {
  const events: CalendarEvent[] = [];
  let invalidDates = 0;
  const add = (event: Omit<CalendarEvent, "date" | "time">, value?: string, allDay = false) => {
    if (!value) return;
    const dateValue = allDay && /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : value;
    const parsed = parseCalendarDate(dateValue);
    if (!parsed) { invalidDates++; return; }
    events.push({ ...event, ...parsed });
  };
  for (const project of projects) {
    for (const session of project.sessions || []) {
      if (session.participantIds.includes(userId)) {
        add({ id: `session:${project.id}:${session.id}`, title: session.title, projectTitle: project.title, projectId: project.id, kind: session.sessionType === "milestone" ? "milestone" : "session", cancelled: session.status === "cancelled" }, session.scheduledAt);
      }
    }
    for (const task of project.tasks) {
      if (isParticipantTask(task, userId)) {
        add({ id: `task:${project.id}:${task.id}`, title: task.title, projectTitle: project.title, projectId: project.id, kind: "task" }, task.dueAt, true);
      }
    }
    if (project.createdBy === userId || project.myStatus === "accepted") {
      for (const milestone of project.milestones) {
        add({ id: `milestone:${project.id}:${milestone.id}`, title: milestone.title, projectTitle: project.title, projectId: project.id, kind: "milestone" }, milestone.dueAt, true);
      }
    }
  }
  for (const milestone of milestones) {
    const project = acceptedProjects.find(item => item.id === milestone.projectId);
    if (project) add({ id: `legacy-milestone:${milestone.id}`, title: milestone.title, projectTitle: project.title, kind: "milestone", cancelled: milestone.status === "cancelled" }, milestone.dueAt, true);
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || "") || a.title.localeCompare(b.title, "fr"));
  return { events, invalidDates };
}
