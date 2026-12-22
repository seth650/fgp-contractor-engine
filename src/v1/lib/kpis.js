/**
 * Job actuals roll-up and KPI records. Pure — safe to run server-side.
 *
 * Actuals (entered by the owner per phase, price stored on each line):
 *   prep / closeout: { hours, lines:[{description, qty, unit, unitPrice}] }
 *   basecoat: { ratio, partA, partB, unitPrice (per mixed gal), hours, lines }
 *   flake: { lbsBroadcast, lbsLeftover, unitPrice (per lb), hours, lines }
 *   topcoat: { gallons, unitPrice (per gal), hours, lines }
 */
import { entryHours } from "./payroll.js";
import { round2 } from "./pricing.js";
import { addDays, weekDates } from "./schedule.js";

export const PHASES = [
  { id: "prep", label: "Prep" },
  { id: "basecoat", label: "Basecoat" },
  { id: "flake", label: "Flake" },
  { id: "topcoat", label: "Topcoat" },
  { id: "closeout", label: "Close-out" },
];

const n = (v) => Number(v) || 0;
const linesCost = (lines) => (lines || []).reduce((s, l) => s + n(l.qty) * n(l.unitPrice), 0);

/** Part A/B gallons from a "A:B" ratio and a total, or the reverse. */
export function splitByRatio(ratio, totalGal) {
  const [a, b] = String(ratio || "2:1").split(":").map(Number);
  if (!a || !b) return { partA: totalGal, partB: 0 };
  return { partA: round2((totalGal * a) / (a + b)), partB: round2((totalGal * b) / (a + b)) };
}

export function actualsRollup(job, { timeEntries = [], users = [], settings } = {}) {
  const p = job?.actuals?.phases;
  if (!p) return null;
  const sf = n(job.sf);
  const baseGal = n(p.basecoat?.partA) + n(p.basecoat?.partB);
  const flakeLbs = n(p.flake?.lbsBroadcast);
  const topGal = n(p.topcoat?.gallons);
  const coatings = round2(baseGal * n(p.basecoat?.unitPrice) + flakeLbs * n(p.flake?.unitPrice) + topGal * n(p.topcoat?.unitPrice));
  const ancillaries = round2(PHASES.reduce((s, ph) => s + linesCost(p[ph.id]?.lines), 0));
  const materials = round2(coatings + ancillaries);

  const entries = timeEntries.filter((e) => e.jobId === job.id && e.end);
  const clockHours = round2(entries.reduce((s, e) => s + entryHours(e), 0));
  const phaseHours = round2(PHASES.reduce((s, ph) => s + n(p[ph.id]?.hours), 0));
  const hours = clockHours || phaseHours;
  const burden = 1 + n(settings?.payrollBurdenPct) / 100;
  const rateOf = (uid) => n(users.find((u) => u.id === uid)?.payRate);
  const avgRate = (() => {
    const rates = users.filter((u) => u.companyId === job.companyId && u.role === "tech").map((u) => n(u.payRate)).filter(Boolean);
    return rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
  })();
  const labor = clockHours
    ? round2(entries.reduce((s, e) => s + entryHours(e) * rateOf(e.userId), 0) * burden)
    : round2(phaseHours * avgRate * burden);
  const hasLabor = hours > 0;

  const revenue = n(job.revenue);
  const profitNoLabor = round2(revenue - materials);
  const profit = round2(revenue - materials - labor);
  return {
    materials, coatings, ancillaries,
    ancillaryPct: coatings ? round2((ancillaries / coatings) * 100) : 0,
    coverage: {
      basecoat: baseGal ? round2(sf / baseGal) : null,
      flake: flakeLbs ? round2(sf / flakeLbs) : null,
      topcoat: topGal ? round2(sf / topGal) : null,
      flakeLeftoverLbs: n(p.flake?.lbsLeftover),
    },
    hours, clockHours, phaseHours, labor, hasLabor,
    revenue, profit, profitNoLabor,
    marginPct: revenue ? round2(((hasLabor ? profit : profitNoLabor) / revenue) * 100) : 0,
    quotedMaterials: n(job.quotedMaterialsCost),
    materialsVariance: round2(materials - n(job.quotedMaterialsCost)),
    quotedHours: n(job.quotedLaborHours),
    hoursVariance: round2(hours - n(job.quotedLaborHours)),
    sfPerHour: hours ? round2(sf / hours) : null,
  };
}

/** Share of a job's revenue / sf / quoted profit that falls on the given dates (split evenly by work day). */
function shareInDates(job, dates) {
  const days = (job.days || []).map((d) => d.date);
  if (!days.length) return 0;
  return days.filter((d) => dates.includes(d)).length / days.length;
}

export function weekKpis({ jobs, quotes, weekStartIso, settings, techId = null }) {
  const dates = weekDates(weekStartIso, 7);
  let sf = 0;
  let revenue = 0;
  let profit = 0;
  let jobsTouched = 0;
  jobs.forEach((j) => {
    if (j.status === "cancelled") return;
    if (techId && !(j.days || []).some((d) => d.techIds?.includes(techId))) return;
    const share = shareInDates(j, dates);
    if (!share) return;
    jobsTouched += 1;
    const q = quotes.find((x) => x.id === j.quoteId);
    sf += n(j.sf) * share;
    revenue += n(j.revenue) * share;
    profit += n(q?.totalsSnapshot?.profitAfterOverhead) * share;
  });
  const t = settings.weeklyTargets;
  return {
    sf: Math.round(sf), revenue: round2(revenue), profit: round2(profit), jobs: jobsTouched,
    pct: { sf: t.sf ? Math.round((sf / t.sf) * 100) : 0, revenue: t.revenue ? Math.round((revenue / t.revenue) * 100) : 0, profit: t.profit ? Math.round((profit / t.profit) * 100) : 0 },
    targets: t,
  };
}

export function lastNWeeks(weekStartIso, count) {
  return Array.from({ length: count }, (_, i) => addDays(weekStartIso, -7 * (count - 1 - i)));
}
