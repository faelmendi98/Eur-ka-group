"use client";

import { useEffect, useRef, useState } from "react";
import { calendarDateKey, type CalendarEvent } from "./calendar-events";

const weekdays = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const labels = { session: "Séance", task: "Échéance", milestone: "Jalon" };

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
    const panel = dialog.current;
    const triggerButton = trigger.current;
    panel?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); return; }
      if (event.key !== "Tab" || !panel) return;
      const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      if (!buttons.length) return;
      if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus(); }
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
  const selectedEvents = events.filter(event => event.date === selected);
  const selectedDate = selected ? new Date(`${selected}T12:00:00`) : null;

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
              const dayEvents = events.filter(event => event.date === key);
              return <button type="button" key={key} className={`calendar-day${date.getMonth() !== month.getMonth() ? " outside" : ""}${key === selected ? " selected" : ""}${today && key === calendarDateKey(today) ? " today" : ""}`} onClick={() => { setSelected(key); if (date.getMonth() !== month.getMonth()) setMonth(new Date(date.getFullYear(), date.getMonth(), 1)); }} aria-label={`${date.toLocaleDateString("fr-CH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${dayEvents.length} événement(s)`} aria-pressed={key === selected}>
                <span>{date.getDate()}</span>
                <div className="calendar-day-events">{dayEvents.slice(0, 2).map(event => <small key={event.id} className={event.kind}>{event.title}</small>)}{dayEvents.length > 2 && <small>+{dayEvents.length - 2} autre(s)</small>}</div>
              </button>;
            })}
          </div>
          <aside className="calendar-agenda">
            <span>ÉVÉNEMENTS</span>
            <h3>{selectedDate?.toLocaleDateString("fr-CH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3>
            {selectedEvents.length ? selectedEvents.map(event => <article key={event.id} className={`calendar-event ${event.kind}`}>
              <small>{labels[event.kind]}{event.time ? ` · ${event.time}` : ""}{event.cancelled ? " · Annulé" : ""}</small>
              <strong>{event.title}</strong><p>{event.projectTitle}</p>
              {event.projectId && <button type="button" onClick={() => { if (event.projectId) { setOpen(false); onOpenProject(event.projectId); } }}>Voir le projet →</button>}
            </article>) : <p>Aucun événement pour cette date.</p>}
          </aside>
        </div>
      </div>
    </div>}
  </>;
}
