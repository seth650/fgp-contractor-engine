import { SYSTEMS } from "../../../systems.js";
import { seesMargin } from "../../config/access.js";
import { weekKpis } from "../../lib/kpis.js";
import { todayIso, weekStart } from "../../lib/schedule.js";
import { customerName, distributorFor, settingsOf, userName } from "../../store/selectors.js";
import { go } from "../../router.js";
import { Bar, Empty, Kpi, PageHead, Status, fmtDate, money, num, pct } from "../../ui/kit.jsx";

export default function Dashboard({ db, user, company }) {
  const settings = settingsOf(company);
  const today = todayIso();
  const wk = weekStart(today);
  const jobs = db.jobs.filter((j) => j.companyId === company.id);
  const quotes = db.quotes.filter((q) => q.companyId === company.id);
  const k = weekKpis({ jobs, quotes, weekStartIso: wk, settings });
  const owner = seesMargin(user.role);
  const dist = distributorFor(db, company);

  if (user.role === "sales") {
    const mine = quotes.filter((q) => q.salespersonId === user.id);
    const open = mine.filter((q) => ["draft", "pending_approval", "approved", "sent"].includes(q.status));
    const won = mine.filter((q) => q.status === "accepted");
    const commission = won.reduce((s, q) => s + (q.totalsSnapshot?.commission || 0), 0);
    const leads = db.leads.filter((l) => l.assignedCompanyId === company.id && ["new", "contacted"].includes(l.status));
    const closeRate = mine.filter((q) => ["accepted", "declined"].includes(q.status)).length ? Math.round((won.length / mine.filter((q) => ["accepted", "declined"].includes(q.status)).length) * 100) : 0;
    return (
      <div className="v1-page">
        <PageHead title={`Hi ${user.name.split(" ")[0]}`} sub="Your pipeline, leads, and commission.">
          <button className="btn" type="button" onClick={() => go("/c/quotes/new")}>New quote</button>
        </PageHead>
        <div className="grid g4">
          <Kpi tone="accent" label="Open pipeline" value={money(open.reduce((s, q) => s + (q.totalsSnapshot?.total || 0), 0))} sub={`${open.length} quotes`} />
          <Kpi tone="blue" label="Won" value={money(won.reduce((s, q) => s + (q.totalsSnapshot?.revenue || 0), 0))} sub={`${won.length} jobs`} />
          <Kpi label="My commission" value={money(commission)} sub="On accepted quotes" />
          <Kpi label="Close rate" value={`${closeRate}%`} sub="Accepted ÷ decided" />
        </div>
        <div className="grid g2" style={{ marginTop: 16 }}>
          <div className="card">
            <div className="card-head"><h3>Leads to work</h3><a href="#/c/leads" className="btn link">All leads</a></div>
            {leads.length ? leads.map((l) => (
              <div key={l.id} className="list-item">
                <div style={{ flex: 1 }}><div className="strong">{l.name}</div><div className="small muted">{l.project} · {l.place}</div></div>
                <Status value={l.status} />
                <button className="btn sm" type="button" onClick={() => go(`/c/quotes/new?lead=${l.id}`)}>Quote</button>
              </div>
            )) : <Empty>No open leads.</Empty>}
          </div>
          <div className="card">
            <div className="card-head"><h3>My open quotes</h3><a href="#/c/quotes" className="btn link">All quotes</a></div>
            {open.length ? open.map((q) => (
              <div key={q.id} className="list-item click" style={{ cursor: "pointer" }} onClick={() => go(`/c/quotes/${q.id}`)}>
                <div style={{ flex: 1 }}><div className="strong">{customerName(db, q.customerId)}</div><div className="small muted">{q.number} · {q.title}</div></div>
                <span className="strong">{money(q.totalsSnapshot?.total)}</span>
                <Status value={q.status} />
              </div>
            )) : <Empty>No open quotes.</Empty>}
          </div>
        </div>
      </div>
    );
  }

  const upcoming = jobs
    .filter((j) => (j.days || []).some((d) => d.date >= today) && j.status !== "complete")
    .sort((a, b) => (a.days[0]?.date || "").localeCompare(b.days[0]?.date || ""))
    .slice(0, 6);
  const unscheduled = jobs.filter((j) => j.status === "unscheduled");
  const approvals = quotes.filter((q) => q.status === "pending_approval");
  const openPos = db.orders.filter((o) => o.companyId === company.id && o.kind === "fgp" && !["filled", "cancelled"].includes(o.status));
  const toApprove = db.timeEntries.filter((e) => e.companyId === company.id && e.end && !e.approved).length;
  const newLeads = db.leads.filter((l) => l.assignedCompanyId === company.id && l.status === "new").length;

  return (
    <div className="v1-page">
      <PageHead title={company.name} sub={`Week of ${fmtDate(wk)} · ${dist ? `Supplied by ${dist.name}` : "Distributor pending FGP routing"}`}>
        {owner && <button className="btn ghost" type="button" onClick={() => go("/c/purchasing")}>Order materials</button>}
        {["owner"].includes(user.role) && <button className="btn" type="button" onClick={() => go("/c/quotes/new")}>New quote</button>}
      </PageHead>

      {settings.overhead.mode === "placeholder" && owner && (
        <div className="notice warn" style={{ marginBottom: 16 }}>Overhead is still a placeholder (${settings.overhead.placeholderPerHour}/labor hr). <a href="#/c/settings">Set your real overhead</a> so profit after overhead is accurate.</div>
      )}

      <div className="grid g3">
        <TargetCard label="Scheduled ft² this week" value={num(k.sf)} target={num(k.targets.sf)} p={k.pct.sf} />
        <TargetCard label="Revenue this week" value={money(k.revenue)} target={money(k.targets.revenue)} p={k.pct.revenue} hide={!owner} />
        <TargetCard label="Profit after overhead (quoted)" value={money(k.profit)} target={money(k.targets.profit)} p={k.pct.profit} hide={!owner} />
      </div>

      <div className="grid g4" style={{ marginTop: 16 }}>
        {owner && <Kpi label="Needs your OK" value={approvals.length} sub="Red quotes from sales" tone={approvals.length ? "accent" : ""} />}
        <Kpi label="Unscheduled jobs" value={unscheduled.length} sub="Accepted, not on calendar" tone={unscheduled.length ? "accent" : ""} />
        <Kpi label="Hours to approve" value={toApprove} sub="Time clock entries" />
        {owner ? <Kpi label="Open FGP orders" value={openPos.length} sub={money(openPos.reduce((s, o) => s + o.total, 0))} /> : <Kpi label="New leads" value={newLeads} sub="Assigned by FGP" />}
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="card-head"><h3>Coming up</h3><a href="#/c/calendar" className="btn link">Calendar</a></div>
          {upcoming.length ? upcoming.map((j) => (
            <div key={j.id} className="list-item" style={{ cursor: "pointer" }} onClick={() => go(`/c/jobs/${j.id}`)}>
              <div style={{ width: 56 }} className="small strong">{fmtDate(j.days[0]?.date, { weekday: "short", month: "numeric", day: "numeric" })}</div>
              <div style={{ flex: 1 }}><div className="strong">{j.title}</div><div className="small muted">{SYSTEMS[j.systemKey]?.label} · {num(j.sf)} ft² · {j.days.length} day{j.days.length === 1 ? "" : "s"} · {[...new Set(j.days.flatMap((d) => d.techIds))].map((t) => userName(db, t).split(" ")[0]).join(", ")}</div></div>
              <Status value={j.status} />
            </div>
          )) : <Empty>Nothing scheduled.</Empty>}
        </div>
        <div className="stack">
          {owner && approvals.length > 0 && (
            <div className="card">
              <div className="card-head"><h3>Quotes waiting on you</h3></div>
              {approvals.map((q) => (
                <div key={q.id} className="list-item" style={{ cursor: "pointer" }} onClick={() => go(`/c/quotes/${q.id}`)}>
                  <div style={{ flex: 1 }}><div className="strong">{customerName(db, q.customerId)} — {money(q.totalsSnapshot?.total)}</div><div className="small muted">{userName(db, q.salespersonId)}: "{q.approval?.reason}"</div></div>
                  <span className="pill bad">{pct(q.totalsSnapshot?.profitPct)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="card">
            <div className="card-head"><h3>Needs scheduling</h3><a href="#/c/jobs" className="btn link">All jobs</a></div>
            {unscheduled.length ? unscheduled.map((j) => (
              <div key={j.id} className="list-item">
                <div style={{ flex: 1 }}><div className="strong">{j.title}</div><div className="small muted">{j.scheduledDays} days · crew of {j.crewSize}{j.gapDays ? ` · ${j.gapDays}-day recoat gap` : ""}</div></div>
                <button className="btn sm blue" type="button" onClick={() => go(`/c/jobs/${j.id}`)}>Schedule</button>
              </div>
            )) : <Empty>Everything accepted is on the calendar.</Empty>}
          </div>
        </div>
      </div>
    </div>
  );
}

function TargetCard({ label, value, target, p, hide }) {
  if (hide) return <div className="kpi"><div className="lbl">{label}</div><div className="val muted">—</div><div className="sub">Owner only</div></div>;
  return (
    <div className="kpi blue">
      <div className="lbl">{label}</div>
      <div className="row between"><div className="val">{value}</div><div className="strong" style={{ color: p >= 100 ? "var(--ok)" : p >= 70 ? "var(--mid)" : "var(--bad)" }}>{p}%</div></div>
      <div style={{ margin: "8px 0 4px" }}><Bar pct={p} tone={p >= 100 ? "" : "red"} /></div>
      <div className="sub">Weekly target {target}</div>
    </div>
  );
}
