import { useState } from "react";
import { SYSTEMS } from "../../../systems.js";
import { hasFeature } from "../../config/access.js";
import { actualsRollup, lastNWeeks, weekKpis } from "../../lib/kpis.js";
import { downloadText, toCsv } from "../../lib/csv.js";
import { todayIso, weekStart } from "../../lib/schedule.js";
import { companyUsers, crewCandidates, settingsOf } from "../../store/selectors.js";
import { Bar, Empty, Kpi, Locked, PageHead, Tabs, fmtDate, money, num, pct } from "../../ui/kit.jsx";

export default function ReportsPage({ db, user, company }) {
  const settings = settingsOf(company);
  const isSales = user.role === "sales";
  const [tab, setTab] = useState(isSales ? "sales" : "weekly");
  const jobs = db.jobs.filter((j) => j.companyId === company.id);
  const quotes = db.quotes.filter((q) => q.companyId === company.id);

  return (
    <div className="v1-page">
      <PageHead title={isSales ? "My pipeline" : "Reports & KPIs"} sub={isSales ? "Quotes, close rate, and commission." : "Weekly targets per crew and tech, per-job KPI records, and the salesperson view."} />
      {!isSales && (
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: "weekly", label: "Weekly targets" },
          { id: "jobs", label: "Job KPI records" },
          { id: "sales", label: "Salespeople" },
        ]} />
      )}
      {tab === "weekly" && <Weekly db={db} company={company} settings={settings} jobs={jobs} quotes={quotes} />}
      {tab === "jobs" && (hasFeature(company.membership, "productionAnalyzer") ? <JobRecords db={db} settings={settings} jobs={jobs} quotes={quotes} /> : <Locked tier="gold" feature="Production planning analyzer" />)}
      {tab === "sales" && <Sales db={db} company={company} quotes={quotes} onlyUserId={isSales ? user.id : null} />}
    </div>
  );
}

function Weekly({ db, company, settings, jobs, quotes }) {
  const wk = weekStart(todayIso());
  const weeks = lastNWeeks(wk, 6).concat([addWeek(wk, 1), addWeek(wk, 2)]);
  const techs = crewCandidates(db, company.id).filter((u) => u.role === "tech");
  const perTechTarget = Math.round(settings.weeklyTargets.sf / Math.max(1, techs.length));
  return (
    <div className="stack">
      <div className="card">
        <div className="card-head"><div><h3>Crew — ft², revenue, profit vs weekly target</h3><p>Targets: {num(settings.weeklyTargets.sf)} ft² · {money(settings.weeklyTargets.revenue)} · {money(settings.weeklyTargets.profit)} profit after overhead (quoted). Edit in Settings.</p></div></div>
        <table className="tbl">
          <thead><tr><th>Week of</th><th className="num">Jobs</th><th className="num">ft²</th><th style={{ width: 140 }} /><th className="num">Revenue</th><th style={{ width: 140 }} /><th className="num">Profit</th><th style={{ width: 140 }} /></tr></thead>
          <tbody>
            {weeks.map((w) => {
              const k = weekKpis({ jobs, quotes, weekStartIso: w, settings });
              return (
                <tr key={w} style={w === wk ? { background: "#f1f4fa" } : undefined}>
                  <td className="strong">{fmtDate(w)}{w === wk ? " (this week)" : w > wk ? " (booked)" : ""}</td>
                  <td className="num">{k.jobs}</td>
                  <td className="num">{num(k.sf)}</td>
                  <td><Bar pct={k.pct.sf} /><span className="tiny muted">{k.pct.sf}%</span></td>
                  <td className="num">{money(k.revenue)}</td>
                  <td><Bar pct={k.pct.revenue} tone="gold" /><span className="tiny muted">{k.pct.revenue}%</span></td>
                  <td className="num">{money(k.profit)}</td>
                  <td><Bar pct={k.pct.profit} tone="red" /><span className="tiny muted">{k.pct.profit}%</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card">
        <div className="card-head"><div><h3>Per tech — this week</h3><p>Target share {num(perTechTarget)} ft² each.</p></div></div>
        <div className="grid g3">
          {techs.map((t) => {
            const k = weekKpis({ jobs, quotes, weekStartIso: wk, settings: { ...settings, weeklyTargets: { ...settings.weeklyTargets, sf: perTechTarget } }, techId: t.id });
            return <Kpi key={t.id} label={t.name} value={`${num(k.sf)} ft²`} sub={`${k.pct.sf}% of ${num(perTechTarget)} · ${k.jobs} job${k.jobs === 1 ? "" : "s"}`} />;
          })}
        </div>
      </div>
    </div>
  );
}

function addWeek(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + 7 * n);
  return d.toISOString().slice(0, 10);
}

function JobRecords({ db, settings, jobs, quotes }) {
  const done = jobs.filter((j) => j.status === "complete" || j.actuals);
  const rows = done.map((j) => {
    const r = actualsRollup(j, { timeEntries: db.timeEntries, users: db.users, settings });
    const q = quotes.find((x) => x.id === j.quoteId);
    return { j, r, quotedProfitPct: q?.totalsSnapshot?.profitPct ?? null };
  });
  const exportCsv = () =>
    downloadText(
      "job_kpis.csv",
      toCsv(
        ["job", "system", "sf", "revenue", "quoted_profit_pct", "actual_materials", "quoted_materials", "ancillary_pct", "base_sf_per_gal", "flake_sf_per_lb", "hours", "quoted_hours", "sf_per_hour", "margin_pct", "labor_included"],
        rows.map(({ j, r, quotedProfitPct }) => [j.number, j.systemKey, j.sf, j.revenue, quotedProfitPct, r?.materials, r?.quotedMaterials, r?.ancillaryPct, r?.coverage.basecoat, r?.coverage.flake, r?.hours, r?.quotedHours, r?.sfPerHour, r?.marginPct, r?.hasLabor ? "yes" : "no"])
      )
    );
  return (
    <div className="card">
      <div className="card-head"><div><h3>Per-job KPI record</h3><p>From owner-entered actuals and the time clock. Margin says "labor not included" until hours exist.</p></div><button className="btn sm ghost" type="button" onClick={exportCsv} disabled={!rows.length}>Export CSV</button></div>
      {rows.length ? (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Job</th><th>System</th><th className="num">ft²</th><th className="num">Revenue</th><th className="num">Quoted %</th><th className="num">Materials act / quote</th><th className="num">Ancillary %</th><th className="num">Coverage</th><th className="num">Hours act / quote</th><th className="num">ft²/hr</th><th className="num">Margin</th></tr></thead>
            <tbody>
              {rows.map(({ j, r, quotedProfitPct }) => (
                <tr key={j.id}>
                  <td className="strong">{j.number}<div className="tiny muted">{j.title}</div></td>
                  <td className="small">{SYSTEMS[j.systemKey]?.label}</td>
                  <td className="num">{num(j.sf)}</td>
                  <td className="num">{money(j.revenue)}</td>
                  <td className="num">{quotedProfitPct != null ? pct(quotedProfitPct) : "—"}</td>
                  <td className="num">{r ? `${money(r.materials)} / ${money(r.quotedMaterials)}` : <span className="muted">no actuals</span>}</td>
                  <td className="num">{r ? pct(r.ancillaryPct) : "—"}</td>
                  <td className="num small">{r ? `${r.coverage.basecoat ?? "—"} ft²/gal · ${r.coverage.flake ?? "—"} ft²/lb` : "—"}</td>
                  <td className="num">{r ? `${num(r.hours, 1)} / ${num(r.quotedHours)}` : "—"}</td>
                  <td className="num">{r?.sfPerHour ?? "—"}</td>
                  <td className="num strong">{r ? `${pct(r.marginPct)}${r.hasLabor ? "" : " · labor not included"}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>No completed jobs with actuals yet.</Empty>}
    </div>
  );
}

function Sales({ db, company, quotes, onlyUserId }) {
  const people = companyUsers(db, company.id).filter((u) => (u.role === "sales" || u.role === "owner") && (!onlyUserId || u.id === onlyUserId));
  return (
    <div className="card">
      <div className="card-head"><div><h3>Salesperson view</h3><p>Commission is calculated on accepted quotes at the rate on each quote.</p></div></div>
      <table className="tbl">
        <thead><tr><th>Salesperson</th><th className="num">Quotes</th><th className="num">Open pipeline</th><th className="num">Won</th><th className="num">Won revenue</th><th className="num">Close rate</th><th className="num">Avg ticket</th><th className="num">Commission</th><th className="num">Red quotes</th></tr></thead>
        <tbody>
          {people.map((u) => {
            const mine = quotes.filter((q) => q.salespersonId === u.id);
            const won = mine.filter((q) => q.status === "accepted");
            const decided = mine.filter((q) => ["accepted", "declined"].includes(q.status));
            const open = mine.filter((q) => ["draft", "pending_approval", "approved", "sent"].includes(q.status));
            const wonRev = won.reduce((s, q) => s + (q.totalsSnapshot?.revenue || 0), 0);
            return (
              <tr key={u.id}>
                <td className="strong">{u.name}</td>
                <td className="num">{mine.length}</td>
                <td className="num">{money(open.reduce((s, q) => s + (q.totalsSnapshot?.total || 0), 0))}</td>
                <td className="num">{won.length}</td>
                <td className="num">{money(wonRev)}</td>
                <td className="num">{decided.length ? `${Math.round((won.length / decided.length) * 100)}%` : "—"}</td>
                <td className="num">{won.length ? money(wonRev / won.length) : "—"}</td>
                <td className="num strong">{money(won.reduce((s, q) => s + (q.totalsSnapshot?.commission || 0), 0))}</td>
                <td className="num">{mine.filter((q) => q.approval).length}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
