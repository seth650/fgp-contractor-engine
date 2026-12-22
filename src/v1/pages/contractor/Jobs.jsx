import { useMemo, useState } from "react";
import { SYSTEMS } from "../../../systems.js";
import { hasFeature, seesMargin, seesPrices } from "../../config/access.js";
import { PHASES, actualsRollup, splitByRatio } from "../../lib/kpis.js";
import { busyMap, earliestStarts, findConflicts, gapViolations, todayIso, weekStart, weeklyLoad } from "../../lib/schedule.js";
import { repriceLines, round2 } from "../../lib/pricing.js";
import { entryHours } from "../../lib/payroll.js";
import { saveActuals, scheduleJob, setJobStatus, submitFgpOrder, updateJob } from "../../store/actions.js";
import { byId, crewCandidates, customerName, priceCtxFor, settingsOf, userName } from "../../store/selectors.js";
import { go } from "../../router.js";
import { Empty, Field, Kpi, NumberInput, PageHead, Status, Tabs, fmtDate, money, money2, num, pct } from "../../ui/kit.jsx";

const FLOW = ["scheduled", "en_route", "in_progress", "complete"];
const FLOW_LABEL = { scheduled: "Scheduled", en_route: "En route", in_progress: "In progress", complete: "Complete" };

export function JobsList({ db, user, company }) {
  const [tab, setTab] = useState("active");
  const jobs = db.jobs.filter((j) => j.companyId === company.id);
  const list = jobs.filter((j) => (tab === "active" ? j.status !== "complete" && j.status !== "cancelled" : tab === "done" ? j.status === "complete" : true));
  const money_ = seesPrices(user.role);
  return (
    <div className="v1-page">
      <PageHead title="Jobs" sub="Created when a quote is accepted. Assign techs, schedule, dispatch, and close out." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "active", label: `Active (${jobs.filter((j) => !["complete", "cancelled"].includes(j.status)).length})` }, { id: "done", label: "Complete" }, { id: "all", label: "All" }]} />
      <div className="card">
        {list.length ? (
          <table className="tbl">
            <thead><tr><th>Job</th><th>System</th><th className="num">ft²</th><th>Dates</th><th>Crew</th>{money_ && <th className="num">Revenue</th>}<th>Status</th></tr></thead>
            <tbody>
              {list.map((j) => (
                <tr key={j.id} className="click" onClick={() => go(`/c/jobs/${j.id}`)}>
                  <td className="strong">{j.number}<div className="small" style={{ fontWeight: 400 }}>{j.title}</div></td>
                  <td className="small">{SYSTEMS[j.systemKey]?.label}</td>
                  <td className="num">{num(j.sf)}</td>
                  <td className="small">{j.days.length ? `${fmtDate(j.days[0].date)}${j.days.length > 1 ? ` – ${fmtDate(j.days[j.days.length - 1].date)}` : ""}` : <span className="muted">—</span>}</td>
                  <td className="small">{[...new Set(j.days.flatMap((d) => d.techIds))].map((t) => userName(db, t).split(" ")[0]).join(", ") || "—"}</td>
                  {money_ && <td className="num">{money(j.revenue)}</td>}
                  <td><Status value={j.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No jobs.</Empty>}
      </div>
    </div>
  );
}

export function JobDetail({ db, user, company, id }) {
  const job = byId(db.jobs, id);
  const [tab, setTab] = useState("schedule");
  if (!job) return <div className="v1-page"><Empty>Job not found.</Empty></div>;
  const settings = settingsOf(company);
  const owner = seesMargin(user.role);
  const gold = hasFeature(company.membership, "dispatch");
  const quote = byId(db.quotes, job.quoteId);
  const roll = actualsRollup(job, { timeEntries: db.timeEntries, users: db.users, settings });
  const stIdx = FLOW.indexOf(job.status);

  return (
    <div className="v1-page">
      <div className="v1-page-head">
        <div>
          <div className="row">
            <a className="btn link" href="#/c/jobs" style={{ paddingLeft: 0 }}>← Jobs</a>
            <span className="small muted">{job.number}</span>
            <Status value={job.status} />
          </div>
          <h1 style={{ marginTop: 6 }}>{job.title}</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>{job.address} · {SYSTEMS[job.systemKey]?.label} · {num(job.sf)} ft² · {job.scheduledDays} scheduled day{job.scheduledDays === 1 ? "" : "s"}{job.gapDays ? ` · ${job.gapDays}-day recoat gap` : ""}</p>
        </div>
        <div className="row">
          {quote && seesPrices(user.role) && <a className="btn ghost sm" href={`#/c/quotes/${quote.id}`}>Quote {quote.number}</a>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row between">
          <div className="row" style={{ gap: 6 }}>
            {FLOW.map((s, i) => (
              <button key={s} type="button" className={`btn sm ${i <= stIdx ? "blue" : "ghost"}`} disabled={!gold && s !== "complete"} onClick={() => setJobStatus(job.id, s, user.id)}>
                {i + 1}. {FLOW_LABEL[s]}
              </button>
            ))}
          </div>
          <span className="tiny muted">{gold ? "Each status change queues a GHL text to the customer (stub)." : "Dispatch statuses are a Gold feature — Bronze/Silver can mark complete."}</span>
        </div>
      </div>

      <div className="grid g4" style={{ marginBottom: 16 }}>
        {owner && <Kpi label="Quoted revenue" value={money(job.revenue)} />}
        {owner && <Kpi label="Quoted cost" value={money(job.quotedCost)} sub="Direct + overhead" />}
        <Kpi label="Quoted labor hours" value={num(job.quotedLaborHours)} />
        <Kpi label="Clocked hours" value={num(db.timeEntries.filter((e) => e.jobId === job.id && e.end).reduce((s, e) => s + entryHours(e), 0), 1)} />
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[
        { id: "schedule", label: "Assign & schedule" },
        { id: "materials", label: "Ordering sheet" },
        { id: "actuals", label: "Actuals" },
        { id: "notes", label: "Job sheet notes" },
      ]} />

      {tab === "schedule" && (gold ? <Scheduler db={db} job={job} company={company} settings={settings} /> : <div className="notice">Crew calendar + scheduling assistant are Gold. Set a target start date in notes, or upgrade in Settings → Membership.</div>)}
      {tab === "materials" && <OrderingSheet db={db} job={job} company={company} user={user} />}
      {tab === "actuals" && (hasFeature(company.membership, "actuals") ? <Actuals job={job} user={user} roll={roll} owner={owner} canEdit={user.role === "owner"} /> : <div className="notice">Job actuals + production analyzer are a Gold feature.</div>)}
      {tab === "notes" && (
        <div className="card">
          <Field label="Notes the techs see on their job sheet (gate codes, pets, color choices)">
            <textarea value={job.notes} rows={5} onChange={(e) => updateJob(job.id, { notes: e.target.value })} />
          </Field>
          <div className="small muted" style={{ marginTop: 8 }}>Customer: {customerName(db, job.customerId)} · Techs never see prices.</div>
        </div>
      )}
    </div>
  );
}

function Scheduler({ db, job, company, settings }) {
  const pool = crewCandidates(db, company.id);
  const [crewSize, setCrewSize] = useState(job.crewSize || 2);
  const [poolIds, setPoolIds] = useState(pool.filter((u) => u.role === "tech").map((u) => u.id));
  const [from, setFrom] = useState(todayIso());
  const [plan, setPlan] = useState(job.days?.length ? job.days : []);
  const jobsHere = db.jobs.filter((j) => j.companyId === company.id);
  const busy = useMemo(() => busyMap(jobsHere, job.id), [jobsHere, job.id]);
  const options = useMemo(
    () => earliestStarts({ from, days: job.scheduledDays || 1, gapDays: job.gapDays || 0, crewSize, techIds: poolIds, busy, workdays: settings.workdays, count: 3 }),
    [from, job.scheduledDays, job.gapDays, crewSize, poolIds, busy, settings.workdays]
  );
  const names = Object.fromEntries(db.users.map((u) => [u.id, u.name]));
  const conflicts = findConflicts(plan, jobsHere, job.id, names);
  const gaps = gapViolations(plan, job.gapDays || 0);
  const wk = plan[0] ? weekStart(plan[0].date) : weekStart(todayIso());
  const projected = jobsHere.map((j) => (j.id === job.id ? { ...j, days: plan } : j));
  const load = weeklyLoad({ jobs: projected, weekStartIso: wk, targetSf: settings.weeklyTargets.sf });
  const dirty = JSON.stringify(plan) !== JSON.stringify(job.days || []);

  const setDay = (i, patch) => setPlan(plan.map((d, k) => (k === i ? { ...d, ...patch } : d)));

  return (
    <div className="split">
      <div className="card">
        <div className="card-head"><div><h3>Scheduling assistant</h3><p>Rule-based: work days only, cure/recoat gaps respected, non-consecutive days allowed, no double-booking.</p></div></div>
        <div className="form-grid">
          <Field label="Earliest start"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Crew size"><NumberInput value={crewSize} min={1} onChange={(v) => setCrewSize(Math.max(1, Number(v) || 1))} /></Field>
          <Field label="Work days needed"><input type="text" disabled value={`${job.scheduledDays} (gap ${job.gapDays || 0})`} /></Field>
        </div>
        <div className="small strong" style={{ margin: "12px 0 6px" }}>Techs available to assign</div>
        <div className="row">
          {pool.map((u) => (
            <label key={u.id} className="check"><input type="checkbox" checked={poolIds.includes(u.id)} onChange={(e) => setPoolIds(e.target.checked ? [...poolIds, u.id] : poolIds.filter((x) => x !== u.id))} />{u.name}</label>
          ))}
        </div>
        <div className="hr" />
        <div className="small strong" style={{ marginBottom: 8 }}>Earliest start options</div>
        {options.length ? options.map((o, i) => {
          const proj = jobsHere.map((j) => (j.id === job.id ? { ...j, days: o.dates.map((d) => ({ date: d, techIds: o.techIds })) } : j));
          const l = weeklyLoad({ jobs: proj, weekStartIso: weekStart(o.start), targetSf: settings.weeklyTargets.sf });
          return (
            <div key={o.start} className="list-item">
              <span className="pill">{i === 0 ? "Earliest" : `Option ${i + 1}`}</span>
              <div style={{ flex: 1 }}>
                <div className="strong">{o.dates.map((d) => fmtDate(d, { weekday: "short", month: "short", day: "numeric" })).join(" · ")}</div>
                <div className="small muted">{o.techIds.map((t) => names[t]).join(", ")} · spans {o.spanDays} calendar day{o.spanDays === 1 ? "" : "s"} · week load {l.pct}%</div>
              </div>
              <button className="btn sm ghost" type="button" onClick={() => setPlan(o.dates.map((d) => ({ date: d, techIds: o.techIds })))}>Use</button>
            </div>
          );
        }) : <Empty>No openings in the next 45 days with that crew. Add techs or reduce crew size.</Empty>}
      </div>

      <div className="card">
        <div className="card-head"><h3>Day plan</h3><button className="btn sm link" type="button" onClick={() => setPlan([...plan, { date: plan.length ? plan[plan.length - 1].date : from, techIds: poolIds.slice(0, crewSize) }])}>+ Day</button></div>
        {plan.length ? plan.map((d, i) => (
          <div key={i} className="list-item" style={{ alignItems: "flex-start" }}>
            <div style={{ width: 150 }}><input type="date" value={d.date} onChange={(e) => setDay(i, { date: e.target.value })} /></div>
            <div style={{ flex: 1 }} className="row">
              {pool.map((u) => (
                <label key={u.id} className="check small"><input type="checkbox" checked={d.techIds.includes(u.id)} onChange={(e) => setDay(i, { techIds: e.target.checked ? [...d.techIds, u.id] : d.techIds.filter((x) => x !== u.id) })} />{u.name.split(" ")[0]}</label>
              ))}
            </div>
            <button className="btn link" type="button" onClick={() => setPlan(plan.filter((_, k) => k !== i))}>×</button>
          </div>
        )) : <Empty>Pick an option or add days manually.</Empty>}
        {conflicts.length > 0 && <div className="notice bad small" style={{ marginTop: 10 }}>Conflict: {conflicts.map((c) => `${c.tech} is on ${byId(db.jobs, c.jobId)?.number || "another job"} ${fmtDate(c.date)}`).join("; ")}</div>}
        {gaps.length > 0 && <div className="notice warn small" style={{ marginTop: 10 }}>Recoat window: {gaps.map((g) => fmtDate(g)).join(", ")} is too soon after the previous day (needs {job.gapDays} day gap).</div>}
        {plan.length > 0 && plan.length !== job.scheduledDays && <div className="notice warn small" style={{ marginTop: 10 }}>Plan has {plan.length} day(s); the quote calls for {job.scheduledDays}.</div>}
        <div className="hr" />
        <div className="row between small"><span>Week of {fmtDate(wk)} load vs {num(settings.weeklyTargets.sf)} ft² target</span><strong>{load.pct}%</strong></div>
        <div className="bar" style={{ marginTop: 6 }}><span style={{ width: `${Math.min(100, load.pct || 0)}%` }} /></div>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn" type="button" disabled={!dirty} onClick={() => scheduleJob(job.id, plan.slice().sort((a, b) => a.date.localeCompare(b.date)))}>Save schedule</button>
          {dirty && <button className="btn link" type="button" onClick={() => setPlan(job.days || [])}>Revert</button>}
        </div>
      </div>
    </div>
  );
}

function OrderingSheet({ db, job, company, user }) {
  const prices = seesPrices(user.role);
  const ctx = priceCtxFor(db, company);
  const lines = repriceLines(job.plannedMaterials || [], ctx);
  const total = round2(lines.reduce((s, l) => s + l.lineCost, 0));
  const existing = db.orders.filter((o) => o.jobId === job.id);
  const [sent, setSent] = useState(null);
  return (
    <div className="card">
      <div className="card-head">
        <div><h3>Planned materials</h3><p>From the quote. Techs use this as their ordering/pull sheet{prices ? `; prices at ${ctx.level.label}${ctx.distributor ? ` from ${ctx.distributor.name}` : ""}` : ""}.</p></div>
        <div className="row no-print">
          <button className="btn ghost sm" type="button" onClick={() => window.print()}>Print sheet</button>
          {user.role === "owner" && lines.length > 0 && (
            <button className="btn sm" type="button" onClick={() => setSent(submitFgpOrder({ companyId: company.id, jobId: job.id, lines, source: "job" }))}>Order from FGP distributor</button>
          )}
        </div>
      </div>
      {sent && <div className="notice ok" style={{ marginBottom: 10 }}>PO submitted to {ctx.distributor?.name || "FGP Corporate (routing)"}. <a href="#/c/purchasing">View purchasing</a></div>}
      {lines.length ? (
        <table className="tbl">
          <thead><tr><th>Layer</th><th>Product</th><th className="num">Qty</th><th>Kit</th>{prices && <th className="num">Unit</th>}{prices && <th className="num">Line</th>}<th className="no-print">Pulled</th></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="small">{l.layer}</td>
                <td>{l.product}</td>
                <td className="num strong">{l.qty}</td>
                <td className="small">{l.kitSize}</td>
                {prices && <td className="num">{money2(l.unitCost)}{l.priceSource === "distributor" && <div className="tiny muted">dist. price</div>}</td>}
                {prices && <td className="num">{money2(l.lineCost)}</td>}
                <td className="no-print"><input type="checkbox" /></td>
              </tr>
            ))}
          </tbody>
          {prices && <tfoot><tr><td colSpan={5} className="num">Total</td><td className="num">{money2(total)}</td><td /></tr></tfoot>}
        </table>
      ) : <Empty>No planned materials on this job.</Empty>}
      {existing.length > 0 && (
        <div className="small" style={{ marginTop: 12 }}>
          POs on this job: {existing.map((o) => <span key={o.id} style={{ marginRight: 10 }}>{o.number} <Status value={o.status} /></span>)}
        </div>
      )}
    </div>
  );
}

function blankActuals(job) {
  const find = (re) => (job.plannedMaterials || []).find((l) => re.test(`${l.layer} ${l.product}`));
  const perUnit = (l) => (l ? round2((l.unitCost || 0) / (l.kitGals || l.kitLbs || 1)) : 0);
  return {
    phases: {
      prep: { hours: 0, notes: "", lines: [] },
      basecoat: { hours: 0, notes: "", ratio: "2:1", partA: 0, partB: 0, unitPrice: perUnit(find(/base/i)), lines: [] },
      flake: { hours: 0, notes: "", lbsBroadcast: 0, lbsLeftover: 0, unitPrice: perUnit(find(/flake/i)), lines: [] },
      topcoat: { hours: 0, notes: "", gallons: 0, unitPrice: perUnit(find(/top|clear/i)), lines: [] },
      closeout: { hours: 0, notes: "", lines: [] },
    },
  };
}

function Actuals({ job, user, roll, owner, canEdit }) {
  const [a, setA] = useState(() => structuredClone(job.actuals || blankActuals(job)));
  const [phase, setPhase] = useState("prep");
  const p = a.phases[phase];
  const setP = (patch) => setA({ ...a, phases: { ...a.phases, [phase]: { ...p, ...patch } } });
  const addLine = () => setP({ lines: [...(p.lines || []), { id: `al-${Date.now()}`, description: "", qty: 1, unit: "ea", unitPrice: 0 }] });

  return (
    <div className="split">
      <div className="card">
        <div className="card-head"><div><h3>Actuals by phase</h3><p>Entered by the owner after the job — not by techs. Price is stored on every line.</p></div></div>
        <div className="steps">
          {PHASES.map((ph) => <button key={ph.id} type="button" className={phase === ph.id ? "on" : ""} onClick={() => setPhase(ph.id)}>{ph.label}</button>)}
        </div>
        <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="form-grid">
            <Field label="Hours (if not clocked)"><NumberInput value={p.hours} onChange={(v) => setP({ hours: v })} /></Field>
            {phase === "basecoat" && (
              <>
                <Field label="Mix ratio A:B"><input type="text" value={p.ratio} onChange={(e) => setP({ ratio: e.target.value })} /></Field>
                <Field label="Total mixed gal" hint="Splits into Part A / B"><NumberInput value={round2((p.partA || 0) + (p.partB || 0))} onChange={(v) => setP(splitByRatio(p.ratio, Number(v) || 0))} /></Field>
                <Field label="Part A gal"><NumberInput value={p.partA} onChange={(v) => setP({ partA: v })} /></Field>
                <Field label="Part B gal"><NumberInput value={p.partB} onChange={(v) => setP({ partB: v })} /></Field>
                <Field label="$ per mixed gal"><NumberInput value={p.unitPrice} onChange={(v) => setP({ unitPrice: v })} /></Field>
              </>
            )}
            {phase === "flake" && (
              <>
                <Field label="Lbs broadcast"><NumberInput value={p.lbsBroadcast} onChange={(v) => setP({ lbsBroadcast: v })} /></Field>
                <Field label="Lbs left over"><NumberInput value={p.lbsLeftover} onChange={(v) => setP({ lbsLeftover: v })} /></Field>
                <Field label="$ per lb"><NumberInput value={p.unitPrice} onChange={(v) => setP({ unitPrice: v })} /></Field>
              </>
            )}
            {phase === "topcoat" && (
              <>
                <Field label="Gallons used"><NumberInput value={p.gallons} onChange={(v) => setP({ gallons: v })} /></Field>
                <Field label="$ per gal"><NumberInput value={p.unitPrice} onChange={(v) => setP({ unitPrice: v })} /></Field>
              </>
            )}
          </div>
          <div className="small strong" style={{ margin: "14px 0 6px" }}>Other materials / ancillaries this phase</div>
          {(p.lines || []).map((l) => (
            <div key={l.id} className="row" style={{ marginBottom: 6, flexWrap: "nowrap" }}>
              <input className="cell" type="text" placeholder="Description" value={l.description} onChange={(e) => setP({ lines: p.lines.map((x) => (x.id === l.id ? { ...x, description: e.target.value } : x)) })} />
              <NumberInput className="cell num" style={{ width: 70 }} value={l.qty} onChange={(v) => setP({ lines: p.lines.map((x) => (x.id === l.id ? { ...x, qty: v } : x)) })} />
              <input className="cell" type="text" style={{ width: 70 }} value={l.unit} onChange={(e) => setP({ lines: p.lines.map((x) => (x.id === l.id ? { ...x, unit: e.target.value } : x)) })} />
              <NumberInput className="cell num" style={{ width: 90 }} value={l.unitPrice} onChange={(v) => setP({ lines: p.lines.map((x) => (x.id === l.id ? { ...x, unitPrice: v } : x)) })} />
              <button className="btn link" type="button" onClick={() => setP({ lines: p.lines.filter((x) => x.id !== l.id) })}>×</button>
            </div>
          ))}
          {canEdit && <button className="btn sm link" type="button" onClick={addLine}>+ Line</button>}
          <Field label="Notes" style={{ marginTop: 10 }}><input type="text" value={p.notes || ""} onChange={(e) => setP({ notes: e.target.value })} /></Field>
          {canEdit && <button className="btn" type="button" style={{ marginTop: 14 }} onClick={() => saveActuals(job.id, a, user.id)}>Save actuals</button>}
        </fieldset>
        {!canEdit && <div className="tiny muted" style={{ marginTop: 10 }}>Dispatcher view — review only.</div>}
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 10 }}>Actual vs quote</h3>
        {roll ? (
          <div className="kv">
            <span>Materials (actual)</span><span>{owner ? money(roll.materials) : "—"}</span>
            <span>Materials (quoted)</span><span>{owner ? money(roll.quotedMaterials) : "—"}</span>
            <span>Variance</span><span style={{ color: roll.materialsVariance > 0 ? "var(--bad)" : "var(--ok)" }}>{owner ? money(roll.materialsVariance) : "—"}</span>
            <span>Ancillary %</span><span>{pct(roll.ancillaryPct)}</span>
            <span>Basecoat coverage</span><span>{roll.coverage.basecoat ? `${roll.coverage.basecoat} ft²/gal` : "—"}</span>
            <span>Flake coverage</span><span>{roll.coverage.flake ? `${roll.coverage.flake} ft²/lb` : "—"}{roll.coverage.flakeLeftoverLbs ? ` · ${roll.coverage.flakeLeftoverLbs} lb left` : ""}</span>
            <span>Topcoat coverage</span><span>{roll.coverage.topcoat ? `${roll.coverage.topcoat} ft²/gal` : "—"}</span>
            <span>Hours (actual / quoted)</span><span>{num(roll.hours, 1)} / {num(roll.quotedHours)}</span>
            <span>ft² per labor hour</span><span>{roll.sfPerHour ?? "—"}</span>
            {owner && (<><span>Labor cost (w/ burden)</span><span>{roll.hasLabor ? money(roll.labor) : "labor not included"}</span></>)}
            {owner && (<><span className="tot">Job margin</span><span className="tot">{pct(roll.marginPct)}{roll.hasLabor ? "" : " · labor not included"}</span></>)}
          </div>
        ) : <Empty>No actuals saved yet.</Empty>}
        {job.actuals?.enteredAt && <div className="tiny muted" style={{ marginTop: 10 }}>Entered {fmtDate(job.actuals.enteredAt)} by {job.actuals.enteredBy === user.id ? "you" : "owner"}.</div>}
      </div>
    </div>
  );
}