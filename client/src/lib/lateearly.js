/* ---------------------------------------------------------------------------
   Late Coming and Early Going — whose first punch-in was after their shift's
   start, and whose last punch-out was before its end (asked for by HR, 30
   December 2026).

   The minutes are Daily Detail's own (lib/dailydetail.js), so a day reads the
   same on both wherever it has any. What this decides is which of those days
   are somebody late or early at all. Naming a person who was not is the expensive mistake, so a day
   that cannot be judged is left off:

     a Sunday or other week off    there is no shift that day to be late for —
                                   a Sunday worked is all overtime;
     approved leave, half days too the hours they were away were agreed;
     leaving with one punch only   that is a missed punch, the MSP Report's;
     a shift that has not ended    the last punch may be lunch.

   Pure: no store, no network.
   --------------------------------------------------------------------------- */

import { dailyRows } from "./dailydetail.js";
import { assignmentOn } from "./roster.js";

const stamp = (v) => Date.parse(String(v).replace(" ", "T"));
const minutesFrom = (a, b) => Math.floor((b - a) / 60000);

/* Daily Detail compares clock times and stops at six hours, so it has nothing
   for a night's arrival after midnight, or for somebody who left a twelve-hour
   shift at half time. Both are measured here on the full times. Six hours and
   more is usually the wrong shift on record — a night worker on a day shift
   would read as nine hours late — so it counts only where the day's other punch
   is within two hours of its own end of the shift, which says they came for it. */
const LONG = 360;
const NEAR = 120;
const measured = (gap, other) => (gap > 0 && (gap < LONG || Math.abs(other) <= NEAR) ? gap : 0);

/** When the day's shift starts and ends; a night's end is the next morning. */
function shiftTimes(r) {
	const [start, end] = (r.shiftWindow || "").split("-");
	if (!end) return null;
	const to = new Date(stamp(`${r.date} ${end}`));
	if (end <= start) to.setDate(to.getDate() + 1);
	return { from: stamp(`${r.date} ${start}`), to: to.getTime() };
}

/**
 * One day's late coming and early going, for a row off `dailyRows`.
 *
 * @param {{leave?: object[], now: string}} a  the Leave Application rows, and
 *   `YYYY-MM-DD HH:MM`
 * @returns {(r: object) => ({lateBy: number, earlyBy: number, late: boolean, early: boolean, noShift?: boolean} | null)}
 *   minutes, and whether each side could be judged at all. null is a day
 *   nobody is late for; `noShift` a day punched with no shift hours.
 */
export function lateEarlyOn({ leave, now }) {
	const away = new Map();
	for (const l of leave || []) if (l.status === "Approved") away.set(l.employee, (away.get(l.employee) || []).concat(l));
	const onLeave = (r) => r.status === "On Leave" || (away.get(r.emp.name) || [])
		.some((l) => String(l.from_date) <= r.date && r.date <= String(l.to_date));
	return (r) => {
		if (r.weekOff || !(r.in || r.out) || onLeave(r)) return null;
		const w = shiftTimes(r);
		if (!w && !r.lateMin && !r.earlyMin) return { lateBy: 0, earlyBy: 0, late: false, early: false, noShift: true };
		const paired = Boolean(r.in && r.out) && !r.crossed;
		const late = w && r.in ? minutesFrom(w.from, stamp(r.inStamp)) : 0;
		const early = w && r.out ? minutesFrom(stamp(r.outStamp), w.to) : 0;
		const ended = !w || w.to <= stamp(now);
		return {
			lateBy: r.lateMin || (r.judged ? 0 : measured(late, paired ? early : NaN)),
			earlyBy: paired && ended ? r.earlyMin || (r.judged ? 0 : measured(early, late)) : 0,
			late: Boolean(r.in), early: paired && ended,
		};
	};
}

/**
 * Every day somebody came late or left early.
 *
 * @param {object} a  everything `dailyRows` takes, and:
 * @param {object[]} a.assignments  Shift Assignment rows, for the days the site
 *   has not written a shift on yet
 * @param {string} a.now  `YYYY-MM-DD HH:MM`
 * @returns {{days: object[], noShift: number, judged: {late: Set<string>, early: Set<string>}}}
 *   `days` are Daily Detail's rows
 *   with `lateBy` and `earlyBy` in minutes. `noShift` is how many people
 *   punched with no shift hours to measure them against — they are never in
 *   `days`, and an empty list must not read as nobody being late. `judged` is
 *   who had at least one day to measure, so "never late" and "nobody can say"
 *   are told apart.
 */
export function lateEarlyDays({ assignments, now, ...a }) {
	const dated = new Map();
	for (const r of assignments || []) dated.set(r.employee, (dated.get(r.employee) || []).concat(r));
	const measure = lateEarlyOn({ leave: a.leave, now });
	const { rows } = dailyRows({ ...a, limit: 100000,
		shiftOn: (e, iso) => (assignmentOn(iso, dated.get(e.name)) || {}).shift_type });
	const none = new Set();
	const judged = { late: new Set(), early: new Set() };
	const days = [];
	for (const r of rows) {
		const m = measure(r);
		if (!m) continue;
		if (m.noShift) { none.add(r.emp.name); continue; }
		const { lateBy, earlyBy } = m;
		if (m.late) judged.late.add(r.emp.name);
		if (m.early) judged.early.add(r.emp.name);
		if (lateBy || earlyBy) days.push({ ...r, lateBy, earlyBy });
	}
	return { days, noShift: none.size, judged };
}

/** One line per person: how many days, and how long in all. */
export function lateEarlyPeople(days) {
	const by = new Map();
	for (const r of days) {
		const g = by.get(r.emp.name) || { emp: r.emp, lateDays: 0, lateBy: 0, earlyDays: 0, earlyBy: 0 };
		if (r.lateBy) g.lateDays++;
		if (r.earlyBy) g.earlyDays++;
		g.lateBy += r.lateBy;
		g.earlyBy += r.earlyBy;
		by.set(r.emp.name, g);
	}
	return [...by.values()];
}
