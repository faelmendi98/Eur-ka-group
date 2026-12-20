import assert from "node:assert/strict";
import test from "node:test";
import { boardDropPosition } from "../app/board-drag.ts";

test("un bloc conserve son point de prise et se dépose sans aimantation", () => {
  const canvas = { x: 120, y: -300 };
  const grab = { x: 37, y: 21 };
  assert.deepEqual(boardDropPosition({ x: 548, y: 102 }, canvas, grab), { x: 391, y: 381 });
  assert.deepEqual(boardDropPosition({ x: 549, y: 103 }, canvas, grab), { x: 392, y: 382 });
  assert.deepEqual(boardDropPosition({ x: 120, y: -300 }, canvas, grab), { x: 0, y: 0 });
});
