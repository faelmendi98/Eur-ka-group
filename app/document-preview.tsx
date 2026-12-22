"use client";

import { useEffect, useState, type ReactNode } from "react";

function PreviewDialog({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [error, setError] = useState("");
  const isPdf = /\.pdf$/i.test(name);
  const isDocx = /\.docx$/i.test(name);

  useEffect(() => {
    if (!isPdf && !isDocx) return;
    const controller = new AbortController();
    let objectUrl = "";
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Impossible de charger ce document. Vérifiez vos droits et réessayez.");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        if (isPdf) {
          objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
          setPreviewUrl(objectUrl);
        } else {
          const { renderAsync } = await import("docx-preview");
          const container = document.createElement("div");
          await renderAsync(await blob.arrayBuffer(), container, undefined, {
            ignoreLastRenderedPageBreak: false,
            renderAltChunks: false,
            useBase64URL: true,
          });
          if (controller.signal.aborted) return;
          container.querySelectorAll("a").forEach(link => link.removeAttribute("href"));
          setPreviewHtml(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"></head><body>${container.innerHTML}</body></html>`);
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error && !isDocx ? reason.message : "Impossible de charger ou d’afficher ce document.");
      }
    }
    void load();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, isPdf, isDocx]);

  const supported = isPdf || isDocx;
  return <div className="document-preview-backdrop" onMouseDown={onClose}>
    <section className="document-preview" role="dialog" aria-modal="true" aria-label={`Aperçu de ${name}`} onMouseDown={event => event.stopPropagation()}>
      <header><strong>{name}</strong><button type="button" onClick={onClose}>Fermer</button></header>
      {isDocx && <p className="document-preview-notice">L’aperçu peut différer de la mise en page dans Word.</p>}
      {!supported ? <p>La prévisualisation de ce format n’est pas encore disponible. Pour un ancien fichier Word, utilisez le format DOCX ou PDF.</p>
        : error ? <p role="alert">{error}</p>
        : previewUrl ? <iframe title={`Aperçu de ${name}`} src={previewUrl} />
        : previewHtml ? <iframe title={`Aperçu de ${name}`} sandbox="" srcDoc={previewHtml} />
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
