"use client";

import { Children, Fragment, cloneElement, isValidElement, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import savedDesign from "./landing-design.json";
import { parseDesign, safeHref, type Addition, type Design, type ElementDesign, type PublicPage } from "./landing-design";

type ElementProps = { children?: ReactNode; style?: CSSProperties; "data-design-key"?: string; "aria-hidden"?: boolean | "true" | "false" };

const draftKey = "eureka-landing-design-draft";

const initialDesign = parseDesign(savedDesign);

function textContent(node: ReactNode): string | null {
  let text = "";
  let valid = true;
  Children.forEach(node, (child) => {
    if (typeof child === "string" || typeof child === "number") text += String(child);
    else if (isValidElement(child) && child.type === "br") text += "\n";
    else if (isValidElement<ElementProps>(child) && (child.props["aria-hidden"] === true || child.props["aria-hidden"] === "true")) return;
    else if (isValidElement<ElementProps>(child) && (child.type === "strong" || child.type === "small")) {
      const nested = textContent(child.props.children);
      if (nested !== null) text += nested;
    }
    else if (child != null && typeof child !== "boolean") valid = false;
  });
  return valid && text.trim() ? text : null;
}

export default function LandingEditor({ page, children }: { page: PublicPage; children: (additions: ReactNode, plans: ReactNode) => ReactElement }) {
  const [design, setDesign] = useState<Design>(initialDesign);
  const [local, setLocal] = useState(false);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [newType, setNewType] = useState<Addition["type"]>("texte");
  const [newText, setNewText] = useState("");
  const [newHref, setNewHref] = useState("#accueil");
  const [saving, setSaving] = useState(false);
  const revision = useRef(0);

  useEffect(() => {
    setLocal(["localhost", "127.0.0.1", "::1"].includes(window.location.hostname));
  }, []);

  useEffect(() => {
    if (!dirty) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(design));
    } catch {
      setMessage("Impossible de conserver le brouillon dans ce navigateur. Enregistrez-le dans le projet.");
    }
  }, [design, dirty]);

  const startEditing = () => {
    try {
      const draft = localStorage.getItem(draftKey);
      if (draft) {
        setDesign(parseDesign(JSON.parse(draft)));
        setDirty(true);
        setMessage("Brouillon local restauré. Enregistrez-le dans le projet pour le publier.");
      }
      setEditing(true);
    } catch {
      setEditing(true);
      setMessage("Brouillon local invalide : le design enregistré est affiché. Modifier une valeur remplacera ce brouillon.");
    }
  };

  const update = (patch: ElementDesign) => {
    revision.current += 1;
    setDesign((previous) => ({ ...previous, elements: { ...previous.elements, [selected]: { ...previous.elements[selected], ...patch } } }));
    setDirty(true);
  };

  const save = async () => {
    const savedRevision = revision.current;
    setSaving(true);
    try {
      const response = await fetch("/.netlify/functions/save-landing-design", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(design),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Le serveur local a refusé l’enregistrement.");
      if (revision.current === savedRevision) {
        localStorage.removeItem(draftKey);
        setDirty(false);
        setMessage("Design enregistré dans le projet. Il sera inclus lorsque vous pousserez vos modifications.");
      } else {
        setMessage("Design enregistré. De nouvelles modifications restent à enregistrer.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? `Enregistrement impossible : ${error.message}` : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  };

  const additions = design.additions.filter((item) => item.page === page && item.type !== "formule").map((item) => (
    <div key={item.id} data-design-key={`addition-${item.id}`} className="landing-added-block">
      {item.type === "bouton" && safeHref(item.href)
        ? <a data-design-key={`addition-${item.id}-text`} className="landing-primary landing-primary-link" href={item.href}>{item.text}</a>
        : <p data-design-key={`addition-${item.id}-text`}>{item.text}</p>}
    </div>
  ));
  const plans = design.additions.filter((item) => item.page === page && item.type === "formule").map((item) => (
    <article key={item.id} data-design-key={`addition-${item.id}`}>
      <h3 data-design-key={`addition-${item.id}-title`}>{item.text}</h3>
      <p data-design-key={`addition-${item.id}-price`}>Prix à définir</p>
      <p data-design-key={`addition-${item.id}-description`}>Description de la formule.</p>
    </article>
  ));

  const decorate = (node: ReactNode, path: string): ReactNode => {
    if (!isValidElement<ElementProps>(node)) return node;
    if (node.type === Fragment) return cloneElement(node, undefined, Children.map(node.props.children, (child, index) => decorate(child, `${path}.${index}`)));
    if (typeof node.type !== "string") return node;
    const id = node.props["data-design-key"] || path;
    const value = design.elements[id] || {};
    const originalText = textContent(node.props.children);
    const style: CSSProperties = {
      ...node.props.style,
      ...(value.color ? { color: value.color } : {}),
      ...(value.background ? { background: value.background } : {}),
      ...(value.width != null ? { width: value.width, maxWidth: "100%" } : {}),
      ...(value.height != null ? { minHeight: value.height } : {}),
      ...(value.x || value.y ? { position: "relative", left: value.x || 0, top: value.y || 0 } : {}),
      ...(value.hidden ? (editing ? { opacity: 0.4 } : { display: "none" }) : {}),
      ...(value.text != null && originalText != null ? { whiteSpace: "pre-line" } : {}),
    };
    const content = value.text != null && originalText != null
      ? [value.text, ...Children.toArray(node.props.children).flatMap((child, index) =>
        isValidElement<ElementProps>(child) && (child.props["aria-hidden"] === true || child.props["aria-hidden"] === "true")
          ? [decorate(child, `${id}.${index}`)] : [])]
      : Children.map(node.props.children, (child, index) => decorate(child, `${id}.${index}`));
    return cloneElement(node, {
      ...node.props,
      style,
      "data-design-id": id,
      "data-design-text": originalText ?? undefined,
      "data-design-selected": editing && selected === id ? "true" : undefined,
    } as ElementProps, content);
  };

  const chosen = design.elements[selected] || {};
  const selectedNode = editing && selected ? document.querySelector<HTMLElement>(`[data-design-id="${selected}"]`) : null;
  const selectedText = selectedNode?.dataset.designText;

  return (
    <>
      {local && !editing && <button className="landing-edit-open" onClick={startEditing}>Modifier les pages du site</button>}
      {local && editing && (
        <aside className="landing-editor" aria-label="Éditeur du site">
          <strong>ÉDITION LOCALE {dirty ? "· BROUILLON" : ""}</strong>
          <p>Choisissez une page puis cliquez sur un élément. Les visiteurs ne voient pas cet éditeur.</p>
          <div className="landing-editor-row">
            <a href="#accueil" onClick={() => setSelected("")}>Accueil</a>
            <a href="#plateforme" onClick={() => setSelected("")}>Plateforme</a>
            <a href="#gestion-projet" onClick={() => setSelected("")}>Projets</a>
          </div>
          {selectedNode ? (
            <>
              <p>Élément sélectionné : {selectedNode.tagName.toLowerCase()}</p>
              {selectedText !== undefined && <label>Contenu<textarea value={chosen.text ?? selectedText} onChange={(event) => update({ text: event.target.value })} /></label>}
              <div className="landing-editor-row">
                <label>Couleur du texte<input type="color" value={chosen.color || "#f5eadb"} onChange={(event) => update({ color: event.target.value })} /></label>
                <label>Fond<input type="color" value={chosen.background || "#2b1b11"} onChange={(event) => update({ background: event.target.value })} /></label>
              </div>
              <div className="landing-editor-row">
                <label>Largeur px<input type="number" min="0" value={chosen.width ?? ""} onChange={(event) => update({ width: event.target.value ? Number(event.target.value) : undefined })} /></label>
                <label>Hauteur min. px<input type="number" min="0" value={chosen.height ?? ""} onChange={(event) => update({ height: event.target.value ? Number(event.target.value) : undefined })} /></label>
              </div>
              <p>Vous pouvez aussi étirer l’élément sélectionné par son coin inférieur droit.</p>
              <div className="landing-editor-row">
                <label>Horizontal px<input type="number" value={chosen.x ?? ""} onChange={(event) => update({ x: event.target.value ? Number(event.target.value) : undefined })} /></label>
                <label>Vertical px<input type="number" value={chosen.y ?? ""} onChange={(event) => update({ y: event.target.value ? Number(event.target.value) : undefined })} /></label>
              </div>
              <div className="landing-editor-row">
                <button onClick={() => { const parent = selectedNode.parentElement?.closest<HTMLElement>("[data-design-id]"); if (parent?.dataset.designId) setSelected(parent.dataset.designId); }}>Bloc parent</button>
                <button onClick={() => update({ hidden: !chosen.hidden })}>{chosen.hidden ? "Réafficher" : "Masquer"}</button>
                <button onClick={() => { revision.current += 1; setDesign((previous) => { const elements = { ...previous.elements }; delete elements[selected]; return { ...previous, elements }; }); setDirty(true); }}>Réinitialiser</button>
              </div>
            </>
          ) : <p>Cliquez sur un texte, une carte ou un bouton pour le modifier.</p>}
          <details>
            <summary>Ajouter un élément à cette page</summary>
            <label>Type<select value={newType} onChange={(event) => setNewType(event.target.value === "bouton" ? "bouton" : event.target.value === "formule" ? "formule" : "texte")}><option value="texte">Texte</option><option value="bouton">Bouton / lien</option>{page === "gestion-projet" && <option value="formule">Formule d’abonnement</option>}</select></label>
            <label>Texte<input value={newText} onChange={(event) => setNewText(event.target.value)} /></label>
            {newType === "bouton" && <label>Lien (https:// ou #...)<input value={newHref} onChange={(event) => setNewHref(event.target.value)} /></label>}
            <button onClick={() => {
              if (!newText.trim() || (newType === "bouton" && !safeHref(newHref)) || (newType === "formule" && page !== "gestion-projet")) { setMessage("Saisissez un texte et, pour un bouton, un lien valide."); return; }
              revision.current += 1;
              setDesign((previous) => ({ ...previous, additions: [...previous.additions, { id: crypto.randomUUID(), page, type: newType, text: newText, href: newHref }] }));
              setNewText("");
              setDirty(true);
              setMessage(newType === "formule" ? "Formule ajoutée aux abonnements." : "Élément ajouté en bas de la page.");
            }}>Ajouter</button>
          </details>
          <button className="landing-editor-save" onClick={save} disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer dans le projet"}</button>
          <p>Le design est enregistré automatiquement dans le projet ; il sera publié avec le code.</p>
          <button onClick={() => { setEditing(false); setSelected(""); }}>Fermer l’éditeur</button>
          {message && <p role="status">{message}</p>}
        </aside>
      )}
      <div className={editing ? "landing-editor-preview" : undefined} onClickCapture={(event) => {
        if (!editing) return;
        const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-design-id]") : null;
        if (!target?.dataset.designId) return;
        event.preventDefault();
        event.stopPropagation();
        setSelected(target.dataset.designId);
      }} onPointerUpCapture={(event) => {
        if (!editing || !selected) return;
        const target = event.currentTarget.querySelector<HTMLElement>(`[data-design-id="${selected}"]`);
        if (!target || !target.style.height || !target.style.width) return;
        const width = Math.round(target.getBoundingClientRect().width);
        const height = Math.round(target.getBoundingClientRect().height);
        target.style.height = "";
        update({ width, height });
      }}>
        {decorate(children(additions, plans), "site")}
      </div>
    </>
  );
}
