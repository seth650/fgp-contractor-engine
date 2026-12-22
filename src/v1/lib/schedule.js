/**
 * Rule-based scheduling assistant (not AI).
 * Inputs: scheduled days, crew size, recoat/cure gap between work days, tech availability, workdays, weekly target.
 * Outputs: earliest start options, conflict warnings, and weekly load against target.
 * Dates are local "YYYY-MM-DD" strings.
 */

export function toIso(d) {
  const x = new Date(d);
  const m = String(x.getMonth() + 1).padStart(2, "0");
  const day = String(x.getDate()).padStart(2, "0");
  return `${x.getFullYear()}-${m}-${day}`;
}

export function fromIso(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = fromIso(iso);
  d.setDate(d.getDate() + n);
  return toIso(d);
}

export function todayIso() {
  return toIso(new Date());
}

/** Monday of the week containing iso. */
export function weekStart(iso) {
  const d = fromIso(iso);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return toIso(d);
}

export function weekDates(startIso, n = 7) {
  return Array.from({ length: n }, (_, i) => addDays(startIso, i));
}

export function isWorkday(iso, workdays = [1, 2, 3, 4, 5]) {
  return workdays.includes(fromIso(iso).getDay());
}

/** techId -> Map(date -> jobId) from every scheduled job except `exceptJobId`. */
export function busyMap(jobs, exceptJobId = null) {
  const map = {};
  (jobs || []).forEach((job) => {
    if (job.id === exceptJobId || job.status === "cancelled") return;
    (job.days || []).forEach((day) => {
      (day.techIds || []).forEach((t) => {
        (map[t] ||= new Map()).set(day.date, job.id);
      });
    });
  });
  return map;
}

function free(busy, techIds, date) {
  return techIds.every((t) => !busy[t]?.has(date));
}

/**
 * Place `days` work days starting at or after `start` for a fixed crew, respecting gap days and workdays.
 * Days need not be consecutive. Returns dates or null when nothing fits inside maxSearchDays.
 */
export function placeDays({ start, days, gapDays = 0, techIds = [], busy = {}, workdays, maxSearchDays = 60 }) {
  const out = [];
  let cursor = start;
  const limit = addDays(start, maxSearchDays);
  while (out.length < days) {
    if (cursor > limit) return null;
    if (isWorkday(cursor, workdays) && free(busy, techIds, cursor)) {
      out.push(cursor);
      cursor = addDays(cursor, 1 + gapDays);
    } else {
      cursor = addDays(cursor, 1);
    }
  }
  return out;
}

function combos(list, k) {
  if (k <= 0) return [[]];
  if (k > list.length) return [];
  const out = [];
  const rec = (start, acc) => {
    if (acc.length === k) {
      out.push(acc.slice());
      return;
    }
    for (let i = start; i < list.length; i++) {
      acc.push(list[i]);
      rec(i + 1, acc);
      acc.pop();
    }
  };
  rec(0, []);
  return out;
}

/** Earliest distinct start options (crew of `crewSize` from `techIds`) sorted by start then span. */
export function earliestStarts({ from, days, gapDays = 0, crewSize = 2, techIds = [], busy = {}, workdays, count = 3, horizonDays = 45 }) {
  const crews = combos(techIds, Math.min(crewSize, techIds.length)).slice(0, 60);
  const options = [];
  for (let offset = 0; offset <= horizonDays && options.length < count * 4; offset++) {
    const start = addDays(from, offset);
    if (!isWorkday(start, workdays)) continue;
    for (const crew of crews) {
      if (!free(busy, crew, start)) continue;
      const dates = placeDays({ start, days, gapDays, techIds: crew, busy, workdays });
      if (dates && dates[0] === start) {
        options.push({ start, end: dates[dates.length - 1], dates, techIds: crew, spanDays: daysBetween(start, dates[dates.length - 1]) + 1 });
      }
    }
  }
  const seen = new Set();
  return options
    .sort((a, b) => a.start.localeCompare(b.start) || a.spanDays - b.spanDays)
    .filter((o) => {
      if (seen.has(o.start)) return false;
      seen.add(o.start);
      return true;
    })
    .slice(0, count);
}

export function daysBetween(a, b) {
  return Math.round((fromIso(b) - fromIso(a)) / 86_400_000);
}

/** Conflicts for a proposed day plan against everything already on the calendar. */
export function findConflicts(dayPlan, jobs, exceptJobId, techNames = {}) {
  const busy = busyMap(jobs, exceptJobId);
  const out = [];
  (dayPlan || []).forEach((day) => {
    (day.techIds || []).forEach((t) => {
      const other = busy[t]?.get(day.date);
      if (other) out.push({ date: day.date, techId: t, tech: techNames[t] || t, jobId: other });
    });
  });
  return out;
}

/** Check gap rule on a day plan: returns dates that sit too close to the previous work day. */
export function gapViolations(dayPlan, gapDays = 0) {
  const dates = (dayPlan || []).map((d) => d.date).sort();
  const bad = [];
  for (let i = 1; i < dates.length; i++) {
    if (daysBetween(dates[i - 1], dates[i]) < 1 + gapDays) bad.push(dates[i]);
  }
  return bad;
}

/**
 * Scheduled ft² in a week (each job's ft² spread evenly over its work days) vs the weekly target.
 * Optional techId limits to days that tech is on.
 */
export function weeklyLoad({ jobs, weekStartIso, targetSf, techId = null }) {
  const dates = new Set(weekDates(weekStartIso));
  let sf = 0;
  let revenue = 0;
  (jobs || []).forEach((job) => {
    if (job.status === "cancelled") return;
    const all = job.days || [];
    if (!all.length) return;
    const perDaySf = (Number(job.sf) || 0) / all.length;
    const perDayRev = (Number(job.revenue) || 0) / all.length;
    all.forEach((d) => {
      if (!dates.has(d.date)) return;
      if (techId && !(d.techIds || []).includes(techId)) return;
      sf += perDaySf;
      revenue += perDayRev;
    });
  });
  const pct = targetSf > 0 ? Math.round((sf / targetSf) * 100) : null;
  return { sf: Math.round(sf), revenue: Math.round(revenue), targetSf, pct };
}
