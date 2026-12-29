"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import "./item-engagement.css";

export type ItemDestination = {
  projectId: string;
  kind: string;
  itemId: string;
  label: string;
};

type Item = ItemDestination & {
  subscribed: boolean;
  pinned: boolean;
};

type Engagement = {
  items: Item[];
  loading: boolean;
  error: string;
  busy: string | null;
  update: (item: Item) => Promise<void>;
  reload: () => void;
  openItem: (item: ItemDestination) => void;
  pendingItem: ItemDestination | null;
  consumeItem: () => void;
};

const EngagementContext = createContext<Engagement | null>(null);
const itemKey = (item: Pick<Item, "projectId" | "kind" | "itemId">) =>
  JSON.stringify([item.projectId, item.kind, item.itemId]);

export function ItemEngagementProvider({ children, enabled, onOpenProject }: { children: ReactNode; enabled: boolean; onOpenProject: (projectId: string) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [pendingItem, setPendingItem] = useState<ItemDestination | null>(null);
  const reload = useCallback(() => setRevision(value => value + 1), []);
  const consumeItem = useCallback(() => setPendingItem(null), []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void (async () => {
      setLoading(true);
      try {
        const response = await fetch("/api/v1/item-engagement", { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Chargement des favoris impossible.");
        if (!Array.isArray(result.items)) throw new Error("Réponse des favoris invalide.");
        setItems(result.items);
        setError("");
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Chargement des favoris impossible.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [enabled, revision]);

  const update = async (item: Item) => {
    setBusy(itemKey(item));
    try {
      const response = await fetch("/api/v1/item-engagement", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(item),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Enregistrement impossible.");
      if (!result.item) throw new Error("Enregistrement non confirmé.");
      setItems(current => [...current.filter(existing => itemKey(existing) !== itemKey(item)), result.item]);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Enregistrement impossible.");
    } finally {
      setBusy(null);
    }
  };

  return <EngagementContext.Provider value={enabled ? { items, loading, error, busy, update, reload, pendingItem, consumeItem, openItem: item => { setPendingItem(item); onOpenProject(item.projectId); } } : null}>
    {enabled && error && <p className="item-engagement-error" role="alert">{error} <button type="button" onClick={reload}>Réessayer</button></p>}
    {children}
  </EngagementContext.Provider>;
}

export function ItemEngagementButtons({ projectId, kind, itemId, label, available = true }: Pick<Item, "projectId" | "kind" | "itemId" | "label"> & { available?: boolean }) {
  const engagement = useContext(EngagementContext);
  const current = engagement?.items.find(item => itemKey(item) === itemKey({ projectId, kind, itemId }));
  const item: Item = { projectId, kind, itemId, label, subscribed: current?.subscribed ?? false, pinned: current?.pinned ?? false };
  const disabled = !engagement || !available || engagement.loading || Boolean(engagement.busy) || Boolean(engagement.error);
  const notificationsDisabled = disabled || !["project", "task", "subject", "board"].includes(kind);
  const notificationsLabel = notificationsDisabled
    ? "Notifications d’abonnement indisponibles"
    : `${item.subscribed ? "Désactiver" : "Activer"} les notifications des tâches, volets, boards et échéances (couverture partielle)`;
  return <span className="item-engagement-actions" onClick={event => event.stopPropagation()}>
    <button type="button" disabled={notificationsDisabled} aria-pressed={item.subscribed} title={notificationsLabel} aria-label={`${notificationsLabel} pour ${label}`} onClick={() => void engagement?.update({ ...item, subscribed: !item.subscribed })}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20h4"/></svg>
    </button>
    <button type="button" disabled={disabled} aria-pressed={item.pinned} title={disabled ? "Épinglage indisponible pour le moment" : item.pinned ? "Retirer des accès rapides" : "Épingler aux accès rapides"} aria-label={`${item.pinned ? "Retirer" : "Épingler"} ${label} ${item.pinned ? "des" : "aux"} accès rapides`} onClick={() => void engagement?.update({ ...item, pinned: !item.pinned })}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 3 8 0-1 5 3 3v2H6v-2l3-3-1-5ZM12 13v8"/></svg>
    </button>
  </span>;
}

export function PinnedItems() {
  const engagement = useContext(EngagementContext);
  if (!engagement) return null;
  const pinned = engagement.items.filter(item => item.pinned && (["project", "task", "subject"].includes(item.kind)||(item.kind==="board"&&process.env.NEXT_PUBLIC_SHARED_BOARDS_ENABLED==="true")));
  return <>
    {pinned.map(item => <div className="quick-card-wrap" key={itemKey(item)}>
      <button type="button" onClick={() => engagement.openItem(item)}><i>◆</i><b>{item.label}</b><small>Ouvrir {item.kind === "task" ? "la tâche" : item.kind === "subject" ? "le volet" : item.kind==="board"?"le board":"le projet"}</small></button>
      <button type="button" className="quick-remove" aria-label={`Retirer ${item.label} des accès rapides`} disabled={Boolean(engagement.busy)} onClick={() => void engagement.update({ ...item, pinned: false })}>×</button>
    </div>)}
  </>;
}

export function usePendingItemDestination() {
  const engagement = useContext(EngagementContext);
  return { item: engagement?.pendingItem ?? null, consume: engagement?.consumeItem };
}
