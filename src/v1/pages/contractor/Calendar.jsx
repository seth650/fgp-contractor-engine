import { useState } from "react";
import { SYSTEMS } from "../../../systems.js";
import { addDays, busyMap, isWorkday, todayIso, weekDates, weekStart, weeklyLoad } from "../../lib/schedule.js";
import { crewCandidates, settingsOf } from "../../store/selectors.js";
import { go } from "../../router.js";
import { Avatar, Bar, PageHead, Tabs, fmtDate, num } from "../../ui/kit.jsx";

export default function CalendarPage({ db, company }) {
  const settings = settingsOf(company);
  const [view, setView] = useState("week");
  const [anchor, setAnchor] = useState(todayIso());
  const today = todayIso();
  const techs = crewCandidates(db, company.id);
  const jobs = db.jobs.filter((j) => j.companyId === company.id && j.status !== "cancelled");
  const wk = weekStart(anchor);
  const dates = view === "week" ? weekDates(wk, 7) : [anchor];
  const load = weeklyLoad({ jobs, weekStartIso: wk, targetSf: settings.weeklyTargets.sf });
  const busy = busyMap(jobs);

  const cell = (techId, date) =>
    jobs.filter((j) => (j.days || []).some((d) => d.date === date && d.techIds.includes(techId)));
  const doubleBooked = (techId, date) => cell(techId, date).length > 1;
  const step = view === "week" ? 7 : 1;

  return (
    <div className="v1-page">
      <PageHead title="Crew calendar" sub="By tech. Click a job to reschedule or dispatch.">
        <button className="btn ghost sm" type="button" onClick={() => setAnchor(addDays(anchor, -step))}>‹</button>
        <button className="btn ghost sm" type="button" onClick={() => setAnchor(today)}>Today</button>
        <button className="btn ghost sm" type="button" onClick={() => setAnchor(addDays(anchor, step))}>›</button>
      </PageHead>
      <div className="row between" style={{ marginBottom: 12 }}>
        <Tabs value={view} onChange={setView} tabs={[{ id: "week", label: "Week" }, { id: "day", label: "Day" }]} />
        <div style={{ width: 340 }}>
          <div className="row between small"><span>Week of {fmtDate(wk)} — {num(load.sf)} / {num(settings.weeklyTargets.sf)} ft²</span><strong>{load.pct}%</strong></div>
          <div style={{ marginTop: 4 }}><Bar pct={load.pct} tone={load.pct >= 100 ? "" : "red"} /></div>
        </div>
      </div>

      <div className="cal" style={{ "--cols": dates.length }}>
        <div className="cal-head">
          <div>Tech</div>
          {dates.map((d) => (
            <div key={d} className={d === today ? "today" : ""}>{fmtDate(d, { weekday: "short", month: "numeric", day: "numeric" })}</div>
          ))}
        </div>
        {techs.map((t) => {
          const tl = weeklyLoad({ jobs, weekStartIso: wk, targetSf: settings.weeklyTargets.sf / Math.max(1, techs.length), techId: t.id });
          return (
            <div key={t.id} className="cal-row">
              <div>
                <Avatar user={t} size={26} />
                <div>
                  {t.name}
                  <div className="tiny muted">{tl.pct ?? 0}% of share</div>
                </div>
              </div>
              {dates.map((d) => (
                <div key={d} className={isWorkday(d, settings.workdays) ? "" : "off"}>
                  {cell(t.id, d).map((j) => {
                    const idx = j.days.findIndex((x) => x.date === d);
                    return (
                      <button key={j.id} type="button" className={`cal-chip st-${j.status} ${doubleBooked(t.id, d) ? "conflict" : ""}`} onClick={() => go(`/c/jobs/${j.id}`)}>
                        <strong>{j.number}</strong> · day {idx + 1}/{j.days.length}
                        <div style={{ opacity: 0.85 }}>{j.title.split(" — ")[0]}</div>
                        {view === "day" && <div style={{ opacity: 0.85 }}>{SYSTEMS[j.systemKey]?.label} · {num(j.sf)} ft² · {j.address}</div>}
                      </button>
                    );
                  })}
                  {!busy[t.id]?.get(d) && view === "day" && <span className="tiny muted">Open</span>}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="row small muted" style={{ marginTop: 10, gap: 16 }}>
        <span><span className="dot" style={{ background: "#25396e" }} /> Scheduled</span>
        <span><span className="dot" style={{ background: "#b7791f" }} /> En route</span>
        <span><span className="dot" style={{ background: "#e13232" }} /> In progress</span>
        <span><span className="dot" style={{ background: "#6b7280" }} /> Complete</span>
        <span>Gold outline = double-booked</span>
      </div>
    </div>
  );
}
