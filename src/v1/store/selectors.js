import { withDefaults } from "../lib/quoteEngine.js";

export const byId = (list, id) => (list || []).find((x) => x.id === id) || null;

export function currentUser(db) {
  return byId(db.users, db.session?.userId);
}

export function companyOf(db, user) {
  return user?.companyId ? byId(db.companies, user.companyId) : null;
}

export function settingsOf(company) {
  return withDefaults(company?.settings);
}

export function distributorFor(db, company) {
  return company?.distributorId ? byId(db.distributors, company.distributorId) : null;
}

/** Contractor material-cost context: assigned distributor's price list + the level that distributor set. */
export function priceCtxFor(db, company) {
  const dist = distributorFor(db, company);
  const levels = dist?.priceLevels || [];
  const level = levels.find((l) => l.id === company?.priceLevelId) || levels[0] || { id: "list", label: "List", discountPct: 0 };
  return { priceList: dist?.priceList || {}, level, distributor: dist };
}

export function companyUsers(db, companyId, { role, activeOnly = true } = {}) {
  return db.users.filter((u) => u.companyId === companyId && (!role || u.role === role) && (!activeOnly || u.active !== false));
}

export function techsOf(db, companyId) {
  return companyUsers(db, companyId, { role: "tech" });
}

export function crewCandidates(db, companyId) {
  return db.users.filter((u) => u.companyId === companyId && u.active !== false && (u.role === "tech" || u.role === "dispatcher"));
}

export function customerName(db, id) {
  return byId(db.customers, id)?.name || "—";
}

export function userName(db, id) {
  return byId(db.users, id)?.name || "—";
}

export function openEntryFor(db, userId) {
  return db.timeEntries.find((e) => e.userId === userId && !e.end) || null;
}
