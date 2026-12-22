/**
 * Memberships (contractor side) and contractor roles.
 * UI gating only in the pilot — the API must enforce the same rules (see HANDOFF.md).
 */

export const MEMBERSHIPS = {
  bronze: {
    id: "bronze",
    label: "Bronze",
    defaultPrice: 0,
    blurb: "Simple job-cost pricing, job cards, and the basic quote flow.",
    features: ["Questionnaire quote on all 8 Floorguard systems", "Job cards", "FGP material orders", "Go/no-go for salespeople"],
  },
  silver: {
    id: "silver",
    label: "Silver",
    defaultPrice: 149,
    blurb: "Full estimator, branded estimates, manual quote and POs, custom systems, website + automations.",
    features: [
      "Everything in Bronze",
      "Branded estimates (PDF/JPG)",
      "Manual quote path",
      "Manual FGP POs + other-vendor POs",
      "Custom systems",
      "Own website + automations, hosting included (pending FGP agreement)",
    ],
  },
  gold: {
    id: "gold",
    label: "Gold",
    defaultPrice: null,
    blurb: "Dispatching, calendar, time clock, and the production planning analyzer.",
    features: ["Everything in Silver", "Dispatch board", "Crew calendar + scheduling assistant", "Time clock + payroll CSV", "Job actuals + production analyzer"],
  },
};

export const MEMBERSHIP_ORDER = ["bronze", "silver", "gold"];

/** Minimum membership per feature. */
export const FEATURE_TIER = {
  questionnaireQuote: "bronze",
  jobCards: "bronze",
  fgpOrder: "bronze",
  brandedEstimate: "silver",
  manualQuote: "silver",
  manualPo: "silver",
  vendorPo: "silver",
  customSystems: "silver",
  dispatch: "gold",
  calendar: "gold",
  timeClock: "gold",
  actuals: "gold",
  productionAnalyzer: "gold",
};

export function hasFeature(membership, feature) {
  const need = FEATURE_TIER[feature] || "bronze";
  return MEMBERSHIP_ORDER.indexOf(membership || "bronze") >= MEMBERSHIP_ORDER.indexOf(need);
}

export const ROLES = {
  owner: { id: "owner", label: "Owner / admin" },
  sales: { id: "sales", label: "Salesperson" },
  dispatcher: { id: "dispatcher", label: "Dispatcher / lead" },
  tech: { id: "tech", label: "Tech" },
};

/** What each contractor role may do or see. */
const ROLE_CAN = {
  owner: ["*"],
  sales: ["quotes", "quotes.create", "customers", "leads", "commission.own"],
  dispatcher: ["jobs", "jobs.assign", "calendar", "actuals.review", "customers", "time.review"],
  tech: ["jobs.mine", "calendar.mine", "timeclock"],
};

export function can(role, action) {
  const list = ROLE_CAN[role] || [];
  return list.includes("*") || list.includes(action);
}

/** Roles that may see any dollar figure (prices, costs). Techs never do. */
export function seesPrices(role) {
  return role === "owner" || role === "sales";
}

/** Roles that may see cost, overhead, and margin. Salespeople get go/no-go only. */
export function seesMargin(role) {
  return role === "owner";
}
