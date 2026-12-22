import assert from "node:assert/strict";
import test from "node:test";
import { allocateSimulatedInstallments, splitSimulatedPayment } from "../worker/simulated-payments.ts";

test("les commissions simulées sont calculées en centimes et conservent le total", () => {
  assert.deepEqual(splitSimulatedPayment(100_01, 500, 1250), {
    totalCents: 100_01, eurekaCents: 500, tradeCents: 1250, freelancerCents: 8251,
  });
  assert.throws(() => splitSimulatedPayment(1000, 5001, 5000), RangeError);
  assert.deepEqual(splitSimulatedPayment(1, 5000, 5000), {
    totalCents: 1, eurekaCents: 1, tradeCents: 0, freelancerCents: 0,
  });
  assert.throws(() => splitSimulatedPayment(1.5, 0, 0), RangeError);
});

test("les échéances simulées totalisent exactement le solde freelance", () => {
  assert.deepEqual(allocateSimulatedInstallments(101, [3333, 3333, 3334]), [33, 33, 35]);
  assert.deepEqual(allocateSimulatedInstallments(5000, [10000]), [5000]);
  assert.throws(() => allocateSimulatedInstallments(5000, [2500, 2500]), RangeError);
  assert.throws(() => allocateSimulatedInstallments(5000, []), RangeError);
});
