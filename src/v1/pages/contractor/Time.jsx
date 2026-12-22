import { useState } from "react";
import { downloadText } from "../../lib/csv.js";
import { entryHours, genericPayrollCsv, payrollRows, ripplingPayrollCsv } from "../../lib/payroll.js";
import { addDays, todayIso, toIso, weekStart } from "../../lib/schedule.js";
import { saveTimeEntry, setEntriesApproved } from "../../store/actions.js";
import { byId, crewCandidates } from "../../store/selectors.js";
import { Empty, Field, Modal, PageHead, Tabs, fmtDate, num } from "../../ui/kit.jsx";

const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "—");

export default function TimePage({ db, user, company }) {
  const [tab, setTab] = useState("review");
  const [from, setFrom] = useState(addDays(weekStart(todayIso()), -7));
  const [to, setTo] = useState(addDays(weekStart(todayIso()), -1));
  const [edit, setEdit] = useState(null);
  const staff = crewCandidates(db, company.id);
  const entries = db.timeEntries
    .filter((e) => e.companyId === company.id)
    .filter((e) => {
      const d = toIso(e.start);
      return d >= from && d <= to;
    })
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));
  const pending = entries.filter((e) => e.end && !e.approved);
  const jobs = db.jobs.filter((j) => j.companyId === company.id);
  const rows = payrollRows({ entries: db.timeEntries.filter((e) => e.companyId === company.id), users: db.users, jobs: jobs.map((j) => ({ ...j, title: j.number })), from, to, approvedOnly: true });

  return (
    <div className="v1-page">
      <PageHead title="Time & payroll" sub="Techs clock in from their phone and confirm they're on site about every 30 minutes. Approve hours, then export.">
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </PageHead>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "review", label: `Review hours (${pending.length} pending)` }, { id: "payroll", label: "Payroll export" }]} />

      {tab === "review" && (
        <div className="card">
          <div className="card-head">
            <h3>Entries</h3>
            <div className="row">
              <button className="btn sm ghost" type="button" onClick={() => setEdit({ companyId: company.id, userId: staff[0]?.id, jobId: null, start: `${todayIso()}T07:00`, end: `${todayIso()}T15:30` })}>Add entry</button>
              <button className="btn sm" type="button" disabled={!pending.length} onClick={() => setEntriesApproved(pending.map((e) => e.id))}>Approve all ({pending.length})</button>
            </div>
          </div>
          {entries.length ? (
            <table className="tbl">
              <thead><tr><th>Who</th><th>Date</th><th>In</th><th>Out</th><th className="num">Hours</th><th>Job</th><th className="num">On-site checks</th><th>Status</th><th /></tr></thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="strong">{byId(db.users, e.userId)?.name}</td>
                    <td className="small">{fmtDate(e.start, { weekday: "short", month: "short", day: "numeric" })}</td>
                    <td className="small">{hhmm(e.start)}</td>
                    <td className="small">{e.end ? hhmm(e.end) : <span className="pill bad">On the clock</span>}</td>
                    <td className="num">{e.end ? num(entryHours(e), 2) : "—"}</td>
                    <td className="small">{byId(db.jobs, e.jobId)?.number || <span className="muted">Shop</span>}</td>
                    <td className="num small">{(e.presence || []).length}</td>
                    <td>{e.approved ? <span className="pill ok">Approved</span> : e.end ? <span className="pill mid">Pending</span> : <span className="pill gray">Open</span>}</td>
                    <td className="right nowrap">
                      {e.end && <button className="btn link" type="button" onClick={() => setEntriesApproved([e.id], !e.approved)}>{e.approved ? "Unapprove" : "Approve"}</button>}
                      <button className="btn link" type="button" onClick={() => setEdit({ ...e, start: e.start?.slice(0, 16), end: e.end?.slice(0, 16) || "" })}>Edit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No entries in this range.</Empty>}
        </div>
      )}

      {tab === "payroll" && (
        <div className="card">
          <div className="card-head">
            <div><h3>Approved hours</h3><p>Weekly overtime over 40 hrs. QBO uses the generic CSV (not yet tested with QBO).</p></div>
            <div className="row">
              <button className="btn sm ghost" type="button" disabled={!rows.length} onClick={() => downloadText(`payroll_${from}_${to}.csv`, genericPayrollCsv(rows))}>Generic CSV</button>
              <button className="btn sm" type="button" disabled={!rows.length} onClick={() => downloadText(`rippling_${from}_${to}.csv`, ripplingPayrollCsv(rows))}>Rippling CSV</button>
            </div>
          </div>
          {rows.length ? (
            <table className="tbl">
              <thead><tr><th>Employee</th><th>Date</th><th className="num">Regular</th><th className="num">OT</th><th>Job</th></tr></thead>
              <tbody>{rows.map((r, i) => <tr key={i}><td>{r.employee}</td><td>{r.date}</td><td className="num">{r.regular}</td><td className="num">{r.overtime || ""}</td><td>{r.job || "Shop"}</td></tr>)}</tbody>
              <tfoot><tr><td colSpan={2}>Total</td><td className="num">{num(rows.reduce((s, r) => s + r.regular, 0), 2)}</td><td className="num">{num(rows.reduce((s, r) => s + r.overtime, 0), 2)}</td><td /></tr></tfoot>
            </table>
          ) : <Empty>No approved hours in this range.</Empty>}
        </div>
      )}

      {edit && (
        <Modal title={edit.id ? "Edit time entry" : "Add time entry"} onClose={() => setEdit(null)} footer={
          <button className="btn" type="button" onClick={() => { saveTimeEntry({ ...edit, start: `${edit.start}:00`, end: edit.end ? `${edit.end}:00` : null, editedBy: user.id }); setEdit(null); }}>Save</button>
        }>
          <div className="form-grid">
            <Field label="Who"><select value={edit.userId} onChange={(e) => setEdit({ ...edit, userId: e.target.value })}>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
            <Field label="Job"><select value={edit.jobId || ""} onChange={(e) => setEdit({ ...edit, jobId: e.target.value || null })}><option value="">Shop / no job</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.number} — {j.title}</option>)}</select></Field>
            <Field label="In"><input type="datetime-local" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} /></Field>
            <Field label="Out"><input type="datetime-local" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
