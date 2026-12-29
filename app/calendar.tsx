"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { calendarDateKey, type CalendarEvent } from "./calendar-events";
import { parsePersonalCalendarDraft, parsePersonalCalendarEvent, personalEventOccursOn, type PersonalCalendarDraft, type PersonalCalendarEvent, type PersonalCalendarRepeat } from "../shared/personal-calendar";

const weekdays = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const labels = { session: "Séance", task: "Échéance", milestone: "Jalon", personal: "Événement personnel" };
const repeatOptions: { value: PersonalCalendarRepeat; label: string }[] = [
  { value: "none", label: "Ne pas répéter" },
  ...([1, 2, 3, 4, 5, 6] as const).map(days => ({ value: `${days}d` as const, label: days === 1 ? "Tous les jours" : `Tous les ${days} jours` })),
  { value: "1w", label: "Chaque semaine" },
  { value: "2w", label: "Toutes les 2 semaines" },
  { value: "1m", label: "Chaque mois" },
];

async function calendarResponse(response: Response): Promise<Record<string, unknown>> {
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Réponse du calendrier invalide.");
  if (!response.ok) throw new Error("error" in result && typeof result.error === "string" ? result.error : "Impossible de contacter le calendrier.");
  return result as Record<string, unknown>;
}

export default function Calendar({ events, invalidDates, loading, error, onRefresh, onOpenProject }: {
  events: CalendarEvent[];
  invalidDates: number;
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
  onOpenProject: (projectId: string) => void;
}) {
  const [today, setToday] = useState<Date | null>(null);
  const [month, setMonth] = useState<Date | null>(null);
  const [selected, setSelected] = useState("");
  const [open, setOpen] = useState(false);
  const [personalEvents, setPersonalEvents] = useState<PersonalCalendarEvent[]>([]);
  const [personalLoading, setPersonalLoading] = useState(false);
  const [personalError, setPersonalError] = useState("");
  const [personalRevision, setPersonalRevision] = useState(0);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState("");
  const [draft, setDraft] = useState<PersonalCalendarDraft>({ title: "", description: "", startDate: "", startTime: null, repeat: "none", untilDate: null });
  const request = useRef<{ id: string; payload: string } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => setToday(new Date());
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setPersonalLoading(true);
    void (async () => {
      try {
        const result = await calendarResponse(await fetch("/api/v1/personal-calendar", { cache: "no-store", signal: controller.signal }));
        if (!Array.isArray(result.events)) throw new Error("Liste des événements personnels invalide.");
        const parsed = result.events.map(parsePersonalCalendarEvent);
        if (parsed.some(event => !event)) throw new Error("Un événement personnel contient des données invalides.");
        setPersonalEvents(parsed.filter((event): event is PersonalCalendarEvent => event !== null));
        setPersonalError("");
      } catch (reason) {
        if (!controller.signal.aborted) setPersonalError(reason instanceof Error ? reason.message : "Chargement des événements personnels impossible.");
      } finally {
        if (!controller.signal.aborted) setPersonalLoading(false);
      }
    })();
    return () => controller.abort();
  }, [open, personalRevision]);

  useEffect(() => {
    if (!open) return;
    const panel = dialog.current;
    const triggerButton = trigger.current;
    panel?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); return; }
      if (event.key !== "Tab" || !panel) return;
      const controls = Array.from(panel.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])"));
      if (!controls.length) return;
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls[controls.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === controls[controls.length - 1]) { event.preventDefault(); controls[0].focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); triggerButton?.focus(); };
  }, [open]);

  const openCalendar = () => {
    const now = new Date();
    setToday(now);
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelected(calendarDateKey(now));
    setOpen(true);
    setCreating(false);
    setCreateError("");
    onRefresh();
  };
  const goToday = () => {
    const now = new Date();
    setToday(now);
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelected(calendarDateKey(now));
  };
  const moveMonth = (offset: number) => {
    if (!month) return;
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1);
    setMonth(next);
    setSelected(calendarDateKey(next));
  };
  const firstOffset = month ? (month.getDay() + 6) % 7 : 0;
  const daysInMonth = month ? new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() : 0;
  const cellCount = Math.ceil((firstOffset + daysInMonth) / 7) * 7;
  const personalOccurrences: CalendarEvent[] = [];
  if (month) for (let index = 0; index < cellCount; index++) {
    const date = calendarDateKey(new Date(month.getFullYear(), month.getMonth(), index - firstOffset + 1));
    for (const event of personalEvents) if (personalEventOccursOn(event, date)) {
      personalOccurrences.push({ id: `personal:${event.id}:${date}`, title: event.title, projectTitle: "Personnel", kind: "personal", date, time: event.startTime || undefined, description: event.description });
    }
  }
  const calendarEvents = [...events, ...personalOccurrences].sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || "") || a.title.localeCompare(b.title, "fr"));
  const selectedEvents = calendarEvents.filter(event => event.date === selected);
  const selectedDate = selected ? new Date(`${selected}T12:00:00`) : null;

  const startCreating = () => {
    request.current = null;
    setDraft({ title: "", description: "", startDate: selected, startTime: null, repeat: "none", untilDate: null });
    setCreateError("");
    setCreating(true);
  };
  const createEvent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const clean = parsePersonalCalendarDraft(draft);
    if (!clean) { setCreateError("Vérifiez le titre, la date, l’heure et la fin de répétition."); return; }
    const payload = JSON.stringify(clean);
    if (!request.current || request.current.payload !== payload) request.current = { id: crypto.randomUUID(), payload };
    setSaving(true);
    setCreateError("");
    try {
      const result = await calendarResponse(await fetch("/api/v1/personal-calendar", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...clean, requestId: request.current.id }),
      }));
      const created = parsePersonalCalendarEvent(result.event);
      if (!created) throw new Error("La création de l’événement n’a pas été confirmée.");
      setPersonalEvents(current => [...current.filter(item => item.id !== created.id), created]);
      setPersonalRevision(value => value + 1);
      setSelected(created.startDate);
      const [year, selectedMonth] = created.startDate.split("-").map(Number);
      setMonth(new Date(year, selectedMonth - 1, 1));
      setCreating(false);
    } catch (reason) {
      setCreateError(reason instanceof Error ? reason.message : "Création de l’événement impossible.");
    } finally {
      setSaving(false);
    }
  };

  return <>
    <button ref={trigger} type="button" className="calendar-trigger" onClick={openCalendar} aria-label="Ouvrir mon calendrier">
      <span>{today ? today.toLocaleDateString("fr-CH", { month: "short" }).replace(".", "") : "—"}</span>
      <strong>{today?.getDate() ?? "–"}</strong>
    </button>
    {open && month && <div className="calendar-backdrop" onMouseDown={() => setOpen(false)}>
      <div ref={dialog} className="calendar-dialog" role="dialog" aria-modal="true" aria-labelledby="calendar-title" onMouseDown={event => event.stopPropagation()}>
        <div className="calendar-heading">
          <div><span>EURÊKA GROUP</span><h2 id="calendar-title">Mon calendrier</h2></div>
          <button type="button" className="calendar-close" onClick={() => setOpen(false)} aria-label="Fermer le calendrier">×</button>
        </div>
        <div className="calendar-toolbar">
          <div className="calendar-navigation">
            <button type="button" onClick={() => moveMonth(-1)} aria-label="Mois précédent">‹</button>
            <button type="button" onClick={goToday}>Aujourd’hui</button>
            <button type="button" onClick={() => moveMonth(1)} aria-label="Mois suivant">›</button>
          </div>
          <h3>{month.toLocaleDateString("fr-CH", { month: "long", year: "numeric" })}</h3>
        </div>
        {loading && <p className="calendar-message" role="status">Actualisation des événements…</p>}
        {error && <p className="calendar-message" role="alert">Impossible d’actualiser les événements. Les données affichées peuvent être anciennes.</p>}
        {invalidDates > 0 && <p className="calendar-message" role="alert">{invalidDates} date(s) invalide(s) ne peuvent pas être affichées.</p>}
        <div className="calendar-layout">
          <div className="calendar-grid" aria-label="Jours du mois">
            {weekdays.map(day => <div className="calendar-weekday" key={day}>{day}</div>)}
            {Array.from({ length: cellCount }, (_, index) => {
              const date = new Date(month.getFullYear(), month.getMonth(), index - firstOffset + 1);
              const key = calendarDateKey(date);
              const dayEvents = calendarEvents.filter(event => event.date === key);
              return <button type="button" key={key} className={`calendar-day${date.getMonth() !== month.getMonth() ? " outside" : ""}${key === selected ? " selected" : ""}${today && key === calendarDateKey(today) ? " today" : ""}`} onClick={() => { setSelected(key); if (date.getMonth() !== month.getMonth()) setMonth(new Date(date.getFullYear(), date.getMonth(), 1)); }} aria-label={`${date.toLocaleDateString("fr-CH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${dayEvents.length} événement(s)`} aria-pressed={key === selected}>
                <span>{date.getDate()}</span>
                <div className="calendar-day-events">{dayEvents.slice(0, 2).map(event => <small key={event.id} className={event.kind}>{event.title}</small>)}{dayEvents.length > 2 && <small>+{dayEvents.length - 2} autre(s)</small>}</div>
              </button>;
            })}
          </div>
          <aside className="calendar-agenda">
            <span>ÉVÉNEMENTS</span>
            <h3>{selectedDate?.toLocaleDateString("fr-CH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3>
            {personalLoading && <p role="status">Chargement des événements personnels…</p>}
            {personalError && <p className="calendar-personal-error" role="alert">Événements personnels indisponibles : {personalError} <button type="button" onClick={() => setPersonalRevision(value => value + 1)}>Réessayer</button></p>}
            {!creating && <button type="button" className="calendar-create-button" disabled={personalLoading} onClick={startCreating}>+ Créer un événement</button>}
            {creating && <form className="calendar-event-form" onSubmit={createEvent}>
              <h4>Nouvel événement personnel</h4>
              <label>Titre<input required maxLength={160} value={draft.title} disabled={saving} onChange={event => setDraft(current => ({ ...current, title: event.target.value }))}/></label>
              <label>Date<input type="date" required min="1000-01-01" max="9999-12-31" value={draft.startDate} disabled={saving} onChange={event => setDraft(current => ({ ...current, startDate: event.target.value }))}/></label>
              <label>Heure (facultative)<input type="time" value={draft.startTime || ""} disabled={saving} onChange={event => setDraft(current => ({ ...current, startTime: event.target.value || null }))}/></label>
              <label>Répétition<select value={draft.repeat} disabled={saving} onChange={event => {
                const repeat = repeatOptions.find(option => option.value === event.target.value)?.value;
                if (repeat) setDraft(current => ({ ...current, repeat, untilDate: repeat === "none" ? null : current.untilDate }));
              }}>{repeatOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              {draft.repeat !== "none" && <label>Répéter jusqu’au (facultatif)<input type="date" min={draft.startDate} max="9999-12-31" value={draft.untilDate || ""} disabled={saving} onChange={event => setDraft(current => ({ ...current, untilDate: event.target.value || null }))}/></label>}
              <label>Description (facultative)<textarea maxLength={2000} rows={3} value={draft.description} disabled={saving} onChange={event => setDraft(current => ({ ...current, description: event.target.value }))}/></label>
              {createError && <p role="alert">{createError}</p>}
              <div><button type="submit" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</button><button type="button" disabled={saving} onClick={() => setCreating(false)}>Annuler</button></div>
            </form>}
            {selectedEvents.length ? selectedEvents.map(event => <article key={event.id} className={`calendar-event ${event.kind}`}>
              <small>{labels[event.kind]}{event.time ? ` · ${event.time}` : ""}{event.cancelled ? " · Annulé" : ""}</small>
              <strong>{event.title}</strong><p>{event.projectTitle}</p>
              {event.description && <p className="calendar-description">{event.description}</p>}
              {event.projectId && <button type="button" onClick={() => { if (event.projectId) { setOpen(false); onOpenProject(event.projectId); } }}>Voir le projet →</button>}
            </article>) : <p>Aucun événement pour cette date.</p>}
          </aside>
        </div>
      </div>
    </div>}
  </>;
}
