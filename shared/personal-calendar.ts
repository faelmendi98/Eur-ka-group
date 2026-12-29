export const personalCalendarRepeats = ["none", "1d", "2d", "3d", "4d", "5d", "6d", "1w", "2w", "1m"] as const;
export type PersonalCalendarRepeat = typeof personalCalendarRepeats[number];
export type PersonalCalendarDraft = {
  title: string;
  description: string;
  startDate: string;
  startTime: string | null;
  repeat: PersonalCalendarRepeat;
  untilDate: string | null;
};
export type PersonalCalendarEvent = PersonalCalendarDraft & { id: string };

export function civilDay(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1000) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.getTime() / 86400000 : null;
}

export function parsePersonalCalendarDraft(value: unknown): PersonalCalendarDraft | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 160 || /[\u0000-\u001f\u007f]/.test(input.title)) return null;
  if (typeof input.description !== "string" || input.description.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(input.description)) return null;
  if (typeof input.startDate !== "string" || civilDay(input.startDate) === null) return null;
  if (input.startTime !== null && (typeof input.startTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.startTime))) return null;
  if (typeof input.repeat !== "string" || !personalCalendarRepeats.some(repeat => repeat === input.repeat)) return null;
  if (input.untilDate !== null && (typeof input.untilDate !== "string" || civilDay(input.untilDate) === null || input.untilDate < input.startDate || input.repeat === "none")) return null;
  const repeat = personalCalendarRepeats.find(option => option === input.repeat);
  if (!repeat) return null;
  return { title: input.title.trim(), description: input.description.trim(), startDate: input.startDate, startTime: input.startTime, repeat, untilDate: input.untilDate };
}

export function parsePersonalCalendarEvent(value: unknown): PersonalCalendarEvent | null {
  const draft = parsePersonalCalendarDraft(value);
  if (!draft || !value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string" || !value.id) return null;
  return { ...draft, id: value.id };
}

export function personalEventOccursOn(event: PersonalCalendarEvent, date: string): boolean {
  const start = civilDay(event.startDate);
  const day = civilDay(date);
  if (start === null || day === null || day < start || (event.untilDate !== null && date > event.untilDate)) return false;
  if (event.repeat === "none") return day === start;
  if (event.repeat === "1m") {
    const [startYear, startMonth, startDay] = event.startDate.split("-").map(Number);
    const [year, month, monthDay] = date.split("-").map(Number);
    const months = (year - startYear) * 12 + month - startMonth;
    return months >= 0 && monthDay === Math.min(startDay, new Date(Date.UTC(year, month, 0)).getUTCDate());
  }
  const interval = event.repeat.endsWith("w") ? Number(event.repeat[0]) * 7 : Number(event.repeat[0]);
  return (day - start) % interval === 0;
}
