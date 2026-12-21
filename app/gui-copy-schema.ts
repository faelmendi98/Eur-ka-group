import defaults from "./gui-copy-defaults.json" with { type: "json" };

const keys = new Set(Object.keys(defaults));

export function parseGuiCopy(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Textes invalides.");
  const result: Record<string, string> = {};
  for (const [key, text] of Object.entries(value)) {
    if (!keys.has(key) || typeof text !== "string" || text.length > 5000) throw new Error("Texte invalide.");
    result[key] = text;
  }
  return result;
}
