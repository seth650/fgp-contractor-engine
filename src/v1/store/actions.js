/**
 * Every write in the pilot goes through here. HANDOFF: replace each body with an API call / Supabase RPC
 * and enforce the role + membership checks server-side (the UI hides things; it does not secure them).
 */
import { mutate, uid } from "./db.js";
import { byId } from "./selectors.js";
import { classifyCustomer } from "../lib/revshare.js";
import { routePoint } from "../lib/routing.js";
import { quoteTotals, withDefaults } from "../lib/quoteEngine.js";
import { DEFAULT_PRICE_LEVELS } from "../config/distributors.js";

const now = () => new Date().toISOString();
/** Wall-clock time without a zone (time entries are local to the crew). */
const localStamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

function nextNumber(company, key, prefix) {
  company.counters ||= { quote: 1000, job: 100, po: 1000 };
  company.counters[key] = (company.counters[key] || 0) + 1;
  return `${prefix}-${company.counters[key]}`;
}

/** Integration stub queue (GHL / QBO / POS / Email). Nothing leaves the browser in the pilot. */
function queue(db, system, event, ref, summary) {
  db.outbox.unshift({ id: uid("ob"), at: now(), system, event, ref, summary, status: "stub" });
}

const DISPATCH_TEXT = {
  scheduled: "Text customer: 'You're on the calendar for {date}.'",
  en_route: "Text customer: '{tech} is on the way.'",
  in_progress: "Text customer: 'We've started — stay off the floor until we say so.'",
  complete: "Text customer: 'All done! Light foot traffic in 24h, vehicles in 72h.' + review request",
};

// ── session ───────────────────────────────────────────────────────────────
export const login = (userId) => mutate((db) => void (db.session = { userId }));
export const logout = () => mutate((db) => void (db.session = { userId: null }));

export function signupContractor({ companyName, ownerName, email, phone, zip, geo, referralCode }) {
  let newUserId = null;
  mutate((db) => {
    const r = routePoint(geo, db.distributors, { radiusMiles: db.corporate.territoryRadiusMiles });
    const ref = db.distributors.find((d) => d.referralCode === referralCode) || null;
    const id = uid("co");
    db.companies.push({
      id, name: companyName, zip, phone, email, place: geo?.place || "", lat: geo?.lat ?? null, lng: geo?.lng ?? null,
      status: r.status === "assigned" ? "active" : "pending", certified: false, membership: "bronze", priceLevelId: "list",
      distributorId: r.status === "assigned" ? r.siteId : null,
      routing: { status: r.status, reason: r.reason, miles: r.miles, candidates: r.candidates, overriddenBy: null },
      lastOutsidePurchaseAt: null, customerClass: classifyCustomer(null), fgpMidwestExisting: false,
      referredBy: ref?.id || null, settings: withDefaults({}), brand: { primary: "#25396e", accent: "#e13232", logo: null },
      counters: { quote: 1000, job: 100, po: 1000 }, createdAt: now(),
    });
    newUserId = uid("u");
    db.users.push({ id: newUserId, kind: "contractor", companyId: id, role: "owner", name: ownerName, email, payRate: null, active: true, color: "#25396e", createdAt: now() });
    db.session = { userId: newUserId };
    queue(db, "GHL", "contractor.signup", companyName, `New ${r.status === "assigned" ? "routed" : "unrouted"} contractor${ref ? ` · referred by ${ref.name}` : ""}`);
  });
  return newUserId;
}

// ── company / team ────────────────────────────────────────────────────────
export const updateCompany = (companyId, patch) => mutate((db) => void Object.assign(byId(db.companies, companyId), patch));

export const updateSettings = (companyId, settings) =>
  mutate((db) => {
    const c = byId(db.companies, companyId);
    c.settings = withDefaults({ ...c.settings, ...settings });
  });

export function saveUser(companyId, user) {
  mutate((db) => {
    const existing = user.id && byId(db.users, user.id);
    if (existing) Object.assign(existing, user);
    else db.users.push({ kind: "contractor", active: true, color: "#25396e", createdAt: now(), ...user, id: uid("u"), companyId });
  });
}

// ── customers ─────────────────────────────────────────────────────────────
export function saveCustomer(companyId, data) {
  let id = data.id;
  mutate((db) => {
    const existing = id && byId(db.customers, id);
    if (existing) Object.assign(existing, data);
    else {
      id = uid("cu");
      db.customers.push({ source: "manual", createdAt: now(), ...data, id, companyId });
    }
  });
  return id;
}

// ── quotes ────────────────────────────────────────────────────────────────
export function saveQuote(quote, settings) {
  let id = quote.id;
  mutate((db) => {
    const company = byId(db.companies, quote.companyId);
    const totalsSnapshot = quoteTotals(quote, settings || company.settings);
    const existing = id && byId(db.quotes, id);
    if (existing) Object.assign(existing, quote, { totalsSnapshot, updatedAt: now() });
    else {
      id = uid("q");
      db.quotes.unshift({ status: "draft", createdAt: now(), approval: null, jobId: null, ...quote, id, number: nextNumber(company, "quote", "Q"), totalsSnapshot });
    }
  });
  return id;
}

export const deleteQuote = (quoteId) => mutate((db) => void (db.quotes = db.quotes.filter((q) => q.id !== quoteId)));

export const requestApproval = (quoteId, userId, reason) =>
  mutate((db) => {
    const q = byId(db.quotes, quoteId);
    q.status = "pending_approval";
    q.approval = { requestedBy: userId, requestedAt: now(), reason, decidedBy: null, decidedAt: null, decision: null };
  });

export const decideApproval = (quoteId, userId, approve) =>
  mutate((db) => {
    const q = byId(db.quotes, quoteId);
    q.approval = { ...(q.approval || {}), decidedBy: userId, decidedAt: now(), decision: approve ? "approved" : "rejected" };
    q.status = approve ? "approved" : "draft";
  });

export const sendQuote = (quoteId) =>
  mutate((db) => {
    const q = byId(db.quotes, quoteId);
    q.status = "sent";
    q.sentAt = now();
    const cu = byId(db.customers, q.customerId);
    queue(db, "GHL", "quote.sent", q.number, `SMS + email: quote link to ${cu?.name || "customer"}`);
    const lead = q.leadId && byId(db.leads, q.leadId);
    if (lead && lead.status !== "won") {
      lead.status = "quoted";
      lead.quoteId = q.id;
      lead.history.push({ at: now(), status: "quoted", by: q.salespersonId });
    }
  });

export const declineQuote = (quoteId) =>
  mutate((db) => {
    const q = byId(db.quotes, quoteId);
    q.status = "declined";
    queue(db, "GHL", "quote.declined", q.number, "Pipeline → Lost");
    const lead = q.leadId && byId(db.leads, q.leadId);
    if (lead) {
      lead.status = "lost";
      lead.history.push({ at: now(), status: "lost", by: q.salespersonId });
    }
  });

/** Accepting a quote creates the job (and the customer already exists on the quote). */
export function acceptQuote(quoteId) {
  let jobId = null;
  mutate((db) => {
    const q = byId(db.quotes, quoteId);
    const company = byId(db.companies, q.companyId);
    const t = q.totalsSnapshot || quoteTotals(q, company.settings);
    const cu = byId(db.customers, q.customerId);
    jobId = uid("j");
    db.jobs.unshift({
      id: jobId, number: nextNumber(company, "job", "J"), companyId: q.companyId, quoteId: q.id, customerId: q.customerId,
      title: `${cu?.name || "Customer"} — ${q.title || "Floor"}`, address: cu?.address || "", systemKey: q.systemKey, sf: Number(q.sf) || 0,
      revenue: t.revenue, quotedCost: t.knownCost, quotedLaborHours: q.calc?.costs.laborHours ?? null, quotedMaterialsCost: q.calc?.costs.materials ?? null,
      scheduledDays: q.calc?.production.scheduledDays ?? 1, gapDays: q.calc?.production.rate.recoatGapDays ?? 0, crewSize: q.calc?.costs.crewSize ?? 2,
      plannedMaterials: q.calc?.materials.lines || q.lines.filter((l) => l.kind === "material").map((l) => ({ sku: l.sku, product: l.description, kitSize: l.unit, qty: l.qty, unitCost: l.unitCost, lineCost: (l.unitCost || 0) * l.qty })),
      status: "unscheduled", days: [], notes: "", actuals: null, statusHistory: [], createdAt: now(), completedAt: null,
    });
    q.status = "accepted";
    q.acceptedAt = now();
    q.jobId = jobId;
    queue(db, "GHL", "quote.accepted", q.number, "Pipeline → Won; deposit request");
    const lead = q.leadId && byId(db.leads, q.leadId);
    if (lead) {
      lead.status = "won";
      lead.history.push({ at: now(), status: "won", by: q.salespersonId });
    }
  });
  return jobId;
}

// ── jobs / dispatch ───────────────────────────────────────────────────────
export const updateJob = (jobId, patch) => mutate((db) => void Object.assign(byId(db.jobs, jobId), patch));

export const scheduleJob = (jobId, days) =>
  mutate((db) => {
    const j = byId(db.jobs, jobId);
    j.days = days;
    if (days.length && (j.status === "unscheduled" || !j.status)) j.status = "scheduled";
    if (!days.length && j.status === "scheduled") j.status = "unscheduled";
    if (days.length) queue(db, "GHL", "job.scheduled", j.number, DISPATCH_TEXT.scheduled.replace("{date}", days[0].date));
  });

export const setJobStatus = (jobId, status, userId) =>
  mutate((db) => {
    const j = byId(db.jobs, jobId);
    j.status = status;
    j.statusHistory = [...(j.statusHistory || []), { at: now(), status, by: userId }];
    if (status === "complete") j.completedAt = now();
    const tech = byId(db.users, userId);
    if (DISPATCH_TEXT[status]) queue(db, "GHL", `job.${status}`, j.number, DISPATCH_TEXT[status].replace("{tech}", tech?.name?.split(" ")[0] || "Your crew").replace("{date}", j.days?.[0]?.date || ""));
  });

export const saveActuals = (jobId, actuals, userId) =>
  mutate((db) => {
    const j = byId(db.jobs, jobId);
    j.actuals = { ...actuals, enteredBy: userId, enteredAt: now() };
  });

// ── time clock ────────────────────────────────────────────────────────────
export const clockIn = (userId, companyId, jobId) =>
  mutate((db) => {
    if (db.timeEntries.some((e) => e.userId === userId && !e.end)) return;
    db.timeEntries.push({ id: uid("te"), companyId, userId, jobId: jobId || null, start: localStamp(), end: null, approved: false, source: "clock", presence: [] });
  });

export const clockOut = (userId) =>
  mutate((db) => {
    const e = db.timeEntries.find((x) => x.userId === userId && !x.end);
    if (e) e.end = localStamp();
  });

export const confirmPresence = (entryId) =>
  mutate((db) => {
    const e = byId(db.timeEntries, entryId);
    if (e) e.presence = [...(e.presence || []), localStamp()];
  });

export const setEntriesApproved = (ids, approved = true) =>
  mutate((db) => {
    db.timeEntries.forEach((e) => {
      if (ids.includes(e.id) && e.end) e.approved = approved;
    });
  });

export const saveTimeEntry = (entry) =>
  mutate((db) => {
    const existing = entry.id && byId(db.timeEntries, entry.id);
    if (existing) Object.assign(existing, entry);
    else db.timeEntries.push({ approved: false, presence: [], source: "manual", ...entry, id: uid("te") });
  });

// ── purchasing ────────────────────────────────────────────────────────────
/** FGP PO → the contractor's assigned distributor at their price level; unrouted contractors go to FGP Corporate. */
export function submitFgpOrder({ companyId, jobId = null, lines, source = "calculator", notes = "" }) {
  let id = null;
  mutate((db) => {
    const company = byId(db.companies, companyId);
    const dist = company.distributorId ? byId(db.distributors, company.distributorId) : null;
    id = uid("po");
    const total = Math.round(lines.reduce((s, l) => s + (Number(l.lineCost) || 0), 0) * 100) / 100;
    db.orders.unshift({
      id, number: nextNumber(company, "po", "PO"), kind: "fgp", companyId, distributorId: dist?.id || null, vendorId: null, jobId, source, notes,
      status: dist ? "submitted" : "routing_review", total, lines, customerClass: company.customerClass, filledAmount: null, filledAt: null,
      submittedAt: now(), acceptedAt: null, posPushed: false, history: [{ at: now(), status: dist ? "submitted" : "routing_review" }],
    });
    const delivery = dist ? { email: "email", pos: "POS push", both: "email + POS push" }[dist.poDelivery] : null;
    queue(db, dist ? (dist.poDelivery === "email" ? "Email" : "Distributor POS") : "Email", "po.submitted", db.orders[0].number, dist ? `${dist.name} — ${delivery}` : "No territory — sent to FGP Corporate queue");
  });
  return id;
}

export function saveVendorOrder({ companyId, vendorId, jobId = null, lines, notes = "", status = "draft" }) {
  let id = null;
  mutate((db) => {
    const company = byId(db.companies, companyId);
    id = uid("vpo");
    const total = Math.round(lines.reduce((s, l) => s + (Number(l.lineCost) || 0), 0) * 100) / 100;
    db.orders.unshift({ id, number: nextNumber(company, "po", "VPO"), kind: "vendor", companyId, distributorId: null, vendorId, jobId, source: "manual", notes, status, total, lines, customerClass: null, submittedAt: now(), history: [] });
    if (status === "sent") queue(db, "Email", "vendor_po.sent", db.orders[0].number, `PDF to ${byId(db.vendors, vendorId)?.email || "vendor"}`);
  });
  return id;
}

export const markVendorOrderSent = (orderId) =>
  mutate((db) => {
    const o = byId(db.orders, orderId);
    o.status = "sent";
    queue(db, "Email", "vendor_po.sent", o.number, `PDF to ${byId(db.vendors, o.vendorId)?.email || "vendor"}`);
  });

export function saveVendor(companyId, v) {
  let id = v.id;
  mutate((db) => {
    const existing = id && byId(db.vendors, id);
    if (existing) Object.assign(existing, v);
    else {
      id = uid("v");
      db.vendors.push({ ...v, id, companyId });
    }
  });
  return id;
}

// ── distributor ───────────────────────────────────────────────────────────
export const setOrderStatus = (orderId, status, extra = {}) =>
  mutate((db) => {
    const o = byId(db.orders, orderId);
    o.status = status;
    if (status === "accepted") o.acceptedAt = now();
    if (status === "filled") {
      o.filledAt = now();
      o.filledAmount = Number(extra.filledAmount ?? o.total) || 0;
      const c = byId(db.companies, o.companyId);
      if (c) c.lastFgpPurchaseAt = now();
    }
    if (extra.notes !== undefined) o.notes = extra.notes;
    o.history = [...(o.history || []), { at: now(), status }];
  });

export const assignOrderDistributor = (orderId, distributorId) =>
  mutate((db) => {
    const o = byId(db.orders, orderId);
    o.distributorId = distributorId;
    o.status = "submitted";
    o.history = [...(o.history || []), { at: now(), status: "submitted", note: "Assigned by FGP Corporate" }];
  });

export const setContractorLevel = (companyId, levelId) => mutate((db) => void (byId(db.companies, companyId).priceLevelId = levelId));

export const updateDistributor = (distId, patch) => mutate((db) => void Object.assign(byId(db.distributors, distId), patch));

export const savePriceList = (distId, prices, posSkus, { replace = false } = {}) =>
  mutate((db) => {
    const d = byId(db.distributors, distId);
    d.priceList = replace ? prices : { ...d.priceList, ...prices };
    d.posSkus = replace ? posSkus : { ...d.posSkus, ...posSkus };
    d.priceListUpdatedAt = now();
  });

export const savePriceLevels = (distId, levels) => mutate((db) => void (byId(db.distributors, distId).priceLevels = levels.length ? levels : DEFAULT_PRICE_LEVELS));

// ── corporate ─────────────────────────────────────────────────────────────
export const overrideCompanyRouting = (companyId, distributorId, userId) =>
  mutate((db) => {
    const c = byId(db.companies, companyId);
    c.distributorId = distributorId;
    c.routing = { ...c.routing, status: "assigned", overriddenBy: userId, overriddenAt: now(), reason: "Assigned by FGP Corporate" };
    if (c.status === "pending") c.status = "active";
    db.orders.forEach((o) => {
      if (o.companyId === companyId && o.status === "routing_review") {
        o.distributorId = distributorId;
        o.status = "submitted";
      }
    });
  });

export const setCompanyFlags = (companyId, patch) => mutate((db) => void Object.assign(byId(db.companies, companyId), patch));

export const reviewSystem = (systemId, decision, userId, notes = "") =>
  mutate((db) => {
    const s = byId(db.systemsLibrary, systemId);
    s.status = decision === "publish" ? "published" : decision === "reject" ? "rejected" : "review";
    s.reviewedBy = userId;
    s.reviewNotes = notes;
    if (decision === "publish") s.publishedAt = now();
  });

export const updateSystem = (systemId, patch) => mutate((db) => void Object.assign(byId(db.systemsLibrary, systemId), patch));

export const importSystems = (rows, userId, source) =>
  mutate((db) => {
    rows.forEach((r) => db.systemsLibrary.push({ scope: "fgp", companyId: null, warnings: [], ...r, id: uid("IMP"), status: "review", source, submittedBy: userId, reviewedBy: null, publishedAt: null }));
  });

export const saveCustomSystem = (companyId, system, userId) =>
  mutate((db) => {
    db.systemsLibrary.push({ warnings: [], priceRange: "", ...system, id: uid("CUS"), scope: "company", companyId, status: "custom", source: "Contractor custom system", submittedBy: userId });
  });

export const setMembershipPricing = (pricing) => mutate((db) => void (db.corporate.membershipPricing = { ...db.corporate.membershipPricing, ...pricing }));

export const setLeadStatus = (leadId, status, userId) =>
  mutate((db) => {
    const l = byId(db.leads, leadId);
    l.status = status;
    l.history = [...(l.history || []), { at: now(), status, by: userId }];
  });

export const assignLead = (leadId, companyId, userId) =>
  mutate((db) => {
    const l = byId(db.leads, leadId);
    l.assignedCompanyId = companyId;
    l.routing = { ...l.routing, status: "assigned", overriddenBy: userId, overriddenAt: now(), reason: "Assigned by FGP Corporate" };
    l.history = [...(l.history || []), { at: now(), status: "assigned", by: userId }];
    queue(db, "GHL", "lead.assigned", l.name, `Routed to ${byId(db.companies, companyId)?.name}`);
  });

export function addLead({ name, phone, email, zip, geo, project, sf, source = "fgp-site" }) {
  mutate((db) => {
    const sites = db.companies.filter((c) => c.certified && c.status === "active");
    const r = routePoint(geo, sites, { radiusMiles: db.corporate.territoryRadiusMiles });
    db.leads.unshift({
      id: uid("ld"), name, phone, email, zip, project, sf: Number(sf) || null, source, status: "new", quoteId: null, createdAt: now(), history: [],
      place: geo?.place || "", lat: geo?.lat ?? null, lng: geo?.lng ?? null,
      routing: { status: r.status, reason: r.reason, miles: r.miles, candidates: r.candidates, overriddenBy: null },
      assignedCompanyId: r.status === "assigned" ? r.siteId : null,
    });
    queue(db, "GHL", "lead.created", name, r.status === "assigned" ? `Routed to ${byId(db.companies, r.siteId)?.name}` : "FGP Corporate routing queue");
  });
}
