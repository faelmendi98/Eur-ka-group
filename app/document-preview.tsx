"use client";

import { useEffect, useState, type ReactNode } from "react";

function PreviewDialog({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const [previewUrl, setPreviewUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!/\.pdf$/i.test(name)) return;
    const controller = new AbortController();
    let objectUrl = "";
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Impossible de charger ce document. Vérifiez vos droits et réessayez.");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        setPreviewUrl(objectUrl);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Impossible de charger ce document.");
      }
    }
    void load();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, name]);

  const supported = /\.pdf$/i.test(name);
  return <div className="document-preview-backdrop" onMouseDown={onClose}>
    <section className="document-preview" role="dialog" aria-modal="true" aria-label={`Aperçu de ${name}`} onMouseDown={event => event.stopPropagation()}>
      <header><strong>{name}</strong><button type="button" onClick={onClose}>Fermer</button></header>
      {!supported ? <p>La prévisualisation de ce format n’est pas encore disponible.</p>
        : error ? <p role="alert">{error}</p>
        : previewUrl ? <iframe title={`Aperçu de ${name}`} src={previewUrl} />
        : <p>Chargement du document…</p>}
    </section>
  </div>;
}

export default function DocumentPreview({ url, name, className, children }: { url: string; name: string; className?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={className} onClick={() => setOpen(true)}>{children || "Consulter"}</button>
    {open && <PreviewDialog url={url} name={name} onClose={() => setOpen(false)} />}
  </>;
}
