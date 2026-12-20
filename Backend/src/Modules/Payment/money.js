/**
 * money.js — Exact integer paise arithmetic helpers (₹1.00 = 100 paise).
 * All internal payment, order, and refund calculations operate strictly on
 * safe non-negative integers to prevent IEEE-754 floating-point drift.
 */

function assertIntegerPaise(value, label = "amountPaise") {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer number of paise.`);
  }
  return value;
}

function rupeesToPaise(rupees) {
  const n = Number(rupees);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`Invalid rupee amount: ${rupees}`);
  }
  return Math.round((n + Number.EPSILON) * 100);
}

function paiseToRupees(paise) {
  const p = assertIntegerPaise(Number(paise), "paise");
  return Number((p / 100).toFixed(2));
}

function multiplyPaise(unitPaise, qty) {
  const u = assertIntegerPaise(Number(unitPaise), "unitPaise");
  const q = Number(qty);
  if (!Number.isSafeInteger(q) || q < 0) {
    throw new Error(`Invalid quantity: ${qty}`);
  }
  return assertIntegerPaise(u * q, "lineAmountPaise");
}

function sumPaise(values) {
  let total = 0;
  for (const v of values) {
    total += assertIntegerPaise(Number(v), "paise");
    assertIntegerPaise(total, "totalPaise");
  }
  return total;
}

/**
 * Resolve integer paise from a DB row that has `*_paise`, falling back to
 * converting the legacy DECIMAL rupee column only when reading pre-migration rows.
 */
function rowPaise(paiseVal, decimalVal) {
  if (paiseVal !== null && paiseVal !== undefined && Number.isFinite(Number(paiseVal))) {
    return Math.trunc(Number(paiseVal));
  }
  return rupeesToPaise(decimalVal || 0);
}

function formatPaiseINR(paise) {
  return `₹${paiseToRupees(paise).toFixed(2)}`;
}

module.exports = {
  assertIntegerPaise,
  rupeesToPaise,
  paiseToRupees,
  multiplyPaise,
  sumPaise,
  rowPaise,
  formatPaiseINR,
};
