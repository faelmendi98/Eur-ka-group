/**
 * Standalone server-side service. The caller authenticates userId and supplies
 * a database adapter and an authoritative, fail-closed access check.
 */
export type ItemRef = { projectId: string; kind: string; id: string };
export type AccessAction = "read" | "write" | "publish";
export type SqlValue = string | number | null;
export interface EngagementDatabase {
  all<T>(sql: string, values: SqlValue[]): Promise<T[]>;
  run(sql: string, values: SqlValue[]): Promise<void>;
}
export type EngagementDependencies = {
  db: EngagementDatabase;
  canAccess: (userId: string, item: ItemRef, action: AccessAction) => Promise<boolean>;
  now?: () => Date;
};
type PreferenceRow = { project_id: string; item_kind: string; item_id: string; subscribed: number; pinned: number };
type EventRow = {
  event_id: string; project_id: string; item_kind: string; item_id: string;
  actor_id: string; event_type: string; message: string; available_at: string; cancelled: number;
};
type NotificationRow = EventRow & { read_at: string | null };
type TaskDeadlineRow = {
  id: string; project_id: string; title: string; due_at: string; revision: number; read_at: string | null;
};
export type EventInput = { eventId: string; item: ItemRef; type: string; message: string; availableAt?: Date };

function requireText(value: string): void {
  if (typeof value !== "string" || !value.trim() || value.length > 2000) throw new Error("invalid_input");
}
function validateItem(item: ItemRef): void {
  if (!item) throw new Error("invalid_input");
  requireText(item.projectId); requireText(item.kind); requireText(item.id);
}
function itemFromRow(row: PreferenceRow | EventRow): ItemRef {
  return { projectId: row.project_id, kind: row.item_kind, id: row.item_id };
}
function iso(date: Date): string {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) throw new Error("invalid_date");
  return date.toISOString();
}

/** Due date is a civil date in Zurich, not an instant or a UTC date. */
export function zurichDeadlineReminderAt(dueDate: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error("invalid_due_date");
  const due = new Date(`${dueDate}T00:00:00.000Z`);
  if (!Number.isFinite(due.getTime()) || due.toISOString().slice(0, 10) !== dueDate) throw new Error("invalid_due_date");
  const previous = new Date(due.getTime() - 86400000);
  const localNine = previous.getTime() + 9 * 3600000;
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", era: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const localParts = (date: Date) => Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
  const parts = localParts(new Date(localNine));
  const local = new Date(0);
  local.setUTCFullYear(parts.era === "BC" ? 1 - Number(parts.year) : Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  local.setUTCHours(Number(parts.hour), Number(parts.minute), Number(parts.second), 0);
  const candidate = new Date(localNine - (local.getTime() - localNine));
  const check = localParts(candidate);
  const year = check.era === "BC" ? 1 - Number(check.year) : Number(check.year);
  if (year !== previous.getUTCFullYear() || Number(check.month) !== previous.getUTCMonth() + 1 || Number(check.day) !== previous.getUTCDate() || check.hour !== "09" || check.minute !== "00" || check.second !== "00") throw new Error("unsupported_timezone_date");
  return candidate;
}

export function createItemEngagement({ db, canAccess, now = () => new Date() }: EngagementDependencies) {
  async function allowed(userId: string, item: ItemRef, action: AccessAction) {
    requireText(userId); validateItem(item);
    return (await canAccess(userId, item, action)) === true;
  }
  async function requireAccess(userId: string, item: ItemRef, action: AccessAction) {
    if (!await allowed(userId, item, action)) throw new Error("not_found");
  }
  const itemValues = (item: ItemRef): SqlValue[] => [item.projectId, item.kind, item.id];
  const clock = () => iso(now());

  async function getPreferences(userId: string, item: ItemRef) {
    await requireAccess(userId, item, "read");
    const [row] = await db.all<PreferenceRow>("SELECT * FROM item_engagement_preferences WHERE user_id=? AND project_id=? AND item_kind=? AND item_id=?", [userId, ...itemValues(item)]);
    return { subscribed: row?.subscribed === 1, pinned: row?.pinned === 1 };
  }
  async function setPreferences(userId: string, item: ItemRef, values: { subscribed: boolean; pinned: boolean }) {
    if (typeof values?.subscribed !== "boolean" || typeof values?.pinned !== "boolean") throw new Error("invalid_input");
    await requireAccess(userId, item, "write");
    await db.run("INSERT INTO item_engagement_preferences (user_id,project_id,item_kind,item_id,subscribed,pinned) VALUES (?,?,?,?,?,?) ON CONFLICT (user_id,project_id,item_kind,item_id) DO UPDATE SET subscribed=excluded.subscribed,pinned=excluded.pinned", [userId, ...itemValues(item), Number(values.subscribed), Number(values.pinned)]);
  }
  async function listPreferences(userId: string) {
    requireText(userId);
    const rows = await db.all<PreferenceRow>("SELECT project_id,item_kind,item_id,subscribed,pinned FROM item_engagement_preferences WHERE user_id=? AND (subscribed=1 OR pinned=1) ORDER BY project_id,item_kind,item_id", [userId]);
    const result: { item: ItemRef; subscribed: boolean; pinned: boolean }[] = [];
    for (const row of rows) {
      const item = itemFromRow(row);
      if (await allowed(userId, item, "read")) result.push({ item, subscribed: row.subscribed === 1, pinned: row.pinned === 1 });
    }
    return result;
  }
  async function createEvent(userId: string, input: EventInput): Promise<void> {
    requireText(input.eventId); requireText(input.type); requireText(input.message);
    await requireAccess(userId, input.item, "publish");
    const availableAt = input.availableAt ? iso(input.availableAt) : clock();
    await db.run("INSERT INTO item_engagement_events (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,cancelled) VALUES (?,?,?,?,?,?,?,?,0) ON CONFLICT (event_id) DO NOTHING", [input.eventId, ...itemValues(input.item), userId, input.type, input.message, availableAt]);
    const [event] = await db.all<EventRow>("SELECT * FROM item_engagement_events WHERE event_id=?", [input.eventId]);
    // An event ID is immutable. Immediate events reuse their original time on retries.
    if (!event || event.project_id !== input.item.projectId || event.item_kind !== input.item.kind || event.item_id !== input.item.id || event.actor_id !== userId || event.event_type !== input.type || event.message !== input.message || (input.availableAt && event.available_at !== availableAt) || event.cancelled !== 0) throw new Error("event_conflict");
    const subscribers = await db.all<{ user_id: string }>("SELECT user_id FROM item_engagement_preferences WHERE project_id=? AND item_kind=? AND item_id=? AND subscribed=1", itemValues(input.item));
    for (const subscriber of subscribers) {
      if (await allowed(subscriber.user_id, input.item, "read")) {
        await db.run("INSERT INTO item_engagement_notifications (event_id,user_id,read_at) VALUES (?,?,NULL) ON CONFLICT (event_id,user_id) DO NOTHING", [input.eventId, subscriber.user_id]);
      }
    }
  }
  async function createDeadlineReminder(userId: string, input: Omit<EventInput, "availableAt"> & { dueDate: string }) {
    return createEvent(userId, { ...input, availableAt: zurichDeadlineReminderAt(input.dueDate) });
  }
  async function cancelEvent(userId: string, eventId: string) {
    requireText(userId); requireText(eventId);
    const [event] = await db.all<EventRow>("SELECT * FROM item_engagement_events WHERE event_id=?", [eventId]);
    if (!event) throw new Error("not_found");
    await requireAccess(userId, itemFromRow(event), "publish");
    await db.run("UPDATE item_engagement_events SET cancelled=1 WHERE event_id=?", [eventId]);
  }
  async function taskDeadlineReminders(userId: string) {
    const currentTime = now();
    const latestDue = new Date(currentTime.getTime() + 2 * 86400000).toISOString().slice(0, 10);
    const rows = await db.all<TaskDeadlineRow>(
      `SELECT DISTINCT t.id,t.project_id,t.title,t.due_at,COALESCE(v.revision,0) revision,r.read_at
       FROM item_engagement_preferences p
       JOIN global_project_tasks t ON t.project_id=p.project_id
       LEFT JOIN item_engagement_task_deadline_versions v ON v.task_id=t.id
       LEFT JOIN item_engagement_task_deadline_reads r
         ON r.user_id=p.user_id AND r.project_id=t.project_id AND r.task_id=t.id
         AND r.due_at=t.due_at AND r.revision=COALESCE(v.revision,0)
       WHERE p.user_id=? AND p.subscribed=1 AND t.due_at IS NOT NULL AND t.due_at<=?
         AND t.status<>'done' AND (
           (p.item_kind='project' AND p.item_id=t.project_id)
           OR (p.item_kind='task' AND p.item_id=t.id)
           OR (p.item_kind='subject' AND EXISTS (
             SELECT 1 FROM global_project_task_subjects s
             WHERE s.project_id=t.project_id AND s.id=p.item_id AND lower(s.name)=lower(t.subject)
           ))
         )`, [userId, latestDue],
    );
    const reminders: { eventId: string; item: ItemRef; type: string; message: string; availableAt: string; readAt: string | null; taskId: string; dueDate: string; revision: number }[] = [];
    for (const row of rows) {
      const item = { projectId: row.project_id, kind: "task", id: row.id };
      const availableAt = zurichDeadlineReminderAt(row.due_at).toISOString();
      if (availableAt > iso(currentTime) || !await allowed(userId, item, "read")) continue;
      const eventId = `task-deadline:${encodeURIComponent(JSON.stringify([row.project_id, row.id, row.due_at, row.revision]))}`;
      reminders.push({ eventId, item, type: "task_deadline", message: `Échéance le ${row.due_at} : ${row.title}`, availableAt, readAt: row.read_at, taskId: row.id, dueDate: row.due_at, revision: row.revision });
    }
    return reminders;
  }
  async function listNotifications(userId: string) {
    requireText(userId);
    const rows = await db.all<NotificationRow>("SELECT e.*,n.read_at FROM item_engagement_notifications n JOIN item_engagement_events e ON e.event_id=n.event_id WHERE n.user_id=? AND e.cancelled=0 AND e.available_at<=? ORDER BY e.available_at DESC,e.event_id", [userId, clock()]);
    const result: { eventId: string; item: ItemRef; type: string; message: string; availableAt: string; readAt: string | null }[] = [];
    for (const row of rows) {
      const item = itemFromRow(row);
      if (await allowed(userId, item, "read")) result.push({ eventId: row.event_id, item, type: row.event_type, message: row.message, availableAt: row.available_at, readAt: row.read_at });
    }
    for (const { taskId: _taskId, dueDate: _dueDate, revision: _revision, ...reminder } of await taskDeadlineReminders(userId)) result.push(reminder);
    return result;
  }
  async function markNotificationRead(userId: string, eventId: string) {
    requireText(userId); requireText(eventId);
    if (eventId.startsWith("task-deadline:")) {
      const reminder = (await taskDeadlineReminders(userId)).find(item => item.eventId === eventId);
      if (!reminder) throw new Error("not_found");
      await db.run("INSERT INTO item_engagement_task_deadline_reads (user_id,project_id,task_id,due_at,revision,read_at) VALUES (?,?,?,?,?,?) ON CONFLICT (user_id,project_id,task_id,due_at,revision) DO NOTHING", [userId, reminder.item.projectId, reminder.taskId, reminder.dueDate, reminder.revision, clock()]);
      return;
    }
    const [row] = await db.all<NotificationRow>("SELECT e.*,n.read_at FROM item_engagement_notifications n JOIN item_engagement_events e ON e.event_id=n.event_id WHERE n.user_id=? AND n.event_id=? AND e.cancelled=0 AND e.available_at<=?", [userId, eventId, clock()]);
    if (!row) throw new Error("not_found");
    await requireAccess(userId, itemFromRow(row), "read");
    await db.run("UPDATE item_engagement_notifications SET read_at=COALESCE(read_at,?) WHERE user_id=? AND event_id=?", [clock(), userId, eventId]);
  }
  return { getPreferences, setPreferences, listPreferences, createEvent, createDeadlineReminder, cancelEvent, listNotifications, markNotificationRead };
}

/**
 * Optional HTTP adapter. Bind it to /api/v1/item-engagement after authenticating
 * the request; userId must never come from the request body.
 */
export async function handleItemEngagementRequest(
  request: Request,
  userId: string,
  dependencies: EngagementDependencies & { getLabel: (userId: string, item: ItemRef) => Promise<string> },
): Promise<Response> {
  const service = createItemEngagement(dependencies);
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  const present = async (item: ItemRef) => {
    // Both checks must succeed: labels and preference state are never public.
    await service.getPreferences(userId, item);
    const label = await dependencies.getLabel(userId, item);
    requireText(label);
    const preferences = await service.getPreferences(userId, item);
    return { projectId: item.projectId, kind: item.kind, itemId: item.id, label, ...preferences };
  };
  try {
    if (request.method === "GET") {
      const entries = await service.listPreferences(userId);
      const items = [];
      for (const entry of entries) {
        try {
          items.push(await present(entry.item));
        } catch (error) {
          if (!(error instanceof Error && error.message === "not_found")) throw error;
        }
      }
      return json({ items });
    }
    if (request.method === "PUT") {
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = await request.json();
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "invalid_input" }, 400);
        body = parsed as Record<string, unknown>;
      } catch {
        return json({ error: "invalid_input" }, 400);
      }
      if (typeof body.projectId !== "string" || typeof body.kind !== "string" || typeof body.itemId !== "string" || typeof body.subscribed !== "boolean" || typeof body.pinned !== "boolean") return json({ error: "invalid_input" }, 400);
      const item = { projectId: body.projectId, kind: body.kind, id: body.itemId };
      await service.getPreferences(userId, item);
      await service.setPreferences(userId, item, { subscribed: body.subscribed, pinned: body.pinned });
      return json({ item: await present(item) });
    }
    return new Response(null, { status: 405, headers: { Allow: "GET, PUT", "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "not_found") return json({ error: "not_found" }, 404);
    if (error instanceof Error && error.message === "invalid_input") return json({ error: "invalid_input" }, 400);
    return json({ error: "internal_error" }, 500);
  }
}
