/* ---------------------------------------------------------------------------
   One person's month, a row per day.

   What Factor HR's Attendance Regularization screen draws once somebody is
   picked: every day of the cycle, what the roster expected, what the machines
   recorded, and what a correction has asked for. Their screen is the one HR
   opens to answer *"what happened to my 19th of August"*, and this is the
   arithmetic behind it.

   Pure, and importing only `rules.js`. No React, no store, no `frappe`. Same
   bargain as `lib/summary.js` and for a sharper reason: **these rows are read
   to decide whether somebody was paid for a day.** Whether a punch-out with no
   punch-in counts as present should be arguable in a test, not by opening a
   browser and squinting at a row of dots.

   ---------------------------------------------------------------------------
   The day's status is `rules.js`, and deliberately so

   `resolveDayStatus` already holds the order every innocent explanation is
   checked in — a punch beats a leave record, a request nobody has decided is
   not time off, a missing record is not an absence. That order is the rule this
   whole app is about (CLAUDE.md §1) and it is not restated here. What this file
   adds is only what that function has no opinion on: the times, the hours, the
   weekly-off half of "holiday", and the correction sitting against the day.

   ---------------------------------------------------------------------------
   Two things it will not claim

   **A shift window it was not given.** Their row reads
   `Office Shift (08:30-17:30)`, and the parenthesis is what makes Late-In and
   the overtime column mean anything. `Shift Type` carries those times on this
   site; where they have not been read, the shift is drawn by name alone rather
   than with a window invented for it.

   **Optional Holiday.** It is on their legend and there is no field on either
   side of this comparison that says a holiday is optional. The state exists in
   the key so the two legends line up and nothing is ever counted into it.
   --------------------------------------------------------------------------- */

import {
	resolveDayStatus, UNDECIDED_LEAVE,
	ABSENT, HOLIDAY, LEAVE_PENDING, ON_FLOOR, ON_LEAVE, PRESENT, UNMARKED,
} from "./rules.js";
import { autoOtMinutes, otCounts, otDay as otOf, shiftMinutes } from "./overtime.js";
// Called per row, never at load: the two modules import each other.
import { getAttendanceRatio } from "./attendanceratio.js";

/** The seven Factor HR prints under this screen, plus the two states this side
    can be in that theirs cannot show. `key` is what the dot is classed with;
    `label` is their word where they have one. */
export const ROSTER_STATES = [
	{ key: "full", label: "Fullday" },
	{ key: "partial", label: "Partial" },
	{ key: "absent", label: "Absent" },
	{ key: "leave", label: "Approved leave" },
	{ key: "unappr", label: "UnApproved" },
	{ key: "holiday", label: "Holiday" },
	{ key: "weekoff", label: "Weekoff" },
	{ key: "unmarked", label: "Not yet" },
];

/** `rules.js` decides; this only renames. The two vocabularies differ because
    theirs is about how a day is *paid* and `rules.js` is about what is *known*
    — `on_floor` is "still in" to the rule and "Partial" on their key, and they
    are the same day seen from two ends. */
const DISPLAY = {
	[PRESENT]: "full",
	[ON_FLOOR]: "partial",
	[ON_LEAVE]: "leave",
	[LEAVE_PENDING]: "unappr",
	[HOLIDAY]: "holiday",
	[UNMARKED]: "unmarked",
	[ABSENT]: "absent",
};

/** Every day of `YYYY-MM`, as `YYYY-MM-DD` strings.

    Built by counting rather than by stepping a `Date` through the month:
    `setDate(d + 1)` across a daylight-saving boundary can land on the same day
    twice, and this site runs where that does not happen — which is exactly the
    kind of assumption that survives until somebody deploys it somewhere it does
    not hold. */
export function daysOf(ym) {
	const [y, m] = String(ym || "").split("-").map(Number);
	if (!y || !m) return [];
	const last = new Date(y, m, 0).getDate();
	const out = [];
	for (let d = 1; d <= last; d++) {
		out.push(`${ym}-${String(d).padStart(2, "0")}`);
	}
	return out;
}

const DOUBLE_READ_MS = 10 * 60 * 1000;
const stampMs = (t) => Date.parse(String(t).replace(" ", "T"));

/** The punches of one day, earliest in and latest out.

    **Earliest and latest, not first and second.** A gate that double-reads puts
    four rows on a day, and a pair taken in arrival order would report the
    second read as the punch-out — a nine-hour day as four minutes.

    **The first punch is the in and the last is the out, whatever key was
    pressed** (16 November 2026, as the phone app's `pair` has since 1 October).
    Keys are pressed wrong: Hi-Tech's gate sent SACHIN THITHIO's 18:02 leaving
    as IN on four days of one week, and trusting the key drew each of them as
    "in, never out" while Factor HR, reading the same machine, paid them full.
    Which day a punch belongs to is settled before this, by `workDateOf`, so
    inside the day only the order is needed.

    A last punch within DOUBLE_READ_MS of the first is the same finger read
    twice, and the day keeps one side only: a missing leaving shown as missing
    gets corrected, and one hidden inside a full day does not. That one side is
    the in, unless every punch says OUT — a lone leaving is the only time the
    key is all there is to go on. */
export function dayPunches(rows) {
	/* A punch HR superseded on Attendance Regularization. It is kept — a
	   punch is evidence and is never deleted — but marked the way hrms's
	   shift job reads it, so the day is built without it. See
	   lib/punchedit.js. */
	const live = rows
		.filter((c) => c.time && !Number(c.skip_auto_attendance))
		.map((c) => ({ t: String(c.time), out: c.log_type === "OUT" }))
		.sort((a, b) => a.t.localeCompare(b.t));
	if (!live.length) return { inAt: "", outAt: "" };
	const first = live[0].t;
	const last = live[live.length - 1].t;
	if (stampMs(last) - stampMs(first) > DOUBLE_READ_MS) return { inAt: first, outAt: last };
	return live.every((c) => c.out) ? { inAt: "", outAt: last } : { inAt: first, outAt: "" };
}

/** `dayPunches` for the work day `iso`. Where the earliest punch it holds is
    the next morning's, the day has only a night's leaving (`workDateOf` moved
    it back), and that is an Out with its arrival missing — not somebody
    arriving at dawn. */
export function workDayPunches(rows, iso) {
	const p = dayPunches(rows);
	return p.inAt && p.inAt.slice(0, 10) > iso ? { inAt: "", outAt: p.outAt || p.inAt } : p;
}

const nextIso = (iso, n = 1) => {
	const d = new Date(iso + "T00:00:00");
	d.setDate(d.getDate() + n);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The day after `YYYY-MM-DD`, for a read that has to reach the morning a
    night shift ends on. */
export const dayAfter = (iso) => nextIso(iso, 1);
export const dayBefore = (iso) => nextIso(iso, -1);

/** The day a punch is worked for — its own date, or the day before.

    A night shift belongs to the day it started (CLAUDE.md §5). So when the
    shift of the day before runs past midnight, a punch before noon is that
    night's leaving and counts there. A typed IN is not moved: it says somebody
    arrived, and an arrival does not end last night.

    `shiftOn(iso)` is the Shift Type of a day, `{start_time, end_time}`, or
    null — without one a punch stays on its own date, which is where it was
    before this rule existed.

    `dayShift(iso)`, where given, is true on a day HR has put the person on a
    day shift by a dated Shift Assignment (`onDayShift`). That day's morning
    machine punch is its arrival and stays, whatever shift the day before had:
    RAJEN PHUKAN (MRP-044) was moved onto 08:30–20:30 from 7 December 2026,
    and his 08:26 gate punch was read as the end of a night (HR, 9 December
    2026). A typed OUT still goes back — it is HR or the phone saying the night
    ended then. */
export function workDateOf(punch, shiftOn, dayShift) {
	/* Placed already: a 24-hour shift's next-morning leaving, put on its
	   arrival's day by the machine that took it (lib/direction.js). */
	if (punch && punch.work_day) return punch.work_day;
	const t = String((punch && punch.time) || "");
	const iso = t.slice(0, 10);
	if (!iso || t.slice(11, 13) >= "12" || punch.log_type === "IN") return iso;
	if (dayShift && dayShift(iso) && !typedOut(punch)) return iso;
	const prev = nextIso(iso, -1);
	const w = shiftOn ? shiftOn(prev) : null;
	const s = clockMinutes(w && w.start_time);
	const e = clockMinutes(w && w.end_time);
	return s != null && e != null && e <= s ? prev : iso;
}

/** A leaving somebody typed — an OUT from the phone or a correction. The one
    key that is believed: a fingerprint machine's is not (`dayPunches`). */
const typedOut = (r) => Boolean(r) && r.log_type === "OUT" && !String(r.device_id || "").startsWith("BIO-");

/** True when a dated Shift Assignment puts `iso` on a day shift — one that
    starts before noon and ends the same day. HR's word for that day, which
    the punches are not let overrule (see `workDateOf`, `placeNightOuts`). The
    person's default shift does not count: it is what HR has *not* said. */
export function onDayShift(iso, assignments, windows) {
	const a = assignmentOn(iso, assignments);
	const w = a ? (windows || {})[a.shift_type] : null;
	const s = clockMinutes(w && w.start_time);
	const e = clockMinutes(w && w.end_time);
	return s != null && e != null && s < 12 * 60 && e > s;
}

/** Before this hour, a punch is the night's late leaving, not a morning arrival. */
export const LATE_OUT_BEFORE = "04:00";

/**
 * A punch after midnight, by somebody who worked the day before, ends that
 * day (17 November 2026, as Factor HR has it).
 *
 * In at 08:30 and out at 01:12 the next morning: Factor HR shows 08:30–01:12
 * on the first day. Left on its own date, 01:12 became the next day's
 * "arrival" and the first day lost its leaving — HPT-015, 069, 079, 095,
 * 099(BMS) and 108 in the first two weeks of November. So a punch before
 * LATE_OUT_BEFORE is placed on the previous day (`work_day`, which
 * `workDateOf` honours) when that person has a punch at or after
 * LATE_OUT_BEFORE on the previous day, whatever key was pressed. A night
 * shift's leaving is already placed by its shift window; this is for the
 * day worker who stayed late. Anything already placed is left alone.
 *
 * Any number of people, any order; hands back the same rows, those it moved
 * with `work_day` set. Anything that is not a list is handed back.
 */
export function placeLateOuts(rows) {
	if (!Array.isArray(rows)) return rows;
	const worked = new Set();
	for (const r of rows) {
		const t = String((r && r.time) || "");
		if (t.length >= 16 && t.slice(11, 16) >= LATE_OUT_BEFORE && !Number(r.skip_auto_attendance)) {
			worked.add(`${r.employee || ""}|${t.slice(0, 10)}`);
		}
	}
	return rows.map((r) => {
		const t = String((r && r.time) || "");
		if (!r || r.work_day || t.length < 16 || t.slice(11, 16) >= LATE_OUT_BEFORE) return r;
		const prev = nextIso(t.slice(0, 10), -1);
		return worked.has(`${r.employee || ""}|${prev}`) ? { ...r, work_day: prev } : r;
	});
}

/** From this hour, a day's only punch is read as a night's arrival. */
export const NIGHT_IN_FROM = "18:00";
const NIGHT_OUT_BEFORE = "12:00";

/**
 * A lone evening arrival is ended by the next morning's first punch (HR,
 * 8 December 2026: "how long each person worked must be shown for everyone").
 *
 * The 12-hour production workers rotate between days and nights on a shift
 * whose window is the day's (08:30–20:30), so `workDateOf` leaves a night's
 * morning leaving on its own date: HRI-047 in at 20:21 on Monday and out at
 * 08:33 on Tuesday read as two half days, neither with a duration. So where
 * the only punch of a day is at or after NIGHT_IN_FROM, the next day's first
 * punch, before noon, is placed on that day (`work_day`) and marked
 * `night_out`, which the report says beside it — this is a reading, and a
 * reader has to be able to see that it is one. It chains: the morning moved
 * back leaves that day's evening punch alone, which is the next night.
 *
 * What is not moved, each because the punch says otherwise:
 *   · a typed IN that is not off a fingerprint machine — a phone's or a
 *     correction's morning arrival is never last night's leaving (28 November
 *     2026); a machine's key is not believed, see `dayPunches`;
 *   · a day whose evening punches are all typed OUT — a lone leaving;
 *   · a morning on a day the site has already written with both its times
 *     (`settled(employee, iso)`), which is shown as the site has it;
 *   · a machine's morning punch on a day HR put the person on a day shift
 *     (`dayShift(employee, iso)`, a dated Shift Assignment): it is that day's
 *     arrival. MRP-044, 6–9 December 2026: a typed 20:30 IN on Sunday took
 *     Monday's 08:26, and each evening then took the next morning — his day
 *     shifts showed as 20:38→08:25 nights. Only a typed OUT that morning
 *     still ends the night.
 *
 * **Known wrong reading**: a day worker who misses the morning punch has a
 * lone evening punch too, and is read as nights until a day with no morning
 * punch. The punches cannot tell the two apart; the Remarks are what lets HR.
 *
 * Read-time only, after `placeLateOuts`; nothing on the site changes.
 */
export function placeNightOuts(rows, settled, dayShift) {
	if (!Array.isArray(rows)) return rows;
	const out = rows.slice();
	const clock = (r) => String(r.time).slice(11, 16);
	const byTime = (a, b) => String(out[a].time).localeCompare(String(out[b].time));
	const mine = new Map();
	out.forEach((r, i) => {
		if (!r || String(r.time || "").length < 16 || Number(r.skip_auto_attendance)) return;
		const k = r.employee || "";
		if (!mine.has(k)) mine.set(k, new Map());
		const day = r.work_day || String(r.time).slice(0, 10);
		const days = mine.get(k);
		if (!days.has(day)) days.set(day, []);
		days.get(day).push(i);
	});
	for (const [emp, days] of mine) {
		for (const day of [...days.keys()].sort()) {
			const here = days.get(day).sort(byTime);
			const next = dayAfter(day);
			const there = (days.get(next) || []).sort(byTime);
			if (!here.length || !there.length) continue;
			if (settled && (settled(emp, day) || settled(emp, next))) continue;
			const lone = here.every((i) => String(out[i].time).slice(0, 10) === day && clock(out[i]) >= NIGHT_IN_FROM)
				&& stampMs(out[here[here.length - 1]].time) - stampMs(out[here[0]].time) <= DOUBLE_READ_MS
				&& !here.every((i) => out[i].log_type === "OUT");
			if (!lone) continue;
			if (dayShift && dayShift(emp, next)) {
				const typed = there.filter((i) => !out[i].work_day && clock(out[i]) < NIGHT_OUT_BEFORE && typedOut(out[i]));
				for (const i of typed) out[i] = { ...out[i], work_day: day };
				days.set(next, there.filter((i) => !typed.includes(i)));
				continue;
			}
			const first = out[there[0]];
			const arrival = first.log_type === "IN" && !String(first.device_id || "").startsWith("BIO-");
			if (first.work_day || clock(first) >= NIGHT_OUT_BEFORE || arrival) continue;
			/* A double read of the leaving goes with it, or the second read
			   would be the next day's arrival. */
			const moved = there.filter((i) => !out[i].work_day && stampMs(out[i].time) - stampMs(first.time) <= DOUBLE_READ_MS);
			for (const i of moved) out[i] = { ...out[i], work_day: day, night_out: 1 };
			days.set(next, there.filter((i) => !moved.includes(i)));
		}
	}
	return out;
}

/** Every punch on the day it was worked for, as far as the punches alone can
    say: the late leaving, then the night's. One call, so no screen applies
    one rule and not the other. */
export const placeOuts = (rows, settled, dayShift) => placeNightOuts(placeLateOuts(rows), settled, dayShift);

/** Hours between two `YYYY-MM-DD HH:MM:SS` stamps, as `H:MM`.

    Their column reads `09:07` for nine hours and seven minutes, which is the
    same shape as a clock time and is not one — worth knowing before somebody
    compares it against Time In.

    **A part-minute counts as a whole one** (16 November 2026, asked for by HR):
    Factor HR shows 08:26:23 to 18:00:44 as 09:35, not 09:34, and so does this.
    Rounding up is also the safe direction — it can only credit the worker. */
const workedMinutes = (ms) => Math.ceil(ms / 60000);

export function spanHours(inAt, outAt) {
	if (!inAt || !outAt) return "";
	const a = Date.parse(String(inAt).replace(" ", "T"));
	const b = Date.parse(String(outAt).replace(" ", "T"));
	if (!isFinite(a) || !isFinite(b) || b <= a) return "";
	const mins = workedMinutes(b - a);
	return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

/** Which leave application covers a day, if any.

    **The most explanatory one, not the first one.** A day can carry more than
    one application — somebody applies, is refused, applies again and is
    granted — and `find` would take whichever the site listed first. That is
    usually the older one, which is usually the refused one, and a granted day
    would then read as absent on a screen somebody is paid from.

    So: granted beats undecided beats anything else, which is the same order
    `resolveDayStatus` weighs them in. Half days are not resolved here — the
    site records `half_day_date` and nothing on this screen has a column for
    half of one. */
function leaveOn(iso, leave) {
	const on = (leave || []).filter((r) =>
		String(r.from_date || "") <= iso && iso <= String(r.to_date || ""));
	if (!on.length) return null;
	return on.find((r) => r.status === "Approved")
		|| on.find((r) => UNDECIDED_LEAVE.includes(r.status))
		|| on[0];
}

/**
 * One person's month.
 *
 * `holidays` is the Holiday List child table as the site hands it over —
 * `{ holiday_date, description, weekly_off }` — which is where the weekly-off
 * half of the legend comes from. Nothing else on either side records that a
 * Sunday is a Sunday.
 *
 * `today` is passed rather than read, so a test does not have to freeze the
 * clock and a day is not "not yet" only because the suite ran before midnight.
 */
/** `"8:30:00"` → 510. Padded or not — this site stores one shift as `8:30:00`. */
export function clockMinutes(t) {
	const m = /^(\d{1,2}):(\d{2})/.exec(String(t || "").trim());
	return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Minutes as `4h 30m`, `18m` or `2h`, or "" for none. Words, not `H:MM`
    (HR, 30 November 2026): `0:18` beside `4:30` read as either minutes or
    hours, and overtime is paid on which. */
export function minutesText(m) {
	const total = Math.round(Number(m) || 0);
	if (total <= 0) return "";
	const h = Math.floor(total / 60);
	const mm = total % 60;
	return [h ? `${h}h` : "", mm ? `${mm}m` : ""].filter(Boolean).join(" ");
}

/** Late and early minutes for a day's pair against a shift window, and the
    hours worked. **No overtime** — since 16 September 2026 OT is only what HR
    enters (Employee Overtime, see `overtimeByDay`); a late punch-out is hours
    worked. Nothing is claimed for a pair whose out is not after its in. The
    six-hour ceiling keeps a night worker's evening punch from reading as nine
    hours late. */
export function dayMinutes(inAt, outAt, window) {
	const w = window || {};
	const start = clockMinutes(w.start_time);
	const end = clockMinutes(w.end_time);
	const inM = inAt ? clockMinutes(String(inAt).slice(11, 16)) : null;
	const outM = outAt ? clockMinutes(String(outAt).slice(11, 16)) : null;
	const a = inAt ? Date.parse(String(inAt).replace(" ", "T")) : NaN;
	const b = outAt ? Date.parse(String(outAt).replace(" ", "T")) : NaN;
	const work = isFinite(a) && isFinite(b) && b > a ? workedMinutes(b - a) : 0;
	const paired = work > 0;
	return {
		workMin: work,
		lateMin: start != null && inM != null && inM > start && inM - start < 360 ? inM - start : 0,
		earlyMin: end != null && outM != null && paired && outM < end && end - outM < 360 ? end - outM : 0,
	};
}

/** The paid overtime rows by day, `YYYY-MM-DD` → the row. Pending and
    rejected rows are left out: they are not overtime anybody is paid for
    (lib/overtime.js). */
export function overtimeByDay(rows) {
	const m = new Map();
	for (const r of (rows || []).filter(otCounts)) m.set(String(r.ot_date || "").slice(0, 10), r);
	return m;
}

/** The shift assignment covering a day, if any — the latest-starting one wins,
    which is what hrms does when two overlap. */
export function assignmentOn(iso, assignments) {
	return (assignments || [])
		.filter((a) => String(a.start_date) <= iso && (!a.end_date || iso <= String(a.end_date)))
		.sort((x, y) => String(y.start_date).localeCompare(String(x.start_date)))[0] || null;
}

export function monthRoster({ ym, punches, leave, holidays, corrections, shift, today, window, overtime, assignments, windows }) {
	const otDay = overtimeByDay(overtime);
	/* Every row, decided or not: a pending or rejected one is what stops the
	   punches' own figure from showing as waiting again. */
	const otAny = new Map((overtime || []).map((r) => [String(r.ot_date || "").slice(0, 10), r]));

	/* A night shift ends the next morning, and the day it belongs to is the
	   day it started (CLAUDE.md §5) — `workDateOf` moves that morning's
	   leaving back to it, typed OUT or a gate's undirected punch alike.
	   Without it a night worker reads as ½ on every day of the month: an in
	   with no out, and an out with no in. */
	const shiftOf = (iso) => {
		const a = assignmentOn(iso, assignments);
		return a ? (windows || {})[a.shift_type] || null : window;
	};
	const dayShift = (iso) => onDayShift(iso, assignments, windows);
	const byDay = new Map();
	for (const c of placeOuts(punches || [], null, (emp, iso) => dayShift(iso))) {
		const d = workDateOf(c, shiftOf, dayShift);
		if (!d) continue;
		if (!byDay.has(d)) byDay.set(d, []);
		byDay.get(d).push(c);
	}

	const hol = new Map();
	for (const h of holidays || []) {
		hol.set(String(h.holiday_date || "").slice(0, 10), h);
	}

	const ar = new Map();
	for (const r of corrections || []) {
		ar.set(String(r.attendance_date || "").slice(0, 10), r);
	}

	const rows = daysOf(ym).map((iso) => {
		const mine = byDay.get(iso) || [];
		const { inAt, outAt } = workDayPunches(mine, iso);
		const h = hol.get(iso);
		const lv = leaveOn(iso, leave);

		const status = resolveDayStatus({
			hasPunchIn: Boolean(inAt),
			hasPunchOut: Boolean(outAt),
			leaveStatus: lv ? lv.status : "",
			isHoliday: Boolean(h),
			isPastDay: iso < today,
		});

		/* A weekly off is a holiday to the rule and a different colour on the
		   key, so the split happens here rather than in `rules.js` — that
		   function decides whether somebody is absent, and a Sunday and Diwali
		   are the same answer to that question. */
		/* Sunday is the week off, list or no list, and stays one for somebody
		   who punched on it — two or three companies work Sundays (HR, 26
		   November 2026). Only what is shown changes: `status` is still the
		   rule's answer, and the punches and times stay on the day. */
		const weekOff = (h && h.weekly_off) || isSunday(iso);
		/* "1" or "1/2" (lib/attendanceratio.js). A past day with only a
		   punch-in, or only a punch-out, is Absent to the rule and to payroll
		   (HR, 17 November 2026), but this register draws it ½ and counts it
		   under ½ (HR, 9 December 2026): somebody was there, and the cell says
		   what to correct. `status` stays the rule's answer. */
		const ratio = getAttendanceRatio(mine);
		const display = weekOff ? "weekoff"
			: status === ABSENT && ratio === "1/2" ? "partial"
				: DISPLAY[status];

		/* A dated Shift Assignment beats the default shift for its days. */
		const asg = assignmentOn(iso, assignments);
		const dayShift = asg ? asg.shift_type : shift;
		const dayWindow = asg ? (windows || {})[asg.shift_type] || null : window;

		return {
			iso,
			status,
			display,
			/* A worked Sunday reads OT, and is still counted as the week off
			   it is — see `workedOffDay`. */
			offWorked: workedOffDay(iso, h, status === PRESENT),
			shift: dayShift,
			assigned: Boolean(asg),
			inAt,
			outAt,
			/* "1" or "1/2" (lib/attendanceratio.js): an incomplete past day is drawn ½ above. */
			ratio,
			hours: spanHours(inAt, outAt),
			/* Against the shift's window, where one was given — see dayMinutes. */
			...dayMinutes(inAt, outAt, dayWindow),
			/* Overtime is what HR granted for the day, and nothing else. */
			otMin: otDay.has(iso) ? Math.round(Number(otDay.get(iso).hours || 0) * 60) : 0,
			/* The same, to the second, for the OT clock — totals stay in minutes. */
			otSec: otDay.has(iso) ? Math.round(Number(otDay.get(iso).hours || 0) * 3600) : 0,
			otEntry: otDay.get(iso) || null,
			/* Overtime the punches earned and nobody has decided yet (asked for
			   21 Nov 2026: shown and approved here, not only on Daily Detail).
			   Same rule as Daily Detail's (lib/overtime.js); never paid until
			   approved. */
			...(() => {
				const mm = dayMinutes(inAt, outAt, dayWindow);
				const auto = autoOtMinutes(mm.workMin || 0, shiftMinutes(dayWindow));
				const od = otOf(otAny.get(iso) || null, auto);
				/* Every minute past the shift's own length, shown on every day by
				   itself (asked for 21 Nov 2026) — before the 30-minute minimum
				   and the half-hour rounding that decide what may be paid. */
				const len = shiftMinutes(dayWindow);
				const extra = len && mm.workMin > len ? mm.workMin - len : 0;
				return { otPendingMin: od.pendingMin, otAutoMin: auto, otState: od.state, otExtraMin: extra };
			})(),
			/* Every punch of the day, so a row that looks wrong can be opened
			   rather than argued about. A double-read shows as four stamps. */
			punches: mine.length,
			holiday: h ? h.description || "" : "",
			leave: lv || null,
			ar: ar.get(iso) || null,
		};
	});

	const counts = {};
	for (const st of ROSTER_STATES) counts[st.key] = 0;
	for (const r of rows) counts[r.display] = (counts[r.display] || 0) + 1;
	/* Inside `weekoff`, not beside it: the states still add up to the month. */
	counts.offWorked = rows.filter((r) => r.offWorked).length;
	/* The month's time, beside its days: hours worked, overtime, and how many
	   days started late and ended early. */
	counts.workMin = rows.reduce((a, r) => a + r.workMin, 0);
	counts.otMin = rows.reduce((a, r) => a + r.otMin, 0);
	counts.lateDays = rows.filter((r) => r.lateMin > 0).length;
	counts.lateMin = rows.reduce((a, r) => a + r.lateMin, 0);
	counts.earlyDays = rows.filter((r) => r.earlyMin > 0).length;
	counts.earlyMin = rows.reduce((a, r) => a + r.earlyMin, 0);

	return { rows, counts };
}

/* ---------------------------------------------------------------------------
   Everybody's month, a row per person and a column per day.

   The register HR reads before picking anybody. It is `monthRoster` run once
   per person over one read of everybody's punches — not a second opinion about
   what a day was. A cell here and the row the same person's month draws must
   agree, and running the same function is the only way that stays true.
   --------------------------------------------------------------------------- */

/** What a cell prints. Short, because thirty-one of them sit in a row — and
    every code is spelled out in the legend and in the cell's title, because a
    letter alone is identity by memory. "Not yet" prints nothing: a future day
    with a dot in it reads as data. */
export const REGISTER_CODE = {
	full: "P", partial: "½", absent: "A", leave: "L",
	unappr: "L?", holiday: "H", weekoff: "WO", unmarked: "",
};

/** A worked Sunday on the key: drawn in a worked day's colour, with its own letters. */
export const OT_STATE = { key: "full ot", label: "Sunday OT" };

/** A day's state, and the code its cell prints — OT for a worked Sunday. */
export const stateOf = (d) => (d.offWorked ? OT_STATE
	: ROSTER_STATES.find((x) => x.key === d.display) || ROSTER_STATES[7]);
export const registerCode = (d) => (d.offWorked ? OT_DAY : REGISTER_CODE[d.display]);

const byEmployee = (rows) => {
	const m = new Map();
	for (const r of rows || []) {
		if (!m.has(r.employee)) m.set(r.employee, []);
		m.get(r.employee).push(r);
	}
	return m;
};

/**
 * One `monthRoster` per person.
 *
 * `holidaysOf(emp)` rather than one list, because the calendar belongs to the
 * person — their own where the record names one, otherwise their company's —
 * and a group-wide register spans companies whose holidays differ.
 */
export function monthRegister({ ym, people, punches, leave, corrections, holidaysOf, today, windowOf, overtime }) {
	const o = byEmployee(overtime);
	const p = byEmployee(punches);
	const l = byEmployee(leave);
	const c = byEmployee(corrections);
	return (people || []).map((emp) => ({
		emp,
		...monthRoster({
			ym,
			punches: p.get(emp.name) || [],
			leave: l.get(emp.name) || [],
			corrections: c.get(emp.name) || [],
			holidays: holidaysOf ? holidaysOf(emp) : [],
			shift: emp.default_shift || "",
			today,
			window: windowOf ? windowOf(emp) : null,
			overtime: o.get(emp.name) || [],
		}),
	}));
}

/** Whether `YYYY-MM-DD` is a Sunday — the group's week off. */
export function isSunday(iso) {
	const d = new Date(String(iso || "").slice(0, 10) + "T00:00:00");
	return !Number.isNaN(d.getTime()) && d.getDay() === 0;
}

/** What a worked Sunday prints, on every screen and file. */
export const OT_DAY = "OT";

/**
 * A Sunday somebody worked reads OT, for everybody (HR, 8 December 2026).
 *
 * **A word and nothing else.** Since 26 November 2026 a punched Sunday is
 * still the week off, with its times kept; this only says OT where that said
 * WO. The day is counted as it was, and it adds no OT hours — those are the
 * approved Employee Overtime rows (lib/overtime.js). So this is asked beside
 * the day's status, never instead of it.
 *
 * A weekly off on the person's own list counts the same, for a list whose
 * off day is not Sunday. A half day or a lone punch is not OT: it keeps the
 * word that gets it corrected.
 *
 * @param {string} iso
 * @param {object} [holiday] the day's Holiday List row, if it has one
 * @param {boolean} worked   a full day: both punches, or Present on the site
 */
export function workedOffDay(iso, holiday, worked) {
	return Boolean(worked) && (isSunday(iso) || Boolean(holiday && Number(holiday.weekly_off)));
}
