"use client";

import { useEffect, useState, type FormEvent } from "react";

type Settings = { eurekaBasisPoints: number | null; tradeBasisPoints: Record<string, number> };
type SettingsResponse = { settings: Settings; revision: number };

function percentageToBasisPoints(value: string): number | null {
  const match = value.trim().match(/^(\d{1,3})(?:[.,](\d{1,2}))?$/);
  if (!match) return null;
  const result = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return result <= 10_000 ? result : null;
}

function readSettings(value: unknown): SettingsResponse {
  if (!value || typeof value !== "object" || !("settings" in value) || !("revision" in value)) throw new Error("Réponse des paramètres invalide.");
  const { settings, revision } = value;
  if (!settings || typeof settings !== "object" || !("eurekaBasisPoints" in settings) || !("tradeBasisPoints" in settings) || typeof revision !== "number" || !Number.isSafeInteger(revision)) throw new Error("Réponse des paramètres invalide.");
  const { eurekaBasisPoints, tradeBasisPoints } = settings;
  const validRate = (rate: unknown): rate is number => typeof rate === "number" && Number.isInteger(rate) && rate >= 0 && rate <= 10_000;
  if ((eurekaBasisPoints !== null && !validRate(eurekaBasisPoints)) || !tradeBasisPoints || typeof tradeBasisPoints !== "object" || Array.isArray(tradeBasisPoints) || !Object.values(tradeBasisPoints).every(validRate)) throw new Error("Réponse des paramètres invalide.");
  return { settings: { eurekaBasisPoints, tradeBasisPoints: Object.fromEntries(Object.entries(tradeBasisPoints)) }, revision };
}

export default function CommissionSettings({ tradeId }: { tradeId?: string }) {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/v1/finance/commission-settings", { cache: "no-store", signal: controller.signal });
        const payload: unknown = await response.json();
        if (!response.ok) throw new Error("Impossible de charger les taux de commission.");
        const result = readSettings(payload);
        const rate = tradeId ? result.settings.tradeBasisPoints[tradeId] : result.settings.eurekaBasisPoints;
        setData(result);
        setValue(rate == null ? "" : String(rate / 100));
        setError("");
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Impossible de charger les taux de commission.");
      }
    }
    void load();
    return () => controller.abort();
  }, [tradeId, reload]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const rate = percentageToBasisPoints(value);
    if (rate === null) {
      setError("Saisissez un taux entre 0 et 100 %, avec deux décimales au maximum.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    const settings = tradeId
      ? { ...data.settings, tradeBasisPoints: { ...data.settings.tradeBasisPoints, [tradeId]: rate } }
      : { ...data.settings, eurekaBasisPoints: rate };
    try {
      const response = await fetch("/api/v1/finance/commission-settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ settings, revision: data.revision }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const detail = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error : "Impossible d’enregistrer le taux.";
        throw new Error(detail);
      }
      setData(readSettings(payload));
      setMessage("Taux enregistré.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Impossible d’enregistrer le taux.");
    } finally {
      setSaving(false);
    }
  }

  return <form className="commission-settings" onSubmit={event => void save(event)}>
    <label>{tradeId ? "Commission de l’admin métier" : "Commission Eurêka"}
      <span><input type="text" inputMode="decimal" value={value} onChange={event => setValue(event.target.value)} placeholder="Non défini" maxLength={6} disabled={!data || saving} aria-describedby={tradeId ? "trade-commission-help" : "eureka-commission-help"} /> %</span>
    </label>
    <small id={tradeId ? "trade-commission-help" : "eureka-commission-help"}>Le total des deux commissions ne peut pas dépasser 100 %. Les taux enregistrés ne déclenchent encore aucun paiement.</small>
    <div><button type="submit" className="primary" disabled={!data || saving}>{saving ? "Enregistrement…" : "Enregistrer"}</button> <button type="button" disabled={saving} onClick={() => { setData(null); setMessage(""); setReload(current => current + 1); }}>Recharger</button></div>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </form>;
}
