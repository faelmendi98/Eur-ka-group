export type GuiStyle = {
  fontFamily?: "Arial" | "Georgia" | "Verdana" | "Tahoma" | "Trebuchet MS";
  fontSize?: number;
  color?: string;
  backgroundColor?: string;
  width?: number;
  minHeight?: number;
  borderRadius?: number;
  x?: number;
  y?: number;
};
export type GuiRule = { selector: string; style: GuiStyle };
export type GuiDesign = { rules: GuiRule[] };

const selectorPattern = /^main\.(?:login-screen|app-shell)(?: > [a-z][a-z0-9-]*(?:\.[a-zA-Z_][a-zA-Z0-9_-]*)*)*$/;
const fonts = ["Arial", "Georgia", "Verdana", "Tahoma", "Trebuchet MS"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseGuiDesign(value: unknown): GuiDesign {
  if (!isRecord(value) || !Array.isArray(value.rules) || value.rules.length > 500) throw new Error("Design invalide.");
  const rules: GuiRule[] = value.rules.map((rule: unknown) => {
    if (!isRecord(rule) || typeof rule.selector !== "string" || rule.selector.length > 1500 || !selectorPattern.test(rule.selector) || !isRecord(rule.style)) {
      throw new Error("Sélecteur ou style invalide.");
    }
    const style: GuiStyle = {};
    for (const [key, val] of Object.entries(rule.style)) {
      if (key === "fontFamily" && typeof val === "string" && fonts.includes(val)) style.fontFamily = val as GuiStyle["fontFamily"];
      else if ((key === "color" || key === "backgroundColor") && typeof val === "string" && /^#[0-9a-f]{6}$/i.test(val)) style[key] = val;
      else if ((key === "fontSize" || key === "width" || key === "minHeight" || key === "borderRadius") && typeof val === "number" && Number.isFinite(val) && val >= 0 && val <= 3000) style[key] = val;
      else if ((key === "x" || key === "y") && typeof val === "number" && Number.isFinite(val) && Math.abs(val) <= 3000) style[key] = val;
      else throw new Error("Propriété de design invalide.");
    }
    return { selector: rule.selector, style };
  });
  if (new Set(rules.map((rule) => rule.selector)).size !== rules.length) throw new Error("Sélecteur en double.");
  return { rules };
}

export function guiCss(design: GuiDesign): string {
  return design.rules.map(({ selector, style }) => {
    const declarations = [
      style.fontFamily && `font-family:"${style.fontFamily}"`,
      style.fontSize != null && `font-size:${style.fontSize}px`,
      style.color && `color:${style.color}`,
      style.backgroundColor && `background-color:${style.backgroundColor}`,
      style.width != null && `width:${style.width}px;max-width:100%`,
      style.minHeight != null && `min-height:${style.minHeight}px`,
      style.borderRadius != null && `border-radius:${style.borderRadius}px`,
      (style.x != null || style.y != null) && "position:relative",
      style.x != null && `left:${style.x}px`,
      style.y != null && `top:${style.y}px`,
    ].filter((declaration): declaration is string => typeof declaration === "string").map((declaration) => declaration.split(";").map((part) => `${part} !important`).join(";")).join(";");
    return `${selector}{${declarations}}`;
  }).join("\n");
}
