/**
 * Payroll export from approved time entries.
 * Overtime = hours past 40 in a Mon–Sun week, applied in chronological order.
 * Generic CSV works with any payroll system; the Rippling layout is a starting point to confirm against a
 * real Rippling import. QBO payroll import (Workforce Premium/Elite only) has no fixed template — test the
 * generic CSV against a real QBO account before promising a QBO format.
 */
import { toCsv } from "./csv.js";
import { toIso, weekStart } from "./schedule.js";

export const WEEKLY_OT_THRESHOLD = 40;

export function entryHours(entry) {
  if (!entry?.start || !entry?.end) return 0;
  const h = (new Date(entry.end) - new Date(entry.start)) / 3_600_000;
  return Math.max(0, Math.round(h * 100) / 100);
}

export function payrollRows({ entries, users, jobs, from, to, approvedOnly = true }) {
  const uById = Object.fromEntries(users.map((u) => [u.id, u]));
  const jById = Object.fromEntries(jobs.map((j) => [j.id, j]));
  const inRange = entries
    .filter((e) => e.end && (!approvedOnly || e.approved))
    .map((e) => ({ ...e, date: toIso(e.start), hours: entryHours(e) }))
    .filter((e) => (!from || e.date >= from) && (!to || e.date <= to))
    .sort((a, b) => String(a.start).localeCompare(String(b.start)));

  const weekly = {};
  const grouped = new Map();
  inRange.forEach((e) => {
    const wk = `${e.userId}|${weekStart(e.date)}`;
    const before = weekly[wk] || 0;
    const regular = Math.max(0, Math.min(e.hours, WEEKLY_OT_THRESHOLD - before));
    const overtime = Math.round((e.hours - regular) * 100) / 100;
    weekly[wk] = before + e.hours;
    const key = `${e.userId}|${e.date}|${e.jobId}`;
    const row = grouped.get(key) || {
      userId: e.userId,
      employee: uById[e.userId]?.name || e.userId,
      email: uById[e.userId]?.email || "",
      date: e.date,
      jobId: e.jobId,
      job: jById[e.jobId]?.title || e.jobId,
      regular: 0,
      overtime: 0,
    };
    row.regular = Math.round((row.regular + regular) * 100) / 100;
    row.overtime = Math.round((row.overtime + overtime) * 100) / 100;
    grouped.set(key, row);
  });
  return [...grouped.values()];
}

export function genericPayrollCsv(rows) {
  return toCsv(
    ["employee", "date", "regular_hours", "overtime_hours", "job"],
    rows.map((r) => [r.employee, r.date, r.regular.toFixed(2), r.overtime.toFixed(2), r.job])
  );
}

export function ripplingPayrollCsv(rows) {
  return toCsv(
    ["Employee Email", "Employee Name", "Date", "Regular Hours", "Overtime Hours", "Job Code"],
    rows.map((r) => [r.email, r.employee, r.date, r.regular.toFixed(2), r.overtime.toFixed(2), r.jobId])
  );
}
