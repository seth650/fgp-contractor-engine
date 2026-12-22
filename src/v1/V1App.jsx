import { lazy, Suspense, useEffect, useState } from "react";
import "./v1.css";
import { resetDemo, useDb } from "./store/db.js";
import { login, logout } from "./store/actions.js";
import { companyOf, currentUser } from "./store/selectors.js";
import { go, useRoute } from "./router.js";
import { hasFeature, MEMBERSHIPS, ROLES } from "./config/access.js";
import { Avatar, PoweredByEcos } from "./ui/kit.jsx";
import Login from "./pages/Login.jsx";

const LegacyPitch = lazy(() => import("../App.jsx"));
const ContractorPortal = lazy(() => import("./pages/contractor/ContractorPortal.jsx"));
const TechPortal = lazy(() => import("./pages/tech/TechPortal.jsx"));
const DistributorPortal = lazy(() => import("./pages/distributor/DistributorPortal.jsx"));
const CorporatePortal = lazy(() => import("./pages/corporate/CorporatePortal.jsx"));

/** Navigation per login type / role. `feature` = minimum membership (shown locked, not hidden). */
export function navFor(user, company, db) {
  if (user.kind === "distributor") {
    const open = db.orders.filter((o) => o.distributorId === user.distributorId && ["submitted", "accepted", "staged"].includes(o.status)).length;
    return [
      { group: "Distributor" },
      { to: "/d/orders", label: "Purchase orders", count: open },
      { to: "/d/contractors", label: "Contractors & levels" },
      { to: "/d/prices", label: "Price list" },
      { to: "/d/settings", label: "PO delivery & referral" },
    ];
  }
  if (user.kind === "corporate") {
    const queue = db.companies.filter((c) => c.routing?.status === "review" && !c.distributorId).length + db.leads.filter((l) => !l.assignedCompanyId).length + db.orders.filter((o) => o.status === "routing_review").length;
    const review = db.systemsLibrary.filter((s) => s.status === "review").length;
    return [
      { group: "FGP Corporate" },
      { to: "/f/dashboard", label: "CFO dashboard" },
      { to: "/f/revshare", label: "Revenue share" },
      { to: "/f/routing", label: "Routing queue", count: queue },
      { to: "/f/contractors", label: "Contractors" },
      { to: "/f/leads", label: "Leads" },
      { to: "/f/systems", label: "Systems library", count: review },
      { to: "/f/distributors", label: "Distributors" },
      { to: "/f/memberships", label: "Memberships" },
      { to: "/f/outbox", label: "Integration outbox" },
    ];
  }
  if (user.role === "tech") {
    return [
      { group: "My work" },
      { to: "/t/today", label: "My jobs" },
      { to: "/t/clock", label: "Time clock", feature: "timeClock" },
    ];
  }
  const r = user.role;
  const pending = db.quotes.filter((q) => q.companyId === company.id && q.status === "pending_approval").length;
  const items = [
    { group: "Sell" },
    ["owner", "sales", "dispatcher"].includes(r) && { to: "/c/dashboard", label: "Dashboard" },
    ["owner", "sales"].includes(r) && { to: "/c/quotes", label: "Quotes", count: r === "owner" ? pending : 0 },
    ["owner", "sales"].includes(r) && { to: "/c/leads", label: "Leads" },
    ["owner", "sales", "dispatcher"].includes(r) && { to: "/c/customers", label: "Customers" },
    { group: "Produce" },
    ["owner", "dispatcher"].includes(r) && { to: "/c/jobs", label: "Jobs" },
    ["owner", "dispatcher"].includes(r) && { to: "/c/calendar", label: "Calendar", feature: "calendar" },
    ["owner", "dispatcher"].includes(r) && { to: "/c/time", label: "Time & payroll", feature: "timeClock" },
    { group: "Buy" },
    ["owner"].includes(r) && { to: "/c/purchasing", label: "Purchasing" },
    ["owner"].includes(r) && { to: "/c/materials", label: "Materials calculator" },
    { group: "Run" },
    ["owner", "sales"].includes(r) && { to: "/c/reports", label: r === "sales" ? "My pipeline" : "Reports & KPIs" },
    r === "owner" && { to: "/c/systems", label: "Systems library" },
    r === "owner" && { to: "/c/settings", label: "Settings" },
  ].filter(Boolean);
  return items.filter((it, i) => !it.group || (items[i + 1] && !items[i + 1].group));
}

export function homeFor(user) {
  if (!user) return "/login";
  if (user.kind === "distributor") return "/d/orders";
  if (user.kind === "corporate") return "/f/dashboard";
  if (user.role === "tech") return "/t/today";
  return "/c/dashboard";
}

export default function V1App() {
  const db = useDb();
  const route = useRoute();
  const user = currentUser(db);
  const company = companyOf(db, user);
  const [menuOpen, setMenuOpen] = useState(false);
  const top = route.parts[0];

  useEffect(() => setMenuOpen(false), [route.path]);

  useEffect(() => {
    if (top === "pitch") return;
    if (!user && top !== "login") go("/login" + (route.query.toString() ? `?${route.query}` : ""));
    else if (user && (!top || top === "login")) go(homeFor(user));
    else if (user) {
      const allowed = user.kind === "distributor" ? "d" : user.kind === "corporate" ? "f" : user.role === "tech" ? "t" : "c";
      if (top !== allowed) go(homeFor(user));
    }
  }, [top, user, route.query]);

  if (top === "pitch") {
    return (
      <Suspense fallback={null}>
        <LegacyPitch />
      </Suspense>
    );
  }
  if (!user) return <div className="v1"><Login /></div>;

  const nav = navFor(user, company, db);
  const membership = company?.membership || "bronze";
  const roleLabel = user.kind === "contractor" ? ROLES[user.role]?.label : user.kind === "distributor" ? "Distributor" : "FGP Corporate";
  const orgName = company?.name || db.distributors.find((d) => d.id === user.distributorId)?.name || "Floorguard Corporate";

  const Portal = user.kind === "distributor" ? DistributorPortal : user.kind === "corporate" ? CorporatePortal : user.role === "tech" ? TechPortal : ContractorPortal;

  return (
    <div className="v1">
      <div className="v1-mobile-bar no-print">
        <img src="/brand/fgp-logo-white.png" alt="Floorguard" />
        <button className="btn sm ghost" onClick={() => setMenuOpen((v) => !v)} type="button">Menu</button>
      </div>
      <div className="v1-shell">
        <aside className={`v1-side ${menuOpen ? "open" : ""}`}>
          <div className="v1-side-brand">
            <img src="/brand/fgp-logo-white.png" alt="Floorguard" />
            <div className="v1-side-co">
              <strong>{orgName}</strong>
              {roleLabel}
              {company && <> · <span style={{ color: "var(--fg-golden)" }}>{MEMBERSHIPS[membership].label}</span></>}
            </div>
          </div>
          <nav className="v1-nav">
            {nav.map((it, i) =>
              it.group ? (
                <div key={`g${i}`} className="v1-nav-group">{it.group}</div>
              ) : (
                <a key={it.to} href={`#${it.to}`} className={route.path.startsWith(it.to) ? "on" : ""}>
                  <span>{it.label}</span>
                  {it.feature && company && !hasFeature(membership, it.feature) ? (
                    <span className="lock">Gold</span>
                  ) : it.count ? (
                    <span className="count">{it.count}</span>
                  ) : null}
                </a>
              )
            )}
          </nav>
          <div className="v1-side-foot">
            <div className="who">
              <Avatar user={user} />
              <div style={{ minWidth: 0 }}>
                <div className="strong" style={{ fontSize: 13 }}>{user.name}</div>
                <button className="btn link" style={{ color: "#fff", opacity: 0.7, height: 20, padding: 0, fontSize: 10 }} onClick={() => { logout(); go("/login"); }} type="button">Sign out</button>
              </div>
            </div>
            <PoweredByEcos dark />
          </div>
        </aside>
        <main className="v1-main">
          <div className="v1-top no-print">
            <div className="crumbs">{orgName} · {roleLabel}</div>
            <div className="v1-top-right">
              <DemoSwitcher db={db} user={user} />
            </div>
          </div>
          <Suspense fallback={<div className="v1-page muted">Loading…</div>}>
            <Portal db={db} user={user} company={company} route={route} />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

/** Pilot-only: jump between demo accounts to walk the quote → job → PO → fill → rev-share loop. */
function DemoSwitcher({ db, user }) {
  return (
    <div className="row" style={{ gap: 6 }}>
      <span className="tiny muted">Demo as</span>
      <select
        value={user.id}
        style={{ height: 32, width: 230, fontSize: 12 }}
        onChange={(e) => {
          login(e.target.value);
          go("/");
        }}
      >
        {["contractor", "distributor", "corporate"].map((k) => (
          <optgroup key={k} label={k === "contractor" ? "Contractor" : k === "distributor" ? "Distributor" : "FGP Corporate"}>
            {db.users
              .filter((u) => u.kind === k && u.active !== false)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.kind === "contractor" ? ` — ${ROLES[u.role]?.label} (${db.companies.find((c) => c.id === u.companyId)?.name})` : ""}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <button className="btn sm ghost" type="button" onClick={() => window.confirm("Reset all demo data back to the seed?") && resetDemo()}>Reset demo</button>
      <a className="btn sm link" href="#/pitch">Pitch view</a>
    </div>
  );
}
