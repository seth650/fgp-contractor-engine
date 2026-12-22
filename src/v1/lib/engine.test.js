import test from "node:test";
import assert from "node:assert/strict";
import {
  computeQuestionnaire,
  goNoGo,
  overheadPerLaborHour,
  productionDays,
  quoteTotals,
  systemMaterials,
  withDefaults,
} from "./quoteEngine.js";
import { parsePriceListCsv, unitCost } from "./pricing.js";
import { routePoint, milesBetween } from "./routing.js";
import { classifyCustomer, monthlyReport, orderShare } from "./revshare.js";
import { earliestStarts, gapViolations, placeDays, weeklyLoad, busyMap } from "./schedule.js";
import { payrollRows } from "./payroll.js";
import { DISTRIBUTORS } from "../config/distributors.js";

const settings = withDefaults({ targetProfitPct: 20, minProfitPct: 10, defaultCommissionPct: 0, defaultContingencyPct: 0 });
const priceCtx = { priceList: {}, level: { discountPct: 10 } };
const crew = [
  { userId: "a", name: "A", rate: 25 },
  { userId: "b", name: "B", rate: 20 },
];

test("production days round up and respect minDays", () => {
  const p = productionDays({ systemKey: "FLK-ID-RES", sf: 400, crewSize: 2, settings });
  assert.equal(p.scheduledDays, 2);
  const big = productionDays({ systemKey: "FLK-OD-RES", sf: 1400, crewSize: 2, answers: { condition: "poor" }, settings });
  assert.equal(big.scheduledDays, Math.ceil((1400 / 650) * 1.3));
});

test("MVB primer is always listed", () => {
  const m = systemMaterials({ systemKey: "FLK-OD-RES", sf: 400, priceCtx });
  assert.ok(m.lines.some((l) => ["mv2112", "hyperprime_mvb", "hyperprime_mvb_pig"].includes(l.productKey)));
  assert.ok(m.cost > 0);
});

test("price backs into target profit after overhead", () => {
  const r = computeQuestionnaire({ systemKey: "FLK-ID-RES", sf: 500, crew, answers: {}, miles: 10, extras: 50, targetPct: 20, commissionPct: 5, contingencyPct: 3 }, settings, priceCtx);
  assert.ok(r.pricing.valid);
  const expected = Math.ceil((r.costs.direct + r.costs.overhead) / (1 - 0.28));
  assert.equal(r.pricing.price, expected);
  const t = quoteTotals({ path: "questionnaire", calc: r, lines: [], discount: { type: "pct", value: 0 } }, settings);
  assert.ok(Math.abs(t.profitPct - 20) < 0.5, `profit ${t.profitPct}`);
  assert.equal(goNoGo(t.profitPct, settings).signal, "green");
});

test("custom lines and discount flow into totals and the signal", () => {
  const r = computeQuestionnaire({ systemKey: "FLK-ID-RES", sf: 500, crew, answers: {}, targetPct: 20 }, settings, priceCtx);
  const q = { path: "questionnaire", calc: r, lines: [{ id: "x", description: "Sub: stair nosing", qty: 2, unit: "ea", unitPrice: 100, unitCost: 60 }], discount: { type: "pct", value: 15 } };
  const t = quoteTotals(q, settings);
  assert.equal(t.subtotal, r.pricing.price + 200);
  assert.ok(t.profitPct < 20);
  assert.notEqual(goNoGo(t.profitPct, settings).signal, "green");
});

test("overhead modes", () => {
  assert.equal(overheadPerLaborHour({ overhead: { mode: "known", knownMonthly: 6400, monthlyLaborHours: 640 } }).perHour, 10);
  assert.equal(overheadPerLaborHour({ overhead: { mode: "placeholder", placeholderPerHour: 30 } }).isPlaceholder, true);
});

test("distributor price list beats list-less-level", () => {
  assert.equal(unitCost({ sku: "x", msrp: 100 }, { priceList: { x: 70 }, level: { discountPct: 10 } }).cost, 70);
  assert.equal(unitCost({ sku: "y", msrp: 100 }, { priceList: {}, level: { discountPct: 10 } }).cost, 90);
  const parsed = parsePriceListCsv("fgp_sku,price\nhyperbond_clear:3 gal,150\nnope:1 gal,10\n");
  assert.equal(parsed.matched, 1);
  assert.equal(parsed.unmatched.length, 1);
});

test("zip routing: inside, outside, and midpoint", () => {
  const lex = routePoint({ lat: 38.0174, lng: -84.4854 }, DISTRIBUTORS);
  assert.equal(lex.status, "assigned");
  assert.equal(lex.siteId, "fgp-midwest");
  const msla = routePoint({ lat: 46.8563, lng: -114.0252 }, DISTRIBUTORS);
  assert.equal(msla.status, "review");
  assert.ok(milesBetween({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) > 68);
});

test("rev share: 3% new/returning, 1% current, 0% FGP Midwest existing", () => {
  assert.equal(classifyCustomer(null), "new");
  assert.equal(classifyCustomer("2025-01-01", "2026-12-01"), "returning");
  assert.equal(classifyCustomer("2026-10-01", "2026-12-01"), "current");
  const o = { kind: "fgp", status: "filled", filledAmount: 1000, customerClass: "new", filledAt: "2026-12-05", companyId: "c1", distributorId: "fgp-midwest" };
  assert.equal(orderShare(o, {}).amount, 30);
  assert.equal(orderShare({ ...o, customerClass: "current" }, {}).amount, 10);
  assert.equal(orderShare(o, { fgpMidwestExisting: true }).amount, 0);
  const rep = monthlyReport({ orders: [o, { ...o, status: "submitted" }], contractors: [{ id: "c1", name: "C1" }], distributors: DISTRIBUTORS, month: "2026-12" });
  assert.equal(rep.rows.length, 1);
  assert.equal(rep.totals.share, 30);
});

test("scheduling respects recoat gaps, weekends, and busy techs", () => {
  const dates = placeDays({ start: "2026-12-24", days: 3, gapDays: 1, techIds: ["a"], busy: {}, workdays: [1, 2, 3, 4, 5] });
  assert.deepEqual(dates, ["2026-12-24", "2026-12-28", "2026-12-30"]);
  assert.deepEqual(gapViolations([{ date: "2026-12-28" }, { date: "2026-12-29" }], 1), ["2026-12-29"]);
  const jobs = [{ id: "j1", days: [{ date: "2026-12-28", techIds: ["a"] }] }];
  const opts = earliestStarts({ from: "2026-12-28", days: 1, crewSize: 1, techIds: ["a", "b"], busy: busyMap(jobs) });
  assert.equal(opts[0].start, "2026-12-28");
  assert.deepEqual(opts[0].techIds, ["b"]);
  const load = weeklyLoad({ jobs: [{ id: "j", sf: 1000, days: [{ date: "2026-12-28" }, { date: "2026-12-29" }] }], weekStartIso: "2026-12-28", targetSf: 2000 });
  assert.equal(load.pct, 50);
});

test("payroll splits weekly overtime past 40h", () => {
  const entries = [0, 1, 2, 3, 4].map((i) => ({ userId: "t", jobId: "j", approved: true, start: `2026-12-${String(14 + i).padStart(2, "0")}T07:00:00`, end: `2026-12-${String(14 + i).padStart(2, "0")}T17:00:00` }));
  const rows = payrollRows({ entries, users: [{ id: "t", name: "Tech" }], jobs: [{ id: "j", title: "Job" }] });
  const reg = rows.reduce((s, r) => s + r.regular, 0);
  const ot = rows.reduce((s, r) => s + r.overtime, 0);
  assert.equal(reg, 40);
  assert.equal(ot, 10);
});
