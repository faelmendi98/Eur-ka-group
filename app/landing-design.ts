export type PublicPage = "accueil" | "plateforme" | "gestion-projet";
export type ElementDesign = { text?: string; color?: string; background?: string; width?: number; height?: number; x?: number; y?: number; hidden?: boolean };
export type Addition = { id: string; page: PublicPage; type: "texte" | "bouton" | "formule"; text: string; href: string };
export type Design = { elements: Record<string, ElementDesign>; additions: Addition[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isElementDesign(value: unknown): value is ElementDesign {
  return isRecord(value)
    && ["text", "color", "background"].every((key) => value[key] === undefined || typeof value[key] === "string")
    && ["width", "height", "x", "y"].every((key) => value[key] === undefined || (typeof value[key] === "number" && Number.isFinite(value[key])))
    && (value.hidden === undefined || typeof value.hidden === "boolean");
}

export function safeHref(href: string): boolean {
  return /^#[a-z0-9-]+$/i.test(href) || /^https?:\/\//i.test(href);
}

function isAddition(value: unknown): value is Addition {
  return isRecord(value)
    && typeof value.id === "string"
    && (value.page === "accueil" || value.page === "plateforme" || value.page === "gestion-projet")
    && (value.type === "texte" || value.type === "bouton" || value.type === "formule")
    && typeof value.text === "string"
    && typeof value.href === "string"
    && (value.type !== "bouton" || safeHref(value.href));
}

function isElementDesignMap(value: unknown): value is Record<string, ElementDesign> {
  return isRecord(value) && Object.values(value).every(isElementDesign);
}

export function parseDesign(value: unknown): Design {
  if (!isRecord(value) || !isElementDesignMap(value.elements) || !Array.isArray(value.additions) || !value.additions.every(isAddition)) {
    throw new Error("Le fichier de design est invalide.");
  }
  return { elements: value.elements, additions: value.additions };
}
