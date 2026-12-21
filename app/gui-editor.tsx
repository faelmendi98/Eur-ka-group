"use client";

import { useEffect, useRef, useState } from "react";
import savedDesign from "./gui-design.json";
import { guiCss, parseGuiDesign, type GuiDesign, type GuiStyle } from "./gui-design";
import { copyCandidates, defaultCopy, useGuiCopy } from "./gui-copy";
import { parseGuiCopy } from "./gui-copy-schema";

const initialDesign = parseGuiDesign(savedDesign);
const draftKey = "eureka-application-gui-draft";
const copyDraftKey = "eureka-application-copy-draft";
const transientClasses = new Set(["active", "selected", "open", "visible", "disabled", "loading", "hover", "focus"]);

function selectorFor(element: Element): string | null {
  const root = element.closest("main.login-screen, main.app-shell");
  if (!root) return null;
  const parts: string[] = [];
  let current: Element | null = element;
  while (current && current !== root) {
    const tag = current.tagName.toLowerCase();
    if (!/^[a-z][a-z0-9-]*$/.test(tag)) return null;
    const classes = Array.from(current.classList).filter((name) =>
      /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name) && !transientClasses.has(name.toLowerCase()),
    );
    parts.unshift(`${tag}${classes.map((name) => `.${name}`).join("")}`);
    current = current.parentElement;
  }
  const selector = `main.${root.classList.contains("login-screen") ? "login-screen" : "app-shell"}${parts.map((part) => ` > ${part}`).join("")}`;
  return selector.length <= 1500 ? selector : null;
}

export default function GuiEditor({ enabled }: { enabled: boolean }) {
  const [design, setDesign] = useState<GuiDesign>(initialDesign);
  const [local, setLocal] = useState(false);
  const [open, setOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState("");
  const [count, setCount] = useState(0);
  const [styleDirty, setStyleDirty] = useState(false);
  const [copyDirty, setCopyDirty] = useState(false);
  const [copyKey, setCopyKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [panelLeft, setPanelLeft] = useState(false);
  const [message, setMessage] = useState("");
  const revision = useRef(0);
  const { values: copies, update: updateCopy, replace: replaceCopies } = useGuiCopy();
  const dirty = styleDirty || copyDirty;

  useEffect(() => {
    setLocal(["localhost", "127.0.0.1", "::1"].includes(window.location.hostname));
  }, []);

  useEffect(() => {
    if (!dirty) return;
    try {
      if (styleDirty) localStorage.setItem(draftKey, JSON.stringify(design));
      if (copyDirty) localStorage.setItem(copyDraftKey, JSON.stringify(copies));
    }
    catch { setMessage("Impossible de conserver le brouillon dans ce navigateur."); }
  }, [design, copies, dirty, styleDirty, copyDirty]);

  useEffect(() => {
    if (!enabled || !open || !selecting) return;
    const select = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const selector = selectorFor(event.target);
      if (!selector) return;
      event.preventDefault();
      event.stopPropagation();
      setSelected(selector);
      setCount(document.querySelectorAll(selector).length);
      const copyElement = event.target.closest<HTMLElement>("[data-gui-copy], [data-gui-copy-key]");
      const group = copyElement?.dataset.guiCopy;
      const directText = copyElement ? Array.from(copyElement.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.nodeValue || "").join("") : "";
      const matches = group ? copyCandidates(group, directText, copies) : [];
      const explicitKey = copyElement?.dataset.guiCopyKey;
      setCopyKey(explicitKey && defaultCopy(explicitKey) ? explicitKey : matches.length === 1 ? matches[0] : "");
      setSelecting(false);
    };
    document.addEventListener("click", select, true);
    return () => document.removeEventListener("click", select, true);
  }, [enabled, open, selecting, copies]);

  const start = () => {
    try {
      const draft = localStorage.getItem(draftKey);
      if (draft) {
        setDesign(parseGuiDesign(JSON.parse(draft)));
        setStyleDirty(true);
        setMessage("Brouillon restauré : enregistrez-le dans le projet.");
      }
      const copyDraft = localStorage.getItem(copyDraftKey);
      if (copyDraft) {
        replaceCopies(parseGuiCopy(JSON.parse(copyDraft)));
        setCopyDirty(true);
        setMessage("Brouillon restauré : enregistrez-le dans le projet.");
      }
    } catch {
      setMessage("Brouillon invalide : le design enregistré est conservé.");
    }
    setOpen(true);
  };

  const style = design.rules.find((rule) => rule.selector === selected)?.style || {};
  const update = (patch: Partial<GuiStyle>) => {
    revision.current += 1;
    setDesign((previous) => {
      const current = previous.rules.find((rule) => rule.selector === selected);
      return { rules: [...previous.rules.filter((rule) => rule.selector !== selected), { selector: selected, style: { ...current?.style, ...patch } }] };
    });
    setStyleDirty(true);
  };

  const save = async () => {
    const savedRevision = revision.current;
    setSaving(true);
    try {
      const post = async (body: object) => {
        const response = await fetch("/.netlify/functions/save-landing-design", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        const result: { error?: string } = await response.json();
        if (!response.ok) throw new Error(result.error || "Enregistrement refusé.");
      };
      if (styleDirty) await post({ kind: "application", design });
      if (copyDirty) await post({ kind: "application-copy", texts: copies });
      if (savedRevision === revision.current) {
        localStorage.removeItem(draftKey);
        localStorage.removeItem(copyDraftKey);
        setStyleDirty(false);
        setCopyDirty(false);
        setMessage("Modifications enregistrées dans le projet.");
      } else {
        setMessage("Enregistré ; de nouvelles modifications restent à enregistrer.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? `Enregistrement impossible : ${error.message}` : "Enregistrement impossible.");
    } finally { setSaving(false); }
  };

  return (
    <>
      <style>{guiCss(design)}</style>
      {enabled && local && !open && <button className="gui-edit-open" onClick={start}>Modifier les pages du site</button>}
      {enabled && local && open && (
        <aside className={`gui-editor${panelLeft ? " gui-editor-left" : ""}`} aria-label="Éditeur du design">
          <strong>DESIGN LOCAL {dirty ? "· BROUILLON" : ""}</strong>
          <button onClick={() => setPanelLeft(!panelLeft)}>{panelLeft ? "Panneau à droite" : "Panneau à gauche"}</button>
          <p>Choisissez « Sélectionner », puis cliquez sur un élément. Utilisez « Naviguer » pour ouvrir les autres écrans.</p>
          <button onClick={() => setSelecting(!selecting)}>{selecting ? "Naviguer dans le site" : "Sélectionner un élément"}</button>
          {selected && (
            <>
              {copyKey ? <><label>Contenu<textarea value={copies[copyKey] ?? defaultCopy(copyKey)} onChange={(event) => { revision.current += 1; updateCopy(copyKey, event.target.value); setCopyDirty(true); }} /></label><button onClick={() => { revision.current += 1; updateCopy(copyKey, defaultCopy(copyKey)); setCopyDirty(true); }}>Réinitialiser le texte</button></> : <p>Ce texte n’est pas encore modifiable ici ou provient de données.</p>}
              <p>{count} élément(s) correspondant(s) sur cet écran. La modification s’applique à tous les éléments du même type.</p>
              <label>Police<select value={style.fontFamily || ""} onChange={(event) => update({ fontFamily: (event.target.value || undefined) as GuiStyle["fontFamily"] })}><option value="">Par défaut</option>{["Arial", "Georgia", "Verdana", "Tahoma", "Trebuchet MS"].map((font) => <option key={font}>{font}</option>)}</select></label>
              <label>Taille du texte (px)<input type="number" min="0" max="3000" value={style.fontSize ?? ""} onChange={(event) => update({ fontSize: event.target.value ? Number(event.target.value) : undefined })} /></label>
              <div className="gui-editor-row">
                <label>Couleur du texte<input type="color" value={style.color || "#f5eadb"} onChange={(event) => update({ color: event.target.value })} /></label>
                <label>Fond<input type="color" value={style.backgroundColor || "#2b1b11"} onChange={(event) => update({ backgroundColor: event.target.value })} /></label>
              </div>
              <div className="gui-editor-row">
                <label>Largeur (px)<input type="number" min="0" max="3000" value={style.width ?? ""} onChange={(event) => update({ width: event.target.value ? Number(event.target.value) : undefined })} /></label>
                <label>Hauteur min. (px)<input type="number" min="0" max="3000" value={style.minHeight ?? ""} onChange={(event) => update({ minHeight: event.target.value ? Number(event.target.value) : undefined })} /></label>
              </div>
              <label>Arrondi (px)<input type="number" min="0" max="3000" value={style.borderRadius ?? ""} onChange={(event) => update({ borderRadius: event.target.value ? Number(event.target.value) : undefined })} /></label>
              <div className="gui-editor-row">
                <label>Décalage horizontal (px)<input type="number" min="-3000" max="3000" value={style.x ?? ""} onChange={(event) => update({ x: event.target.value ? Number(event.target.value) : undefined })} /></label>
                <label>Décalage vertical (px)<input type="number" min="-3000" max="3000" value={style.y ?? ""} onChange={(event) => update({ y: event.target.value ? Number(event.target.value) : undefined })} /></label>
              </div>
              <button onClick={() => { revision.current += 1; setDesign((previous) => ({ rules: previous.rules.filter((rule) => rule.selector !== selected) })); setStyleDirty(true); }}>Réinitialiser le style</button>
            </>
          )}
          <button className="gui-editor-save" disabled={saving} onClick={save}>{saving ? "Enregistrement…" : "Enregistrer dans le projet"}</button>
          <button onClick={() => { setOpen(false); setSelecting(false); }}>Fermer</button>
          {message && <p role="status">{message}</p>}
        </aside>
      )}
    </>
  );
}
