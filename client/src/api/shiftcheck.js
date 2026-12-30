/* ---------------------------------------------------------------------------
   Shift Check's read: the punches and dated shifts lib/shiftcheck.js judges.

   Its own read, not Daily Detail's (`ddaData`): a run of punches is decided by
   how it starts and ends, so this one reads `READ_BEFORE` days before the
   range and two after it, and the front page wants it without the attendance,
   leave and overtime that read brings with it.

   Never throws. A read that failed is said, because "every shift matches" and
   "the punches could not be read" are opposite findings.
   --------------------------------------------------------------------------- */

import { listAll } from "@/api/client";
import { ASG_FIELDS, loadShiftWindows } from "@/api/attendance";
import { mismatches, READ_BEFORE, SHOWN_DAYS } from "@/lib/shiftcheck";
import { isoAgo, nowStamp, todayIso, ymd } from "@/lib/format";
import { active } from "@/lib/scope";
import { getState, set } from "@/store";

const shifted = (iso, days) => {
	const d = new Date(`${iso}T12:00:00`);
	d.setDate(d.getDate() + days);
	return ymd(d);
};

/** The range the page opens on and the front page counts. */
export const checkRange = () => ({ from: isoAgo(SHOWN_DAYS), to: todayIso() });

const FRESH = 5 * 60 * 1000;

/** Read one range. A second ask for the same one inside five minutes is
    answered from the store unless `force` is set; the rows already drawn stay
    up while it is read again. */
export async function loadShiftCheck(from, to, force) {
	if (!from || !to || to < from) return;
	void loadShiftWindows();
	const key = `${from}|${to}`;
	const cur = getState().shiftCheck;
	if (cur.key === key && (cur.state === "loading" || (!force && cur.state === "ok" && !cur.err && Date.now() - cur.at < FRESH))) return;
	set({ shiftCheck: cur.key === key ? { ...cur, state: "loading" } : { ...cur, key, state: "loading", err: "", at: 0, punches: [], assignments: [] } });

	const readFrom = `${shifted(from, -READ_BEFORE)} 00:00:00`;
	const end = `${shifted(to, 2)} 23:59:59`;
	const now = `${nowStamp()}:59`;
	const readTo = end < now ? end : now;
	const [punches, assignments] = await Promise.all([
		listAll("Employee Checkin", ["employee", "time"],
			[["time", ">=", readFrom], ["time", "<=", readTo], ["skip_auto_attendance", "=", 0]], 1000).catch(() => null),
		listAll("Shift Assignment", ASG_FIELDS,
			[["docstatus", "=", 1], ["status", "=", "Active"], ["start_date", "<=", to]], 1000).catch(() => null),
	]);
	if (getState().shiftCheck.key !== key) return;
	const refused = [punches === null && "punches", assignments === null && "dated shifts"].filter(Boolean);
	set({
		shiftCheck: {
			key, state: "ok", at: Date.now(), readFrom, readTo,
			err: refused.length ? `The site would not answer for ${refused.join(" and ")}.` : "",
			punches: punches || [], assignments: assignments || [],
		},
	});
}

/** The rows off the store for that range: one per person per day, a person's
    days together. `ready` only once every read is in and none was refused —
    judged without the dated shifts, everybody on a night would be named. */
export function shiftCheckRows(s, from, to) {
	const d = s.shiftCheck;
	const mine = d.key === `${from}|${to}`;
	const err = !mine ? "" : d.err || (s.shiftWindowState === "none" ? "The site would not answer for shift hours." : "");
	const ready = mine && d.at > 0 && !err && s.shiftWindowState === "ok";
	if (!ready) return { ready, err, rows: [] };
	const times = new Map();
	for (const p of d.punches) {
		if (!times.has(p.employee)) times.set(p.employee, []);
		times.get(p.employee).push(p.time);
	}
	const dated = new Map();
	for (const a of d.assignments) {
		if (!dated.has(a.employee)) dated.set(a.employee, []);
		dated.get(a.employee).push(a);
	}
	const rows = [];
	for (const emp of active(s)) {
		if (!times.has(emp.name)) continue;
		for (const r of mismatches({
			times: times.get(emp.name), readFrom: d.readFrom, readTo: d.readTo, since: from,
			assignments: dated.get(emp.name), defaultShift: emp.default_shift, windows: s.shiftWindows,
		})) if (r.date <= to) rows.push({ emp, ...r });
	}
	const by = (r) => [r.emp.company || "", r.emp.employee_name || "", r.emp.name, r.date].join("\t");
	return { ready, err, rows: rows.sort((a, b) => by(a).localeCompare(by(b))) };
}

/** How many different people the rows name. */
export const peopleIn = (rows) => new Set(rows.map((r) => r.emp.name)).size;
