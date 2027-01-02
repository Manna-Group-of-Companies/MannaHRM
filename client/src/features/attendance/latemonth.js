/* ---------------------------------------------------------------------------
   Each person's Late Coming and Early Going for a range, in minutes, for the
   5-tab payroll Excel (HR, 2 January 2027). Read and worked out as the Late
   Coming and Early Going Report does it (LateEarly.jsx), so the two agree.

   **Everybody the login can read, whatever company is picked**: the file also
   carries BMS's workers off the other companies' books.
   --------------------------------------------------------------------------- */

import { loadDatedShifts, loadDda, loadShiftWindows } from "@/api/attendance";
import { loadHolidayDates } from "@/api/load";
import { holidaysIn } from "@/features/attendance/RangeReports";
import { nowStamp, todayIso } from "@/lib/format";
import { lateEarlyDays, lateEarlyPeople } from "@/lib/lateearly";
import { onBooksDuring } from "@/lib/scope";
import { getState } from "@/store";

/**
 * @returns {Promise<Map<string, {late?: number, early?: number}> | null>}
 *   by Employee id. `late` is there when at least one of their days could be
 *   judged for it, and 0 when they were never late; missing is "nobody can
 *   say" — no shift time, or no punch. null when the site did not answer.
 */
export async function loadLateMinutes(from, to) {
	const { holidayLists, holidays } = getState();
	await Promise.all([loadShiftWindows(), loadDda(from, to, "", true), loadDatedShifts(from, to),
		holidayLists.some((h) => !holidays[h.name]) ? loadHolidayDates() : null]);
	const s = getState();
	const d = s.ddaData;
	const g = s.datedShifts;
	const read = d.key === `${from}|${to}|` && d.state === "ok" && !d.err
		&& g.key === `${from}|${to}` && g.state === "ok" && !g.err && s.shiftWindowState === "ok";
	if (!read) return null;
	const { days, judged } = lateEarlyDays({
		people: s.employees.filter((e) => onBooksDuring(e, from, to)), from, to,
		attendance: d.attendance, punches: d.punches, leave: d.leave, overtime: d.overtime, assignments: g.rows,
		holidaysOf: holidaysIn(s), windows: s.shiftWindows, today: todayIso(), now: nowStamp(),
	});
	const out = new Map();
	for (const id of judged.late) out.set(id, { late: 0 });
	for (const id of judged.early) out.set(id, { ...out.get(id), early: 0 });
	for (const p of lateEarlyPeople(days)) {
		const had = out.get(p.emp.name) || {};
		out.set(p.emp.name, { ...had, ...(p.lateBy ? { late: p.lateBy } : {}), ...(p.earlyBy ? { early: p.earlyBy } : {}) });
	}
	return out;
}
