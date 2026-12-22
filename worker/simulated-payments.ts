const BASIS_POINTS = 10_000;
const MAX_AMOUNT_CENTS = 1_000_000_000;

export type SimulatedPaymentSplit = {
  totalCents: number;
  eurekaCents: number;
  tradeCents: number;
  freelancerCents: number;
};

function assertIntegerRange(value: number, min: number, max: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} invalide.`);
  }
}

export function splitSimulatedPayment(
  totalCents: number,
  eurekaBasisPoints: number,
  tradeBasisPoints: number,
): SimulatedPaymentSplit {
  assertIntegerRange(totalCents, 0, MAX_AMOUNT_CENTS, "Montant");
  assertIntegerRange(eurekaBasisPoints, 0, BASIS_POINTS, "Taux Eurêka");
  assertIntegerRange(tradeBasisPoints, 0, BASIS_POINTS, "Taux métier");
  if (eurekaBasisPoints + tradeBasisPoints > BASIS_POINTS) {
    throw new RangeError("Le total des commissions dépasse 100 %.");
  }
  const eurekaCents = Math.round(totalCents * eurekaBasisPoints / BASIS_POINTS);
  const totalCommissionCents = Math.round(totalCents * (eurekaBasisPoints + tradeBasisPoints) / BASIS_POINTS);
  const tradeCents = totalCommissionCents - eurekaCents;
  return {
    totalCents,
    eurekaCents,
    tradeCents,
    freelancerCents: totalCents - eurekaCents - tradeCents,
  };
}

export function allocateSimulatedInstallments(totalCents: number, percentages: number[]): number[] {
  assertIntegerRange(totalCents, 0, MAX_AMOUNT_CENTS, "Montant freelance");
  if (percentages.length === 0) throw new RangeError("Au moins une échéance est obligatoire.");
  for (const percentage of percentages) {
    assertIntegerRange(percentage, 1, BASIS_POINTS, "Pourcentage d’échéance");
  }
  if (percentages.reduce((sum, value) => sum + value, 0) !== BASIS_POINTS) {
    throw new RangeError("Le total des échéances doit être égal à 100 %.");
  }
  let remainder = totalCents;
  return percentages.map((percentage, index) => {
    const amount = index === percentages.length - 1
      ? remainder
      : Math.floor(totalCents * percentage / BASIS_POINTS);
    remainder -= amount;
    return amount;
  });
}
