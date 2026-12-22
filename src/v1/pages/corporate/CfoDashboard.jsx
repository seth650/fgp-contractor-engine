import "../../../App.css";
import ReportingDashboard from "../../../ReportingDashboard.jsx";
import { monthKey, monthlyReport } from "../../lib/revshare.js";
import { Kpi, money, money2 } from "../../ui/kit.jsx";

export default function CfoDashboard({ db }) {
  const month = monthKey(new Date().toISOString());
  const rs = monthlyReport({ orders: db.orders, contractors: db.companies, distributors: db.distributors, month });
  const open = db.orders.filter((o) => o.kind === "fgp" && ["submitted", "accepted", "staged"].includes(o.status));
  const active = db.companies.filter((c) => c.status === "active").length;
  return (
    <div className="v1-page" style={{ maxWidth: 1400 }}>
      <div className="small strong" style={{ marginBottom: 8, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--muted)" }}>Live from the ECOS pilot</div>
      <div className="grid g4" style={{ marginBottom: 20 }}>
        <Kpi tone="accent" label="Rev share owed (month)" value={money2(rs.totals.share)} sub={`${rs.totals.orders} filled orders · ${money(rs.totals.filled)}`} />
        <Kpi tone="blue" label="Open ECOS POs" value={open.length} sub={money(open.reduce((s, o) => s + o.total, 0))} />
        <Kpi label="Active contractors" value={active} sub={`${db.companies.length - active} pending`} />
        <Kpi label="Leads this month" value={db.leads.filter((l) => monthKey(l.createdAt) === month).length} sub={`${db.leads.filter((l) => l.status === "won").length} won all-time`} />
      </div>
      <div className="legacy-calc">
        <ReportingDashboard view="network" />
      </div>
    </div>
  );
}
