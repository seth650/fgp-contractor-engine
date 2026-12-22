/**
 * Demo seed for the pilot. Every figure is illustrative — never a real contractor's numbers.
 * Dates are generated relative to "today" so the calendar, payroll week and rev-share months stay current.
 */
import { DISTRIBUTORS, DEFAULT_PRICE_LEVELS } from "../config/distributors.js";
import { MEMBERSHIPS } from "../config/access.js";
import { SYSTEMS } from "../../systems.js";
import { SEED_ZIPS, routePoint } from "../lib/routing.js";
import { classifyCustomer } from "../lib/revshare.js";
import { addDays, isWorkday, todayIso, weekStart } from "../lib/schedule.js";
import { DEFAULT_SHOP_SETTINGS, SYSTEM_KEYS, computeQuestionnaire, newLine, quoteTotals, systemMaterials, withDefaults } from "../lib/quoteEngine.js";
import { round2 } from "../lib/pricing.js";

const iso = (d) => `${d}T00:00:00`;
const at = (date, hh, mm = 0) => `${date}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00`;

function nextWorkday(dateIso, workdays = [1, 2, 3, 4, 5]) {
  let d = dateIso;
  while (!isWorkday(d, workdays)) d = addDays(d, 1);
  return d;
}

function monthsAgo(n, day = 12) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - n, Math.min(day, 28));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function routeFor(zip, sites) {
  const geo = SEED_ZIPS[zip];
  const r = routePoint(geo, sites);
  return { ...r, place: geo?.place || "", lat: geo?.lat ?? null, lng: geo?.lng ?? null };
}

export function buildSeed(version) {
  const today = todayIso();
  const lastMon = addDays(weekStart(today), -7);

  const distributors = DISTRIBUTORS.map((d) => ({
    ...d,
    priceLevels: DEFAULT_PRICE_LEVELS.map((l) => ({ ...l })),
    priceList: {},
    posSkus: {},
    priceListUpdatedAt: null,
    poDelivery: d.posSource ? "both" : "email",
    posSource: d.posSource || "none",
    referralCode: d.id,
  }));
  const midwest = distributors.find((d) => d.id === "fgp-midwest");
  midwest.priceList = {
    "hyperbond_clear:3 gal": 168,
    "hyperbond_clear:15 gal": 742,
    "aspartic85:3 gal": 255,
    "aspartic85:15 gal": 1240,
    "flake_vinyl_quarter:40lb box": 81,
    "hyperprime_mvb:3 gal": 150,
    "dt454_clear:3 gal": 179,
  };
  midwest.posSkus = { "hyperbond_clear:3 gal": "HB-CLR-3", "aspartic85:3 gal": "A85-SL-3", "flake_vinyl_quarter:40lb box": "FLK-025-40" };
  midwest.priceListUpdatedAt = iso(addDays(today, -9));

  const company = (c) => {
    const routing = routeFor(c.zip, distributors);
    return {
      status: "active",
      certified: true,
      settings: withDefaults({}),
      brand: { primary: "#25396e", accent: "#e13232", logo: null },
      counters: { quote: 1000, job: 100, po: 1000 },
      createdAt: iso(addDays(today, -200)),
      ...c,
      place: routing.place,
      lat: routing.lat,
      lng: routing.lng,
      routing: { status: routing.status, reason: routing.reason, miles: routing.miles, candidates: routing.candidates, overriddenBy: null },
      distributorId: c.distributorId !== undefined ? c.distributorId : routing.status === "assigned" ? routing.siteId : null,
      customerClass: c.customerClass || classifyCustomer(c.lastOutsidePurchaseAt, today),
    };
  };

  const ridgelineSettings = withDefaults({
    overhead: {
      mode: "buckets",
      buckets: { rent: 2500, insurance: 900, vehicles: 1400, software: 350, adminPayroll: 3200, marketing: 1200, other: 450 },
      monthlyLaborHours: 640,
    },
    defaultCommissionPct: 5,
    weeklyTargets: { sf: 3200, revenue: 24000, profit: 4800 },
  });

  const companies = [
    company({ id: "co-ridgeline", name: "Ridgeline Coatings", zip: "40502", phone: "(859) 555-0142", email: "office@ridgelinecoatings.demo", membership: "gold", priceLevelId: "level2", lastOutsidePurchaseAt: null, referredBy: "fgp-midwest", settings: ridgelineSettings, brand: { primary: "#25396e", accent: "#e13232", logo: "/brand/ridgeline-mark.svg" }, counters: { quote: 1007, job: 104, po: 1016 } }),
    company({ id: "co-derby", name: "Derby City Floor Co.", zip: "40207", phone: "(502) 555-0190", email: "hello@derbycity.demo", membership: "silver", priceLevelId: "level3", lastOutsidePurchaseAt: monthsAgo(1), fgpMidwestExisting: true, referredBy: null }),
    company({ id: "co-prairie", name: "Prairie Garage Floors", zip: "60540", phone: "(630) 555-0117", email: "team@prairiegf.demo", membership: "bronze", priceLevelId: "level1", lastOutsidePurchaseAt: monthsAgo(9), referredBy: "fgp-chicago" }),
    company({ id: "co-circle", name: "Circle City Coatings", zip: "46220", phone: "(317) 555-0133", email: "info@circlecity.demo", membership: "silver", priceLevelId: "list", lastOutsidePurchaseAt: null, referredBy: "core-source" }),
    company({ id: "co-queen", name: "Queen City Epoxy", zip: "45202", phone: "(513) 555-0108", email: "quotes@queencity.demo", membership: "bronze", priceLevelId: "list", lastOutsidePurchaseAt: null, status: "pending", certified: false, referredBy: null }),
    company({ id: "co-bigsky", name: "Big Sky Surfaces", zip: "59801", phone: "(406) 555-0164", email: "bigsky@surfaces.demo", membership: "bronze", priceLevelId: "list", lastOutsidePurchaseAt: null, status: "pending", certified: false, referredBy: null }),
  ];

  const users = [
    { id: "u-owner", kind: "contractor", companyId: "co-ridgeline", role: "owner", name: "Avery Brooks", email: "owner@ridgeline.demo", payRate: null, color: "#25396e" },
    { id: "u-sales", kind: "contractor", companyId: "co-ridgeline", role: "sales", name: "Taylor Reed", email: "sales@ridgeline.demo", payRate: null, commissionPct: 5, color: "#e13232" },
    { id: "u-disp", kind: "contractor", companyId: "co-ridgeline", role: "dispatcher", name: "Chris Lane", email: "dispatch@ridgeline.demo", payRate: 27, color: "#85c7f2" },
    { id: "u-tech1", kind: "contractor", companyId: "co-ridgeline", role: "tech", name: "Marco Diaz", email: "marco@ridgeline.demo", payRate: 26, color: "#f7c957" },
    { id: "u-tech2", kind: "contractor", companyId: "co-ridgeline", role: "tech", name: "Sam Patel", email: "sam@ridgeline.demo", payRate: 22, color: "#7fb069" },
    { id: "u-tech3", kind: "contractor", companyId: "co-ridgeline", role: "tech", name: "Jess Moreno", email: "jess@ridgeline.demo", payRate: 21, color: "#c77dff" },
    { id: "u-derby", kind: "contractor", companyId: "co-derby", role: "owner", name: "Dana Cole", email: "owner@derbycity.demo", payRate: null, color: "#25396e" },
    { id: "u-dist-mw", kind: "distributor", distributorId: "fgp-midwest", role: "distributor", name: "Order Desk — FGP Midwest", email: "orders@fgpmidwest.demo" },
    { id: "u-dist-chi", kind: "distributor", distributorId: "fgp-chicago", role: "distributor", name: "Order Desk — FGP Chicago", email: "orders@fgpchicago.demo" },
    { id: "u-corp", kind: "corporate", role: "corporate", name: "Floorguard Corporate", email: "corporate@floorguard.demo" },
  ].map((u) => ({ active: true, createdAt: iso(addDays(today, -180)), ...u }));

  const customers = [
    { id: "cu-russell", name: "Mike Russell", phone: "(859) 555-0177", email: "mike.russell@example.com", address: "412 Tates Creek Rd, Lexington, KY", zip: "40502" },
    { id: "cu-whitfield", name: "Dana Whitfield", phone: "(859) 555-0121", email: "dwhitfield@example.com", address: "88 Chinoe Rd, Lexington, KY", zip: "40502" },
    { id: "cu-bluegrass", name: "Bluegrass Brewing Co.", phone: "(859) 555-0199", email: "ops@bluegrassbrew.example", address: "500 W Main St, Lexington, KY", zip: "40502" },
    { id: "cu-ortiz", name: "Ortiz Salon & Spa", phone: "(859) 555-0150", email: "laura@ortizsalon.example", address: "2100 Richmond Rd, Lexington, KY", zip: "40502" },
    { id: "cu-shah", name: "Priya Shah", phone: "(502) 555-0110", email: "priya.shah@example.com", address: "17 Holmes St, Frankfort, KY", zip: "40601" },
    { id: "cu-holt", name: "Greg Holt", phone: "(859) 555-0163", email: "gholt@example.com", address: "930 Beaumont Centre, Lexington, KY", zip: "40502" },
  ].map((c) => ({ companyId: "co-ridgeline", source: "manual", createdAt: iso(addDays(today, -40)), ...c }));
  customers.find((c) => c.id === "cu-shah").source = "lead";

  const rCo = companies[0];
  const priceCtx = { priceList: midwest.priceList, level: midwest.priceLevels.find((l) => l.id === rCo.priceLevelId) };
  const crewOf = (ids) => ids.map((id) => users.find((u) => u.id === id)).map((u) => ({ userId: u.id, name: u.name, rate: u.payRate }));

  const qq = ({ id, number, customerId, systemKey, sf, crew, answers = {}, miles = 12, extras = 0, salespersonId = "u-owner", status, createdDaysAgo, lines = [], discount = { type: "pct", value: 0 }, title, leadId = null, commissionPct }) => {
    const input = { systemKey, sf, crew: crewOf(crew), answers, miles, extras, targetPct: ridgelineSettings.targetProfitPct, commissionPct: commissionPct ?? ridgelineSettings.defaultCommissionPct, contingencyPct: ridgelineSettings.defaultContingencyPct, includeMvbPrimer: true };
    const calc = computeQuestionnaire(input, ridgelineSettings, priceCtx);
    const q = { id, number, companyId: "co-ridgeline", path: "questionnaire", status, customerId, salespersonId, title, systemKey, sf, input, calc, lines, discount, taxRatePct: 0, scope: "", notes: "", leadId, approval: null, createdAt: iso(addDays(today, -createdDaysAgo)), sentAt: null, acceptedAt: null, jobId: null, basePriceOverride: null };
    q.totalsSnapshot = quoteTotals(q, ridgelineSettings);
    return q;
  };

  const quotes = [
    qq({ id: "q-1001", number: "Q-1001", customerId: "cu-bluegrass", title: "Taproom floor", systemKey: "FLK-ID-COM", sf: 1850, crew: ["u-tech1", "u-tech2", "u-tech3"], answers: { existingFloor: "sealer", condition: "normal", access: "easy", layout: "open", equipment: "walkbehind" }, miles: 4, status: "accepted", createdDaysAgo: 30 }),
    qq({ id: "q-1002", number: "Q-1002", customerId: "cu-whitfield", title: "Basement", systemKey: "FLK-ID-RES", sf: 900, crew: ["u-tech2", "u-tech3"], answers: { existingFloor: "bare", condition: "normal", access: "normal", layout: "normal" }, miles: 6, status: "accepted", createdDaysAgo: 18, salespersonId: "u-sales", lines: [newLine({ id: "ln-stair", description: "Stair treads with cove nosing (6 steps)", qty: 6, unit: "step", unitPrice: 85, unitCost: 32 })] }),
    qq({ id: "q-1003", number: "Q-1003", customerId: "cu-russell", title: "2-car garage", systemKey: "FLK-OD-RES", sf: 480, crew: ["u-tech1", "u-tech2"], answers: { existingFloor: "bare", condition: "good", access: "easy", layout: "open" }, miles: 5, status: "accepted", createdDaysAgo: 12 }),
    qq({ id: "q-1005", number: "Q-1005", customerId: "cu-shah", title: "3-car garage", systemKey: "FLK-OD-RES", sf: 720, crew: ["u-tech1", "u-tech2"], answers: { existingFloor: "coating", condition: "normal" }, miles: 28, status: "sent", createdDaysAgo: 3, salespersonId: "u-sales", leadId: "ld-1004" }),
    qq({ id: "q-1006", number: "Q-1006", customerId: "cu-holt", title: "Shop floor", systemKey: "FLK-ID-RES", sf: 1100, crew: ["u-tech1", "u-tech3"], answers: { existingFloor: "adhesive", condition: "poor", access: "hard" }, miles: 9, status: "pending_approval", createdDaysAgo: 1, salespersonId: "u-sales", discount: { type: "pct", value: 22 } }),
    qq({ id: "q-1007", number: "Q-1007", customerId: "cu-holt", title: "Patio (draft)", systemKey: "FLK-OD-RES", sf: 300, crew: ["u-tech2", "u-tech3"], status: "draft", createdDaysAgo: 0, salespersonId: "u-sales", discount: { type: "pct", value: 8 } }),
  ];
  quotes.find((q) => q.id === "q-1006").approval = { requestedBy: "u-sales", requestedAt: iso(addDays(today, -1)), reason: "Customer has a competing quote; asked for 22% off.", decidedBy: null, decidedAt: null, decision: null };

  // Manual-path quote (Silver+): starts from the FGP Metallic system, then quantities/prices adjusted.
  const metallic = systemMaterials({ systemKey: "METALLIC-ID", sf: 640, priceCtx });
  const manualLines = [
    ...metallic.lines.map((l, i) =>
      newLine({ id: `ln-m${i}`, kind: "material", sku: l.sku, description: `${l.layer} — ${l.product}`, qty: l.qty, unit: l.kitSize, unitPrice: round2((l.msrpEa || l.unitCost) * 1.15), unitCost: l.unitCost, customerHidden: true })
    ),
    newLine({ id: "ln-mlabor", kind: "labor", description: "Metallic install — 3 crew days", qty: 3, unit: "day", unitPrice: 1650, unitCost: 0, customerHidden: false }),
    newLine({ id: "ln-mlaborcost", kind: "labor-cost", description: "Crew wages + burden (internal)", qty: 3, unit: "day", unitPrice: 0, unitCost: round2((26 + 21) * 8 * 1.18), customerHidden: true }),
    newLine({ id: "ln-mdesign", kind: "custom", description: "Custom color design + sample board", qty: 1, unit: "ea", unitPrice: 350, unitCost: 60 }),
  ];
  const qManual = {
    id: "q-1004", number: "Q-1004", companyId: "co-ridgeline", path: "manual", status: "accepted", customerId: "cu-ortiz", salespersonId: "u-owner", title: "Salon metallic floor", systemKey: "METALLIC-ID", sf: 640,
    input: null, calc: null, lines: manualLines, discount: { type: "amt", value: 0 }, taxRatePct: 0, scope: "Grind, MVB prime, metallic epoxy pour with custom swirl, high-wear clear topcoat.", notes: "",
    manual: { includeOverhead: true, overheadEstimate: round2(15.63 * 2 * 8 * 3) }, commissionPct: 0, contingencyPct: 3, approval: null, createdAt: iso(addDays(today, -6)), sentAt: iso(addDays(today, -5)), acceptedAt: iso(addDays(today, -2)), jobId: "j-104", leadId: null, basePriceOverride: null,
  };
  qManual.totalsSnapshot = quoteTotals(qManual, ridgelineSettings);
  quotes.splice(3, 0, qManual);

  const byId = (list, id) => list.find((x) => x.id === id);
  const d0 = nextWorkday(today);
  const d1 = nextWorkday(addDays(d0, 1));
  const d2 = nextWorkday(addDays(d1, 1));

  const job = (q, extra) => {
    const t = q.totalsSnapshot;
    const plannedMaterials = q.path === "questionnaire" ? q.calc.materials.lines : [];
    q.jobId = extra.id;
    q.acceptedAt = q.acceptedAt || iso(addDays(today, -Math.max(1, Math.round((Date.now() - new Date(q.createdAt)) / 86400000) - 2)));
    q.sentAt = q.sentAt || q.createdAt;
    const cust = byId(customers, q.customerId);
    return {
      companyId: "co-ridgeline", quoteId: q.id, customerId: q.customerId, title: `${cust.name} — ${q.title}`, address: cust.address,
      systemKey: q.systemKey, sf: q.sf, revenue: t.revenue, quotedCost: t.knownCost, quotedLaborHours: q.calc?.costs.laborHours ?? 48,
      quotedMaterialsCost: q.calc?.costs.materials ?? round2(metallic.cost), scheduledDays: q.calc?.production.scheduledDays ?? 3,
      gapDays: q.calc?.production.rate.recoatGapDays ?? 1, crewSize: q.calc?.costs.crewSize ?? 2, plannedMaterials: plannedMaterials.length ? plannedMaterials : metallic.lines,
      notes: "", actuals: null, statusHistory: [], createdAt: q.acceptedAt, completedAt: null,
      ...extra,
    };
  };

  const jobs = [
    job(byId(quotes, "q-1001"), {
      id: "j-101", number: "J-101", status: "complete",
      days: [0, 1, 2].map((i) => ({ date: addDays(lastMon, i), techIds: ["u-tech1", "u-tech2", "u-tech3"] })),
      completedAt: at(addDays(lastMon, 2), 16, 30),
      notes: "Gate code 4471. Back entrance by loading dock.",
    }),
    job(byId(quotes, "q-1002"), { id: "j-102", number: "J-102", status: d0 === today ? "in_progress" : "scheduled", days: [{ date: d0, techIds: ["u-tech2", "u-tech3"] }, { date: d1, techIds: ["u-tech2", "u-tech3"] }], notes: "Dog in back yard — use side door." }),
    job(byId(quotes, "q-1003"), { id: "j-103", number: "J-103", status: "scheduled", days: [{ date: d2, techIds: ["u-tech1", "u-tech2"] }], notes: "Customer wants Tidal Wave flake." }),
    job(qManual, { id: "j-104", number: "J-104", status: "unscheduled", days: [], crewSize: 2, gapDays: 1, scheduledDays: 3, quotedLaborHours: 48 }),
  ];

  // Owner-entered actuals for the completed commercial job (price stored on each line).
  const j101 = jobs[0];
  j101.actuals = {
    enteredBy: "u-owner",
    enteredAt: at(addDays(lastMon, 3), 9),
    phases: {
      prep: { hours: 14, notes: "Diamond grind, 2 cracks filled.", lines: [{ id: "a1", description: "Grinding segments", qty: 2, unit: "set", unitPrice: 145 }, { id: "a2", description: "HyperCURE crack filler", qty: 1, unit: "kit", unitPrice: 62 }] },
      basecoat: { hours: 10, notes: "", ratio: "2:1", partA: 7.4, partB: 3.7, productSku: "dt454_turbo:3 gal", unitPrice: 59, lines: [] },
      flake: { hours: 6, notes: "", lbsBroadcast: 180, lbsLeftover: 20, unitPrice: 2.03, lines: [] },
      topcoat: { hours: 9, notes: "E-Z Top 85 traffic coat", gallons: 11.5, unitPrice: 98, lines: [] },
      closeout: { hours: 4, notes: "Cove base caulked, walkthrough signed.", lines: [{ id: "a3", description: "Rollers, tape, tyvek, mixing paddles", qty: 1, unit: "lot", unitPrice: 238 }] },
    },
  };

  const timeEntries = [];
  const te = (userId, jobId, date, sh, eh, approved = true) =>
    timeEntries.push({ id: `te-${timeEntries.length + 1}`, companyId: "co-ridgeline", userId, jobId, start: at(date, sh), end: eh == null ? null : at(date, eh), approved, source: "clock", presence: [] });
  [0, 1, 2].forEach((i) => {
    const date = addDays(lastMon, i);
    te("u-tech1", "j-101", date, 7, 17);
    te("u-tech2", "j-101", date, 7, 16);
    te("u-tech3", "j-101", date, 7, 16);
  });
  te("u-tech1", "j-101", addDays(lastMon, 3), 7, 15);
  te("u-tech1", null, addDays(lastMon, 4), 7, 16);
  te("u-disp", null, addDays(lastMon, 0), 8, 17);
  te("u-disp", null, addDays(lastMon, 1), 8, 17);
  if (d0 === today && new Date().getHours() >= 7) {
    te("u-tech2", "j-102", today, 7, null, false);
  }

  const order = (o) => ({ kind: "fgp", source: "calculator", vendorId: null, jobId: null, notes: "", posPushed: false, history: [], filledAmount: null, filledAt: null, acceptedAt: null, ...o });
  const linesTotal = (lines) => round2(lines.reduce((s, l) => s + l.lineCost, 0));
  const j103Lines = jobs[2].plannedMaterials;
  const orders = [
    order({ id: "po-1001", number: "PO-1001", companyId: "co-ridgeline", distributorId: "fgp-midwest", status: "filled", total: 4820, filledAmount: 4820, customerClass: "new", submittedAt: iso(monthsAgo(2, 6)), filledAt: iso(monthsAgo(2, 9)), lines: [] }),
    order({ id: "po-1007", number: "PO-1007", companyId: "co-ridgeline", distributorId: "fgp-midwest", jobId: "j-101", status: "filled", total: 6214.4, filledAmount: 6140, customerClass: "new", submittedAt: iso(monthsAgo(1, 4)), filledAt: iso(monthsAgo(1, 8)), lines: jobs[0].plannedMaterials, notes: "Short 1 box flake — credited." }),
    order({ id: "po-1012", number: "PO-1012", companyId: "co-ridgeline", distributorId: "fgp-midwest", jobId: "j-102", status: "filled", total: linesTotal(jobs[1].plannedMaterials), filledAmount: linesTotal(jobs[1].plannedMaterials), customerClass: "new", submittedAt: iso(monthsAgo(0, 2)), filledAt: iso(monthsAgo(0, 4)), lines: jobs[1].plannedMaterials }),
    order({ id: "po-1016", number: "PO-1016", companyId: "co-ridgeline", distributorId: "fgp-midwest", jobId: "j-103", status: "submitted", total: linesTotal(j103Lines), customerClass: "new", submittedAt: iso(addDays(today, -1)), lines: j103Lines, source: "job" }),
    order({ id: "po-2001", number: "PO-2001", companyId: "co-derby", distributorId: "fgp-midwest", status: "filled", total: 7450, filledAmount: 7450, customerClass: "current", submittedAt: iso(monthsAgo(1, 10)), filledAt: iso(monthsAgo(1, 12)), lines: [] }),
    order({ id: "po-2002", number: "PO-2002", companyId: "co-derby", distributorId: "fgp-midwest", status: "filled", total: 8200, filledAmount: 8200, customerClass: "current", submittedAt: iso(monthsAgo(0, 3)), filledAt: iso(monthsAgo(0, 5)), lines: [] }),
    order({ id: "po-2003", number: "PO-2003", companyId: "co-derby", distributorId: "fgp-midwest", status: "accepted", total: 3175, customerClass: "current", submittedAt: iso(addDays(today, -2)), acceptedAt: iso(addDays(today, -1)), lines: [] }),
    order({ id: "po-3001", number: "PO-3001", companyId: "co-prairie", distributorId: "fgp-chicago", status: "filled", total: 2900, filledAmount: 2900, customerClass: "returning", submittedAt: iso(monthsAgo(1, 14)), filledAt: iso(monthsAgo(1, 16)), lines: [] }),
    order({ id: "po-3002", number: "PO-3002", companyId: "co-prairie", distributorId: "fgp-chicago", status: "filled", total: 5300, filledAmount: 5300, customerClass: "returning", submittedAt: iso(monthsAgo(0, 6)), filledAt: iso(monthsAgo(0, 8)), lines: [] }),
    order({ id: "po-4001", number: "PO-4001", companyId: "co-circle", distributorId: "core-source", status: "filled", total: 3100, filledAmount: 3100, customerClass: "new", submittedAt: iso(monthsAgo(0, 7)), filledAt: iso(monthsAgo(0, 10)), lines: [] }),
    order({ id: "po-4002", number: "PO-4002", companyId: "co-circle", distributorId: "core-source", status: "staged", total: 1800, customerClass: "new", submittedAt: iso(addDays(today, -3)), lines: [] }),
    order({ id: "vpo-1", number: "VPO-1001", kind: "vendor", companyId: "co-ridgeline", distributorId: null, vendorId: "v-1", jobId: "j-101", status: "sent", total: 412.6, customerClass: null, submittedAt: iso(addDays(lastMon, -2)), source: "manual", lines: [{ sku: null, product: "Diamond grinding segments (PCD)", kitSize: "set", qty: 2, unitCost: 145, lineCost: 290 }, { sku: null, product: "Tyvek suits + booties", kitSize: "case", qty: 1, unitCost: 122.6, lineCost: 122.6 }] }),
  ];

  const vendors = [
    { id: "v-1", companyId: "co-ridgeline", name: "Bluegrass Tool Supply", email: "orders@bgtool.example", phone: "(859) 555-0101" },
    { id: "v-2", companyId: "co-ridgeline", name: "Lowe's Pro Desk — Hamburg", email: "prodesk@lowes.example", phone: "(859) 555-0102" },
  ];

  const certifiedSites = companies.filter((c) => c.certified && c.status === "active");
  const lead = (l) => {
    const r = routeFor(l.zip, certifiedSites);
    return {
      source: "fgp-site", status: "new", quoteId: null, createdAt: iso(addDays(today, -2)), history: [],
      ...l,
      place: r.place, lat: r.lat, lng: r.lng,
      routing: { status: r.status, reason: r.reason, miles: r.miles, candidates: r.candidates, overriddenBy: null },
      assignedCompanyId: r.status === "assigned" ? r.siteId : null,
    };
  };
  const leads = [
    lead({ id: "ld-1001", name: "Jordan Ellis", phone: "(502) 555-0188", email: "jellis@example.com", zip: "40601", project: "2-car garage, ~450 ft², old paint peeling", sf: 450, status: "contacted", createdAt: iso(addDays(today, -5)), history: [{ at: iso(addDays(today, -4)), status: "contacted", by: "u-sales" }] }),
    lead({ id: "ld-1002", name: "Renee Park", phone: "(502) 555-0145", email: "rpark@example.com", zip: "40207", project: "Basement, 800 ft²", sf: 800 }),
    lead({ id: "ld-1003", name: "Tom Brandt", phone: "(615) 555-0119", email: "tbrandt@example.com", zip: "37203", project: "Shop floor, 2,400 ft²", sf: 2400, source: "ghl" }),
    lead({ id: "ld-1004", name: "Priya Shah", phone: "(502) 555-0110", email: "priya.shah@example.com", zip: "40601", project: "3-car garage", sf: 720, status: "quoted", quoteId: "q-1005", createdAt: iso(addDays(today, -6)), history: [{ at: iso(addDays(today, -5)), status: "contacted", by: "u-sales" }, { at: iso(addDays(today, -3)), status: "quoted", by: "u-sales" }] }),
    lead({ id: "ld-1005", name: "Nate Ruiz", phone: "(630) 555-0170", email: "nruiz@example.com", zip: "60540", project: "Garage + patio", sf: 900, status: "won", createdAt: iso(addDays(today, -21)), history: [{ at: iso(addDays(today, -18)), status: "won", by: "u-derby" }] }),
  ];

  const systemsLibrary = [
    ...SYSTEM_KEYS.map((key) => {
      const sys = SYSTEMS[key];
      const m = systemMaterials({ systemKey: key, sf: 1000, priceCtx: { priceList: {}, level: { discountPct: 0 } } });
      return {
        id: key, code: sys?.code || key, label: sys?.label || key, status: "published", scope: "fgp", companyId: null,
        primer: (m.lines.find((l) => /mvb|mv2112/i.test(`${l.productKey} ${l.layer}`))?.product) || "HyperPrime MVB",
        priceRange: sys?.priceRange || "", layers: m.lines.map((l) => ({ layer: l.layer, product: l.product, notes: l.notes || "" })),
        source: "FGP system spec", submittedBy: null, reviewedBy: "u-corp", publishedAt: iso(addDays(today, -120)), warnings: sys?.warnings || [],
      };
    }),
    {
      id: "IMP-PA-1DAY", code: "PA-1DAY-RES", label: "Polyaspartic One-Day, Residential", status: "review", scope: "fgp", companyId: null, primer: "HyperPrime MVB", priceRange: "$5–7/ft²",
      layers: [{ layer: "Primer", product: "HyperPrime MVB", notes: "200 ft²/gal" }, { layer: "Basecoat", product: "Polyurea Fast (pigmented)", notes: "150 ft²/gal" }, { layer: "Broadcast", product: 'Decorative Flake 1/4"', notes: "To refusal" }, { layer: "Topcoat", product: "Aspartic 85 Fast (Low Odor)", notes: "120 ft²/gal" }],
      source: "TDS PDF pre-fill — needs human review", submittedBy: "u-dist-mw", reviewedBy: null, publishedAt: null, warnings: ["Coverage rates pre-filled from TDS — verify every line before publishing."],
    },
    {
      id: "CUS-RIDGE-GRIP", code: "RL-GRIP", label: "Ridgeline Grip Coat (custom)", status: "custom", scope: "company", companyId: "co-ridgeline", primer: "HyperPrime MVB", priceRange: "",
      layers: [{ layer: "Primer", product: "HyperPrime MVB", notes: "" }, { layer: "Basecoat", product: "HyperBOND (Clear)", notes: "" }, { layer: "Topcoat", product: "Aspartic 85 Slow Go + grit", notes: "Added aluminum oxide" }],
      source: "Contractor custom system", submittedBy: "u-owner", reviewedBy: null, publishedAt: null, warnings: [],
    },
  ];

  const outbox = [
    { id: "ob-1", at: at(addDays(today, -3), 10, 5), system: "GHL", event: "quote.sent", ref: "Q-1005", summary: "SMS + email: quote link to Priya Shah", status: "stub" },
    { id: "ob-2", at: at(addDays(today, -2), 14, 40), system: "GHL", event: "quote.accepted", ref: "Q-1004", summary: "Pipeline → Won; tag 'metallic'", status: "stub" },
    { id: "ob-3", at: at(addDays(today, -1), 9, 12), system: "Distributor POS", event: "po.submitted", ref: "PO-1016", summary: "FGP Midwest (Square) — email + POS push", status: "stub" },
    { id: "ob-4", at: at(addDays(lastMon, 2), 16, 31), system: "GHL", event: "job.complete", ref: "J-101", summary: "Text: 'Your floor is done — cure 24h before foot traffic'", status: "stub" },
    { id: "ob-5", at: at(addDays(lastMon, 4), 17, 0), system: "QBO", event: "invoice.create", ref: "J-101", summary: "Generic CSV — QBO not yet tested", status: "stub" },
  ];

  return {
    version,
    seededAt: new Date().toISOString(),
    session: { userId: null },
    corporate: { membershipPricing: { bronze: MEMBERSHIPS.bronze.defaultPrice, silver: MEMBERSHIPS.silver.defaultPrice, gold: MEMBERSHIPS.gold.defaultPrice }, territoryRadiusMiles: 110 },
    distributors,
    companies,
    users,
    customers,
    quotes,
    jobs,
    timeEntries,
    orders,
    vendors,
    leads,
    systemsLibrary,
    outbox,
    defaults: DEFAULT_SHOP_SETTINGS,
  };
}
