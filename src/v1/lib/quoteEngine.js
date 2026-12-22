/**
 * Quote engine (shared by the questionnaire and manual paths). Pure functions — safe to run server-side.
 *
 * Price backs into the target profit after overhead, never a fixed markup:
 *   P = (D + overhead) / (1 − target − commission − contingency)
 * D (direct cost) = materials + ancillaries + wages + payroll burden + travel + extras.
 */
import { SYSTEMS, buildJobResults, buildOrderList } from "../../systems.js";
import { DEFAULT_MULTIPLIERS, DEFAULT_PRODUCTION_RATES } from "../config/productionRates.js";
import { repriceLines, round2 } from "./pricing.js";

export const SYSTEM_KEYS = [
  "FLK-OD-RES",
  "FLK-ID-RES",
  "FLK-ID-COM",
  "METALLIC-ID",
  "QUARTZ-ID-COM",
  "SC-ID-EZ-CLEAN",
  "SC-ID-TEX",
  "GRIND-SEAL",
];

export const MVB_KEYS = new Set(["mv2112", "hyperprime_mvb", "hyperprime_mvb_pig"]);
export const MVB_PRIMER_SF_PER_GAL = 200;

/** Neutral defaults — every company replaces these in Shop settings. Never seed one contractor's real numbers. */
export const DEFAULT_SHOP_SETTINGS = {
  hoursPerDay: 8,
  payrollBurdenPct: 18,
  overhead: {
    mode: "placeholder", // known | buckets | placeholder
    knownMonthly: 0,
    buckets: { rent: 0, insurance: 0, vehicles: 0, software: 0, adminPayroll: 0, marketing: 0, other: 0 },
    monthlyLaborHours: 640,
    placeholderPerHour: 30,
  },
  travelRatePerMile: 0.7,
  ancillaryPct: 8,
  targetProfitPct: 20,
  minProfitPct: 10,
  defaultCommissionPct: 0,
  defaultContingencyPct: 3,
  taxRatePct: 0,
  weeklyTargets: { sf: 3000, revenue: 20000, profit: 4000 },
  presencePromptMinutes: 30,
  workdays: [1, 2, 3, 4, 5],
  productionRates: DEFAULT_PRODUCTION_RATES,
  multipliers: DEFAULT_MULTIPLIERS,
};

export function withDefaults(settings) {
  const s = settings || {};
  return {
    ...DEFAULT_SHOP_SETTINGS,
    ...s,
    overhead: { ...DEFAULT_SHOP_SETTINGS.overhead, ...(s.overhead || {}), buckets: { ...DEFAULT_SHOP_SETTINGS.overhead.buckets, ...(s.overhead?.buckets || {}) } },
    weeklyTargets: { ...DEFAULT_SHOP_SETTINGS.weeklyTargets, ...(s.weeklyTargets || {}) },
    productionRates: { ...DEFAULT_PRODUCTION_RATES, ...(s.productionRates || {}) },
    multipliers: { ...DEFAULT_MULTIPLIERS, ...(s.multipliers || {}) },
  };
}

export function overheadPerLaborHour(settings) {
  const s = withDefaults(settings);
  const o = s.overhead;
  const hours = Math.max(1, Number(o.monthlyLaborHours) || 1);
  if (o.mode === "known") {
    return { perHour: round2((Number(o.knownMonthly) || 0) / hours), label: "Known monthly overhead", isPlaceholder: false };
  }
  if (o.mode === "buckets") {
    const monthly = Object.values(o.buckets).reduce((sum, v) => sum + (Number(v) || 0), 0);
    return { perHour: round2(monthly / hours), label: "Estimated from monthly buckets", isPlaceholder: false };
  }
  return { perHour: round2(Number(o.placeholderPerHour) || 0), label: "Placeholder — set real overhead in Shop settings", isPlaceholder: true };
}

/** Rounded-up scheduled days from the rate table and condition multipliers. */
export function productionDays({ systemKey, sf, crewSize, answers = {}, settings }) {
  const s = withDefaults(settings);
  const rate = s.productionRates[systemKey] || { sfPerDay: 500, crewBaseline: 2, recoatGapDays: 0, minDays: 1 };
  const effects = [];
  let mult = 1;
  ["existingFloor", "condition", "access", "layout", "equipment"].forEach((group) => {
    const pick = s.multipliers[group]?.[answers[group]];
    if (!pick) return;
    mult *= pick.mult;
    effects.push({ group, key: answers[group], label: pick.label, effect: pick.effect, mult: pick.mult });
  });
  const crew = Math.max(1, Number(crewSize) || rate.crewBaseline);
  const area = Math.max(0, Number(sf) || 0);
  const laborDays = area > 0 ? (area / rate.sfPerDay) * mult * (rate.crewBaseline / crew) : 0;
  const scheduledDays = area > 0 ? Math.max(rate.minDays || 1, Math.ceil(laborDays - 1e-9)) : 0;
  return { laborDays: Math.round(laborDays * 100) / 100, scheduledDays, multiplier: Math.round(mult * 1000) / 1000, effects, rate };
}

/** FGP system materials at the contractor's cost, with MVB always listed as the primer (FGP CYA policy). */
export function systemMaterials({ systemKey, sf, answers = {}, priceCtx, includeMvbPrimer = true }) {
  const area = Number(sf) || 0;
  if (!SYSTEMS[systemKey] || area <= 0) return { lines: [], cost: 0, msrp: 0, mvbAdded: false };
  const res = buildJobResults({ systemKey, sqFt: area, answers: { moisture: "none", cracks: "no", ...answers }, speed: answers.speed || "slow", tierKey: "msrp" });
  let lines = res?.orderLines || [];
  let mvbAdded = false;
  if (includeMvbPrimer && !lines.some((l) => MVB_KEYS.has(l.productKey))) {
    const primer = buildOrderList(
      [{ key: "hyperprime_mvb", gals: area / MVB_PRIMER_SF_PER_GAL, label: "Primer — HyperPrime MVB", notes: `${MVB_PRIMER_SF_PER_GAL} ft²/gal · MVB primer per FGP policy · 2:1` }],
      "msrp",
      answers
    );
    lines = [...primer, ...lines];
    mvbAdded = true;
  }
  lines = repriceLines(lines, priceCtx);
  return {
    lines,
    cost: round2(lines.reduce((sum, l) => sum + l.lineCost, 0)),
    msrp: round2(lines.reduce((sum, l) => sum + (l.lineMsrp || 0), 0)),
    mvbAdded,
  };
}

/**
 * Questionnaire calculation.
 * input: { systemKey, sf, crew:[{userId,name,rate}], answers, miles, extras, commissionPct, contingencyPct, targetPct, includeMvbPrimer }
 */
export function computeQuestionnaire(input, settings, priceCtx) {
  const s = withDefaults(settings);
  const crew = (input.crew || []).filter(Boolean);
  const crewSize = Math.max(1, crew.length || 2);
  const production = productionDays({ systemKey: input.systemKey, sf: input.sf, crewSize, answers: input.answers, settings: s });
  const days = production.scheduledDays;
  const materials = systemMaterials({
    systemKey: input.systemKey,
    sf: input.sf,
    answers: input.answers,
    priceCtx,
    includeMvbPrimer: input.includeMvbPrimer !== false,
  });

  const laborHours = crewSize * s.hoursPerDay * days;
  const wages = round2(crew.reduce((sum, m) => sum + (Number(m.rate) || 0), 0) * s.hoursPerDay * days);
  const burden = round2(wages * (s.payrollBurdenPct / 100));
  const ancillaries = round2(materials.cost * (s.ancillaryPct / 100));
  const travel = round2((Number(input.miles) || 0) * 2 * days * s.travelRatePerMile);
  const extras = round2(Number(input.extras) || 0);
  const direct = round2(materials.cost + ancillaries + wages + burden + travel + extras);
  const oh = overheadPerLaborHour(s);
  const overhead = round2(oh.perHour * laborHours);

  const targetPct = num(input.targetPct, s.targetProfitPct);
  const commissionPct = num(input.commissionPct, s.defaultCommissionPct);
  const contingencyPct = num(input.contingencyPct, s.defaultContingencyPct);
  const divisor = 1 - (targetPct + commissionPct + contingencyPct) / 100;
  const valid = divisor > 0.05 && direct > 0;
  const price = valid ? Math.ceil((direct + overhead) / divisor) : 0;

  return {
    production,
    materials,
    costs: { materials: materials.cost, ancillaries, wages, burden, travel, extras, direct, overhead, overheadPerHour: oh.perHour, overheadLabel: oh.label, overheadIsPlaceholder: oh.isPlaceholder, laborHours, crewSize },
    pricing: { targetPct, commissionPct, contingencyPct, divisor: Math.round(divisor * 1000) / 1000, price, valid },
  };
}

function num(v, fallback) {
  const n = Number(v);
  return v === "" || v == null || !Number.isFinite(n) ? Number(fallback) || 0 : n;
}

export function newLine(partial = {}) {
  return {
    id: `ln-${Math.random().toString(36).slice(2, 9)}`,
    kind: "custom",
    description: "",
    qty: 1,
    unit: "ea",
    unitPrice: 0,
    unitCost: null,
    ...partial,
  };
}

/**
 * Totals for any quote record. Same math for both paths so go/no-go and margin agree everywhere.
 * quote.path: "questionnaire" | "manual"
 */
export function quoteTotals(quote, settings) {
  const s = withDefaults(settings);
  const calc = quote.calc;
  const isQ = quote.path === "questionnaire" && calc?.pricing?.valid;
  const basePrice = isQ ? Number(quote.basePriceOverride ?? calc.pricing.price) || 0 : 0;
  const baseCost = isQ ? calc.costs.direct + calc.costs.overhead : 0;

  const lines = (quote.lines || []).map((l) => {
    const qty = Number(l.qty) || 0;
    const price = round2(qty * (Number(l.unitPrice) || 0));
    const hasCost = l.unitCost !== null && l.unitCost !== "" && l.unitCost !== undefined;
    const cost = hasCost ? round2(qty * (Number(l.unitCost) || 0)) : 0;
    return { ...l, price, cost, hasCost };
  });

  const subtotal = round2(basePrice + lines.reduce((sum, l) => sum + l.price, 0));
  const d = quote.discount || { type: "pct", value: 0 };
  const discount = round2(d.type === "amt" ? Math.min(subtotal, Number(d.value) || 0) : subtotal * ((Number(d.value) || 0) / 100));
  const revenue = round2(subtotal - discount);
  const taxRate = num(quote.taxRatePct, s.taxRatePct);
  const tax = round2(revenue * (taxRate / 100));
  const total = round2(revenue + tax);

  const manualOverhead = quote.path === "manual" && quote.manual?.includeOverhead ? Number(quote.manual?.overheadEstimate) || 0 : 0;
  const knownCost = round2(baseCost + lines.reduce((sum, l) => sum + l.cost, 0) + manualOverhead);
  const commissionPct = isQ ? calc.pricing.commissionPct : num(quote.commissionPct, s.defaultCommissionPct);
  const contingencyPct = isQ ? calc.pricing.contingencyPct : num(quote.contingencyPct, s.defaultContingencyPct);
  const commission = round2(revenue * (commissionPct / 100));
  const contingency = round2(revenue * (contingencyPct / 100));
  const directCost = round2(knownCost - (isQ ? calc.costs.overhead : 0) - manualOverhead);
  const overhead = round2((isQ ? calc.costs.overhead : 0) + manualOverhead);
  const profitAfterOverhead = round2(revenue - knownCost - commission - contingency);
  const profitPct = revenue > 0 ? round2((profitAfterOverhead / revenue) * 100) : 0;
  const grossMarginPct = revenue > 0 ? round2(((revenue - directCost) / revenue) * 100) : 0;
  const hasCosts = knownCost > 0;

  return {
    basePrice,
    lines,
    subtotal,
    discount,
    revenue,
    taxRate,
    tax,
    total,
    directCost,
    overhead,
    knownCost,
    commissionPct,
    commission,
    contingency,
    profitAfterOverhead,
    profitPct,
    grossMarginPct,
    hasCosts,
  };
}

/** Salesperson go/no-go: green ≥ target, yellow between floor and target, red below floor. */
export function goNoGo(profitPct, settings) {
  const s = withDefaults(settings);
  const target = Number(s.targetProfitPct) || 0;
  const floor = Number(s.minProfitPct) || 0;
  const signal = profitPct >= target ? "green" : profitPct >= floor ? "yellow" : "red";
  const lo = floor - 10;
  const hi = target + 10;
  const position = Math.max(0, Math.min(1, (profitPct - lo) / (hi - lo)));
  return { signal, position, floorPos: (floor - lo) / (hi - lo), targetPos: (target - lo) / (hi - lo) };
}

/**
 * Customer-facing lines only — never cost, overhead, or margin. Hidden lines (e.g. materials on a manual
 * quote) are folded into the first visible line so the lines still add up to the subtotal.
 */
export function customerLines(quote, totals) {
  const out = [];
  const sys = SYSTEMS[quote.systemKey];
  if (quote.path === "questionnaire" && totals.basePrice > 0) {
    out.push({ description: `${sys?.label || quote.systemKey} — ${Number(quote.sf).toLocaleString()} ft² installed`, qty: 1, unit: "job", amount: totals.basePrice });
  }
  let hidden = 0;
  totals.lines.forEach((l) => {
    if (l.customerHidden) {
      hidden += l.price;
      return;
    }
    out.push({ description: l.description || "Item", qty: Number(l.qty) || 0, unit: l.unit || "", amount: l.price });
  });
  if (hidden > 0) {
    if (out.length) out[0] = { ...out[0], amount: round2(out[0].amount + hidden) };
    else out.push({ description: `${sys?.label || "Floor system"} — materials and installation`, qty: 1, unit: "job", amount: round2(hidden) });
  }
  return out;
}

/** Manual path: per-day install price that lands the quote on target given the loaded lines. */
export function laborPriceToHitTarget({ linesPrice, linesCost, overhead, days, settings, commissionPct, contingencyPct }) {
  const s = withDefaults(settings);
  const divisor = 1 - (Number(s.targetProfitPct) + (Number(commissionPct) || 0) + (Number(contingencyPct) || 0)) / 100;
  if (divisor <= 0.05 || !days) return 0;
  const needed = (linesCost + overhead) / divisor;
  return Math.max(0, Math.ceil((needed - linesPrice) / days / 10) * 10);
}

/** Overhead estimate for a manual quote, from the same production table and the company's default crew size. */
export function manualOverheadEstimate({ systemKey, sf, crewSize = 2, settings }) {
  const s = withDefaults(settings);
  const p = productionDays({ systemKey, sf, crewSize, answers: {}, settings: s });
  const oh = overheadPerLaborHour(s);
  return { days: p.scheduledDays, amount: round2(oh.perHour * crewSize * s.hoursPerDay * p.scheduledDays), isPlaceholder: oh.isPlaceholder };
}
