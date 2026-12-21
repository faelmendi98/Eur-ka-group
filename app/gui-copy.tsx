"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import defaults from "./gui-copy-defaults.json";
import saved from "./gui-copy.json";
import { parseGuiCopy } from "./gui-copy-schema";

export type CopyValues = Record<string, string>;
const defaultValues: CopyValues = defaults;
const savedValues: CopyValues = parseGuiCopy(saved);

type CopyContextValue = {
  values: CopyValues;
  update: (key: string, value: string) => void;
  replace: (values: CopyValues) => void;
};

const CopyContext = createContext<CopyContextValue | null>(null);

export function GuiCopyProvider({ children }: { children: ReactNode }) {
  const [values, setValues] = useState<CopyValues>(savedValues);
  const context = useMemo(() => ({
    values,
    update: (key: string, value: string) => setValues((current) => ({ ...current, [key]: value })),
    replace: (next: CopyValues) => setValues(parseGuiCopy(next)),
  }), [values]);
  return <CopyContext.Provider value={context}>{children}</CopyContext.Provider>;
}

export function useGuiCopy() {
  const context = useContext(CopyContext);
  if (!context) throw new Error("L’éditeur de texte n’est pas disponible.");
  return context;
}

export function GuiCopy({ id }: { id: string }) {
  const { values } = useGuiCopy();
  if (!(id in defaultValues)) throw new Error(`Texte d’interface inconnu : ${id}`);
  return values[id] ?? defaultValues[id];
}

export function copyCandidates(group: string, currentText: string, values: CopyValues): string[] {
  return Object.keys(defaultValues).filter((key) => key.startsWith(`${group}.`) && (values[key] ?? defaultValues[key]) === currentText);
}

export function defaultCopy(id: string): string {
  return defaultValues[id] ?? "";
}
