import { useEffect, useState } from "react";
import { SYSTEMS } from "../../../systems.js";
import { hasFeature } from "../../config/access.js";
import { entryHours } from "../../lib/payroll.js";
import { todayIso, toIso, weekStart } from "../../lib/schedule.js";
import { clockIn, clockOut, confirmPresence, setJobStatus } from "../../store/actions.js";
import { byId, customerName, openEntryFor, settingsOf, userName } from "../../store/selectors.js";
import { go } from "../../router.js";
import { Empty, Locked, Status, fmtDate, num } from "../../ui/kit.jsx";

const FLOW = [["en_route", "On my way"], ["in_progress", "Started"], ["complete", "Job complete"]];

export default function TechPortal({ db, user, company, route }) {
  const [, page = "today", id] = route.parts;
  return (
    <div className="v1-page" style={{ maxWidth: 640 }}>
      <PresencePrompt db={db} user={user} company={company} />
      {page === "job" && id ? <JobSheet db={db} user={user} company={company} id={id} /> : page === "clock" ? <Clock db={db} user={user} company={company} /> : <MyJobs db={db} user={user} company={company} />}
    </div>
  );
}

function myJobs(db, user) {
  return db.jobs.filter((j) => (j.days || []).some((d) => d.techIds.includes(user.id)));
}

function MyJobs({ db, user, company }) {
  const today = todayIso();
  const jobs = myJobs(db, user);
  const todays = jobs.filter((j) => j.days.some((d) => d.date === today && d.techIds.includes(user.id)));
  const upcoming = jobs.filter((j) => j.status !== "complete" && j.days.some((d) => d.date > today && d.techIds.includes(user.id))).sort((a, b) => a.days[0].date.localeCompare(b.days[0].date));
  const open = openEntryFor(db, user.id);
  return (
    <>
      <div className="row between" style={{ marginBottom: 14 }}>
        <div><h1>Hi {user.name.split(" ")[0]}</h1><div className="muted small">{fmtDate(today, { weekday: "long", month: "long", day: "numeric" })}</div></div>
        {hasFeature(company.membership, "timeClock") && (
          <a className={`btn ${open ? "ok" : ""}`} href="#/t/clock">{open ? "On the clock" : "Clock in"}</a>
        )}
      </div>
      <h2 style={{ marginBottom: 10 }}>Today</h2>
      {todays.length ? todays.map((j) => <JobCard key={j.id} db={db} job={j} user={user} />) : <div className="tech-job"><Empty>No job on your calendar today.</Empty></div>}
      <h2 style={{ margin: "20px 0 10px" }}>Coming up</h2>
      {upcoming.length ? upcoming.map((j) => <JobCard key={j.id} db={db} job={j} user={user} />) : <div className="tech-job"><Empty>Nothing else scheduled.</Empty></div>}
      <div className="tiny muted" style={{ marginTop: 16 }}>Works offline once loaded — your job sheets are saved on this phone.</div>
    </>
  );
}

function JobCard({ db, job, user }) {
  const myDays = job.days.filter((d) => d.techIds.includes(user.id));
  const crew = [...new Set(job.days.flatMap((d) => d.techIds))].filter((t) => t !== user.id).map((t) => userName(db, t).split(" ")[0]);
  return (
    <div className="tech-job" onClick={() => go(`/t/job/${job.id}`)} style={{ cursor: "pointer" }}>
      <div className="row between"><strong>{job.title}</strong><Status value={job.status} /></div>
      <div className="small muted" style={{ marginTop: 4 }}>{job.address}</div>
      <div className="small" style={{ marginTop: 8 }}>{SYSTEMS[job.systemKey]?.label} · {num(job.sf)} ft²</div>
      <div className="small" style={{ marginTop: 4 }}>{myDays.map((d) => fmtDate(d.date, { weekday: "short", month: "short", day: "numeric" })).join(" · ")}{crew.length ? ` · with ${crew.join(", ")}` : ""}</div>
    </div>
  );
}

function JobSheet({ db, user, company, id }) {
  const job = byId(db.jobs, id);
  if (!job || !job.days.some((d) => d.techIds.includes(user.id))) return <Empty>This job isn't on your calendar.</Empty>;
  const gold = hasFeature(company.membership, "dispatch");
  const open = openEntryFor(db, user.id);
  const clockOn = hasFeature(company.membership, "timeClock");
  return (
    <>
      <a className="btn link" href="#/t/today" style={{ paddingLeft: 0 }}>← My jobs</a>
      <div className="row between" style={{ margin: "6px 0 4px" }}><h1>{job.title}</h1><Status value={job.status} /></div>
      <div className="muted">{customerName(db, job.customerId)} · {job.address}</div>
      <div className="row" style={{ margin: "12px 0" }}>
        <a className="btn ghost sm" href={`https://maps.google.com/?q=${encodeURIComponent(job.address)}`} target="_blank" rel="noreferrer">Directions</a>
        {clockOn && !open && <button className="btn sm" type="button" onClick={() => clockIn(user.id, company.id, job.id)}>Clock in to this job</button>}
        {clockOn && open && <button className="btn sm ok" type="button" onClick={() => clockOut(user.id)}>Clock out</button>}
      </div>
      {gold && (
        <div className="tech-job">
          <div className="small strong" style={{ marginBottom: 8 }}>Update the customer</div>
          <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {FLOW.map(([s, l]) => <button key={s} type="button" className={`btn ${job.status === s ? "blue" : "ghost"}`} onClick={() => setJobStatus(job.id, s, user.id)}>{l}</button>)}
          </div>
          <div className="tiny muted" style={{ marginTop: 6 }}>Sends a text to the customer through GHL.</div>
        </div>
      )}
      {job.notes && <div className="notice" style={{ margin: "12px 0" }}><strong>Notes:</strong> {job.notes}</div>}
      <div className="tech-job">
        <div className="small strong" style={{ marginBottom: 6 }}>Schedule</div>
        {job.days.map((d, i) => <div key={i} className="small">Day {i + 1}: {fmtDate(d.date, { weekday: "short", month: "short", day: "numeric" })} — {d.techIds.map((t) => userName(db, t).split(" ")[0]).join(", ")}</div>)}
        {job.gapDays ? <div className="tiny muted" style={{ marginTop: 4 }}>{job.gapDays}-day cure between coats.</div> : null}
      </div>
      <div className="tech-job">
        <div className="small strong" style={{ marginBottom: 6 }}>{SYSTEMS[job.systemKey]?.label} · {num(job.sf)} ft² — materials to load</div>
        {(job.plannedMaterials || []).map((l, i) => (
          <div key={i} className="list-item" style={{ padding: "8px 0" }}>
            <div style={{ flex: 1 }}><div className="small strong">{l.product}</div><div className="tiny muted">{l.layer}{l.notes ? ` · ${l.notes}` : ""}</div></div>
            <div className="strong">{l.qty} × {l.kitSize}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function Clock({ db, user, company }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  if (!hasFeature(company.membership, "timeClock")) return <Locked tier="gold" feature="Time clock" />;
  const open = openEntryFor(db, user.id);
  const today = todayIso();
  const jobsToday = myJobs(db, user).filter((j) => j.days.some((d) => d.date === today));
  const wk = weekStart(today);
  const weekHours = db.timeEntries.filter((e) => e.userId === user.id && toIso(e.start) >= wk).reduce((s, e) => s + (e.end ? entryHours(e) : (Date.now() - new Date(e.start)) / 3_600_000), 0);
  const elapsed = open ? Math.max(0, Date.now() - new Date(open.start)) : 0;
  const hms = (ms) => {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };
  return (
    <>
      <a className="btn link" href="#/t/today" style={{ paddingLeft: 0 }}>← My jobs</a>
      <div className="tech-job" style={{ textAlign: "center", marginTop: 8 }}>
        <div className="small muted">{open ? `Clocked in ${fmtDate(open.start, { hour: "numeric", minute: "2-digit" })} · ${byId(db.jobs, open.jobId)?.title || "Shop"}` : "Not clocked in"}</div>
        <div className="clock-big">{hms(elapsed)}</div>
        {open ? (
          <button className="btn lg block ok" type="button" onClick={() => clockOut(user.id)}>Clock out</button>
        ) : (
          <div className="stack">
            {jobsToday.map((j) => <button key={j.id} className="btn lg block" type="button" onClick={() => clockIn(user.id, company.id, j.id)}>Clock in — {j.title}</button>)}
            <button className="btn lg block ghost" type="button" onClick={() => clockIn(user.id, company.id, null)}>Clock in — shop / no job</button>
          </div>
        )}
        <div className="small muted" style={{ marginTop: 12 }}>This week: {num(weekHours, 1)} hrs · on-site check every {settingsOf(company).presencePromptMinutes} min</div>
      </div>
    </>
  );
}

/** "Still on site?" prompt about every N minutes while clocked in. */
function PresencePrompt({ db, user, company }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 20_000);
    return () => clearInterval(t);
  }, []);
  const open = openEntryFor(db, user.id);
  if (!open || !hasFeature(company.membership, "timeClock")) return null;
  const mins = settingsOf(company).presencePromptMinutes || 30;
  const last = (open.presence || []).slice(-1)[0] || open.start;
  if (Date.now() - new Date(last) < mins * 60_000) return null;
  return (
    <div className="presence">
      <div style={{ flex: 1 }}>
        <div className="strong">Still on site?</div>
        <div className="small" style={{ opacity: 0.8 }}>Tap to confirm — keeps your hours clean for payroll.</div>
      </div>
      <button className="btn" type="button" onClick={() => confirmPresence(open.id)}>I'm here</button>
      <button className="btn ghost sm" type="button" onClick={() => clockOut(user.id)}>Clock out</button>
    </div>
  );
}
