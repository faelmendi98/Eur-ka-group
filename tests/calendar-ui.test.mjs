import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

test("calendrier : formulaire récurrent, erreur visible et reprise sans doublon", async () => {
  const filename = fileURLToPath(new URL("../app/calendar.tsx", import.meta.url));
  const require = createRequire(filename);
  const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const slots = [];
  let cursor = 0;
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], value => { slots[index] = typeof value === "function" ? value(slots[index]) : value; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useEffect() {},
  };
  const loaded = new Module(filename);
  loaded.filename = filename;
  loaded.require = name => {
    if (name === "react") return { ...require("react"), ...hooks };
    if (name === "./calendar-events") return require(fileURLToPath(new URL("../app/calendar-events.ts", import.meta.url)));
    if (name === "../shared/personal-calendar") return require(fileURLToPath(new URL("../shared/personal-calendar.ts", import.meta.url)));
    return require(name);
  };
  loaded._compile(compiled, filename);
  const render = () => {
    cursor = 0;
    return loaded.exports.default({ events: [], invalidDates: 0, loading: false, error: false, onRefresh() {}, onOpenProject() {} });
  };
  const find = (node, predicate) => {
    if (Array.isArray(node)) {
      for (const child of node) { const result = find(child, predicate); if (result) return result; }
      return null;
    }
    if (!node || typeof node !== "object") return null;
    return predicate(node) ? node : find(node.props?.children, predicate);
  };
  const label = (tree, text) => find(tree, node => node.type === "label" && node.props.children[0] === text)?.props.children[1];
  const oldFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    sent.push(body);
    if (sent.length === 1) return Response.json({ error: "Écriture impossible" }, { status: 503 });
    const { requestId, ...draft } = body;
    return Response.json({ event: { ...draft, id: `calendar_${requestId}` } }, { status: 201 });
  };
  try {
    find(render(), node => node.props?.className === "calendar-trigger").props.onClick();
    find(render(), node => node.props?.className === "calendar-create-button").props.onClick();
    let tree = render();
    label(tree, "Titre").props.onChange({ target: { value: "Rendez-vous" } });
    label(tree, "Date").props.onChange({ target: { value: "2028-01-31" } });
    label(tree, "Heure (facultative)").props.onChange({ target: { value: "09:30" } });
    label(tree, "Répétition").props.onChange({ target: { value: "1m" } });
    tree = render();
    label(tree, "Répéter jusqu’au (facultatif)").props.onChange({ target: { value: "2028-05-31" } });
    await find(render(), node => node.type === "form").props.onSubmit({ preventDefault() {} });
    tree = render();
    assert.ok(find(tree, node => node.props?.role === "alert" && node.props.children === "Écriture impossible"));
    await find(tree, node => node.type === "form").props.onSubmit({ preventDefault() {} });
    assert.equal(sent[0].requestId, sent[1].requestId);
    assert.equal(sent[1].repeat, "1m");
    assert.equal(sent[1].untilDate, "2028-05-31");
    tree = render();
    assert.ok(find(tree, node => node.props?.className === "calendar-event personal"));
    assert.equal(find(tree, node => node.type === "form"), null);
  } finally {
    globalThis.fetch = oldFetch;
  }
});
