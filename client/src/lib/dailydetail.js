/* ---------------------------------------------------------------------------
   Daily Detail Attendance Report — one row per person per day, from what the
   site actually holds.

   Until 16 September 2026 this report read `s.checkins`, which the first load
   fills with **today's punches only**, so every other day in the range came out
   with no In, no Out and a dash for status — while the site had the whole
   month. It now reads, for the range:

     Attendance       the day as hrms's shift job decided it — status, in and
                      out, working hours, late entry — **the source of truth
                      wherever a submitted row exists**;
     Employee Checkin for days the job has not processed yet (today, or a day
                      whose shift is not rostered), paired the way the roster
                      pairs them and skipping punches HR set aside;
     Leave Application and the holiday list (the person's, else the company's),
                      to say why a day with no punch is not an absence.

   Pure: no store, no network, so every number here can be argued in a test.
   --------------------------------------------------------------------------- */

import { getAttendanceRatio, isAutoPunch, ratioFromTimes } from "./attendanceratio.js";
import { resolveDayStatus, ABSENT, HOLIDAY, LEAVE_PENDING, ON_FLOOR, ON_LEAVE, PRESENT, UNMARKED } from "./rules.js";
import { OT_DAY, halfDayOn, isWeekOff, minutesText, placeOuts, workDateOf, workDayPunches, workedOffDay } from "./roster.js";
import { periodOf } from "./format.js";
import { CORRECTION_PREFIX } from "./punchplace.js";
import { autoOtMinutes, otDay, shiftMinutes } from "./overtime.js";

const two = (n) => String(n).padStart(2, "0");
const ymdOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** `"8:30:00"` or `"08:30"` → minutes after midnight, or null. The site stores
    this shift's start as `8:30:00`, without the leading zero, so slicing the
    string reads it as `8:30:` and every late figure off it is wrong. */
export function minutesOf(t) {
	const m = /^(\d{1,2}):(\d{2})/.exec(String(t || "").trim());
	return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** A datetime's clock time in minutes, or null. */
const stampMinutes = (v) => (v ? minutesOf(String(v).slice(11, 16)) : null);

/** `"8:30:00"` → `"08:30"`. */
export const clockOf = (t) => {
	const m = minutesOf(t);
	return m == null ? "" : `${two(Math.floor(m / 60))}:${two(m % 60)}`;
};

/** Minutes as `H:MM`, or "" for none. What the rows carry, because the Excel
    and PDF export are Factor HR's layout and a spreadsheet sums `H:MM`. */
export const hm = (mins) => (mins > 0 ? `${Math.floor(mins / 60)}:${two(Math.round(mins % 60))}` : "");

/** The columns that hold a duration, not a time of day. */
export const DURATION_HEADS = new Set(["Work Duration", "Late Coming By", "Early Going By", "Overtime"]);

/** A duration cell as the screen says it (HR, 30 November 2026): every `H:MM`
    in it as `4h 30m`, `18m` or `2h`, so minutes and hours cannot be misread.
    `1:20 (3 days)` is `1h 20m (3 days)`; a dash stays a dash. */
export const durationWords = (text) =>
	String(text).replace(/\b(\d+):(\d{2})\b/g, (all, h, m) => minutesText(Number(h) * 60 + Number(m)) || "0m");

/** Minutes between two `YYYY-MM-DD HH:MM:SS` stamps; null when out is not after in.
    A part-minute counts as a whole one, as on Factor HR and `spanHours`. */
function spanMinutes(a, b) {
	if (!a || !b) return null;
	const x = Date.parse(String(a).replace(" ", "T"));
	const y = Date.parse(String(b).replace(" ", "T"));
	return isFinite(x) && isFinite(y) && y > x ? Math.ceil((y - x) / 60000) : null;
}

const STATUS_WORD = {
	[PRESENT]: "Present", [ON_FLOOR]: "In Only", [ON_LEAVE]: "On Leave",
	[LEAVE_PENDING]: "Leave Applied", [ABSENT]: "Absent", [UNMARKED]: "—",
};

function leaveOn(iso, rows) {
	const on = (rows || []).filter((r) => String(r.from_date) <= iso && iso <= String(r.to_date));
	return on.find((r) => r.status === "Approved") || on.find((r) => r.status === "Open") || on[0] || null;
}

/** A day with one side of a pair only: a missed punch, the MSP Report's.
    Somebody in today and not out yet is still at work, not missing one. */
export const missedPunchOn = (r, today) => Boolean(r.in) !== Boolean(r.out) && !(r.date === today && r.in);

const byEmp = (rows) => {
	const m = new Map();
	for (const r of rows || []) {
		if (!m.has(r.employee)) m.set(r.employee, []);
		m.get(r.employee).push(r);
	}
	return m;
};

/** Punches as `employee|day`, by the day each was worked for: a night shift's
    morning leaving counts on the night it began (`workDateOf`). The shift is
    the one hrms recorded for the day where it has, else the one HR gave for the
    date where the caller read those (`shiftOn`), else the person's own. */
export function punchesByWorkDay({ people, punches, attendance, windows, shiftOn: dated }) {
	const who = new Map((people || []).map((e) => [e.name, e]));
	const shiftOf = new Map((attendance || []).filter((r) => Number(r.docstatus) === 1)
		.map((r) => [r.employee + "|" + String(r.attendance_date).slice(0, 10), r.shift]));
	const byDay = new Map();
	for (const c of placeOuts(punches || [])) {
		const e = who.get(c.employee);
		const shiftOn = (iso) => (windows || {})[shiftOf.get(c.employee + "|" + iso) || (dated && e && dated(e, iso)) || (e && e.default_shift) || ""] || null;
		const k = c.employee + "|" + workDateOf(c, shiftOn);
		if (!byDay.has(k)) byDay.set(k, []);
		byDay.get(k).push(c);
	}
	return byDay;
}

/** What was regularized on each day, as the Regularized column says it (HR, 2
    January 2027): which of the times shown is a correction's, or Yes for a day
    with a correction behind it whose time is not the one shown.

    The side is read off the punch the correction wrote, not off the correction:
    that carries both times as typed, the one nobody changed among them. A side
    HR cleared left no correction and no punch, so it cannot be told here. */
function regularizedOn(punches, corrections) {
	const at = (who, t) => `${who}|${String(t || "").slice(0, 19)}`;
	const wrote = new Set((punches || [])
		.filter((c) => String(c.device_id || "").startsWith(CORRECTION_PREFIX) && !Number(c.skip_auto_attendance))
		.map((c) => at(c.employee, c.time)));
	const days = new Set((corrections || []).map((c) => c.employee + "|" + String(c.attendance_date).slice(0, 10)));
	return (who, iso, inAt, outAt) => [inAt && wrote.has(at(who, inAt)) && "In", outAt && wrote.has(at(who, outAt)) && "Out"]
		.filter(Boolean).join(" & ") || (days.has(who + "|" + iso) ? "Yes" : "");
}

/**
 * The report's rows.
 *
 * @param {object} a
 * @param {object[]} a.people      Employee rows, already filtered
 * @param {string} a.from, a.to    `YYYY-MM-DD`
 * @param {object[]} a.attendance  submitted Attendance rows
 * @param {object[]} a.punches     Employee Checkin rows
 * @param {object[]} a.leave       Leave Application rows
 * @param {(e) => object[]} a.holidaysOf  the holiday rows that apply to a person
 * @param {object} a.windows       Shift Type by name: `{start_time, end_time}`
 * @param {string} a.today
 * @param {number[]} [a.dow]       weekdays to keep, `Date.getDay` numbering
 * @param {string} [a.punch]       "req" working days only, "not" holidays only
 * @param {number} [a.limit]
 * @param {(e, iso) => string} [a.shiftOn]  the shift HR gave for a date, for a
 *   day the site has not written yet; without it that day is the default's
 * @param {object[]} [a.corrections]  Employee Attendance Regularization rows that were approved
 */
export function dailyRows({ people, from, to, attendance, punches, leave, holidaysOf, windows, today, dow = [], punch = "", limit = 1500, overtime, shiftOn, corrections }) {
	const regularized = regularizedOn(punches, corrections);
	/* Overtime (18 Nov 2026): the punches' OT is shown as pending, and only an
	   approved Employee Overtime row is paid — see lib/overtime.js. */
	const otRow = new Map((overtime || []).map((r) => [r.employee + "|" + String(r.ot_date).slice(0, 10), r]));
	if (!from || !to || to < from) return { rows: [], capped: 0, bad: true };
	const att = new Map();
	for (const r of attendance || []) {
		if (Number(r.docstatus) !== 1) continue;
		att.set(r.employee + "|" + String(r.attendance_date).slice(0, 10), r);
	}
	/* The fallback only, used where hrms has not written the day. Grouped by
	   calendar day instead, a night's leaving was the next day's In, and the
	   day read as a Day arrival at 08:30. */
	const byDay = punchesByWorkDay({ people, punches, attendance, windows, shiftOn });
	const lv = byEmp(leave);

	const rows = [];
	let capped = 0;
	for (const e of people || []) {
		const hol = new Map((holidaysOf ? holidaysOf(e) : []).map((h) => [String(h.holiday_date).slice(0, 10), h]));
		const joined = String(e.date_of_joining || "").slice(0, 10);
		const left = String(e.relieving_date || "").slice(0, 10);
		for (const d = new Date(from + "T00:00:00"); ymdOf(d) <= to; d.setDate(d.getDate() + 1)) {
			const iso = ymdOf(d);
			/* Only the days somebody worked here (18 Nov 2026): not before they
			   joined, and not after the date they were deactivated or left. A
			   day outside those was being drawn as Absent, which is what payroll
			   is read off. */
			if (joined && iso < joined) continue;
			if (left && iso > left) continue;
			const h = hol.get(iso);
			/* Sunday is the week off — list or no list, punched or not (HR, 26
			   November 2026); the punches stay on the row as In and Out. */
			const weekOff = isWeekOff(iso, h);
			if (dow.length && !dow.includes(d.getDay())) continue;
			if (punch === "req" && h) continue;
			if (punch === "not" && !h) continue;
			if (rows.length >= limit) { capped++; continue; }

			const a = att.get(e.name + "|" + iso);
			const shiftName = (a && a.shift) || (shiftOn && shiftOn(e, iso)) || e.default_shift || "";
			const w = (windows || {})[shiftName] || {};
			const startM = minutesOf(w.start_time);
			const endM = minutesOf(w.end_time);

			let inAt = "";
			let outAt = "";
			let status;
			let source;
			let lateFlag = false;
			let punchedAbsent = false;
			if (a) {
				inAt = a.in_time || "";
				outAt = a.out_time || "";
				status = a.status || "—";
				source = "attendance";
				lateFlag = Boolean(Number(a.late_entry));
				/* The site's row says nothing about a time it has not got — an
				   Absent marked before the person's punches had a shift (17 Nov
				   2026), or a 0-hour Present off a Strict shift — so the punches
				   fill what it left blank (21 Nov 2026). The status stays the
				   site's, which is what payroll reads; an Absent with punches
				   under it is counted apart, as a day to rebuild. */
				if (!inAt || !outAt) {
					const p = workDayPunches(byDay.get(e.name + "|" + iso) || [], iso);
					if (!inAt) inAt = p.inAt;
					if (!outAt) outAt = p.outAt;
					punchedAbsent = status === "Absent" && Boolean(p.inAt || p.outAt);
				}
			} else {
				const p = workDayPunches(byDay.get(e.name + "|" + iso) || [], iso);
				inAt = p.inAt;
				outAt = p.outAt;
				const l = leaveOn(iso, lv.get(e.name));
				const st = resolveDayStatus({
					hasPunchIn: Boolean(inAt), hasPunchOut: Boolean(outAt),
					leaveStatus: l ? l.status : "", isHoliday: Boolean(h), isPastDay: iso < today,
				});
				status = weekOff ? "Weekly Off" : st === HOLIDAY ? h.description || "Holiday" : STATUS_WORD[st];
				/* An OUT with no IN is still somebody who was there. */
				if (!inAt && outAt && status === "Absent") status = "Out Only";
				source = inAt || outAt ? "punches" : "";
			}

			/* A pair whose out is not after its in — a night worker's morning out
			   matched to the evening in, which hrms has done on this site — has no
			   duration. The times are shown as read; the hours are not invented. */
			let mins = spanMinutes(inAt, outAt);
			if (a && Number(a.working_hours) > 0) mins = Math.round(Number(a.working_hours) * 60);
			const crossed = Boolean(inAt && outAt && spanMinutes(inAt, outAt) == null);

			const inM = stampMinutes(inAt);
			const outM = stampMinutes(outAt);
			/* A day the attendance policy read on the site (19 Nov 2026) carries
			   its own figures, and those are the ones payroll is paid from — so
			   they are shown, not worked out again here. A day made before the
			   policy existed has no punch count on it and is worked out as before. */
			const judged = Boolean(a) && Number(a.custom_punch_count) > 0;
			const late = judged ? Number(a.custom_late_minutes) || 0
				: startM != null && inM != null && inM > startM && inM - startM < 360 ? inM - startM : 0;
			const early = judged ? Number(a.custom_early_minutes) || 0
				: endM != null && outM != null && !crossed && outM < endM && endM - outM < 360 ? endM - outM : 0;
			if (judged && Number(a.custom_net_hours) > 0) mins = Math.round(Number(a.custom_net_hours) * 60);
			const otR = otRow.get(e.name + "|" + iso);
			/* A pair with no duration earns no automatic OT: its hours are not
			   known, and OT off a guess is pay off a guess. Under a policy the
			   site's own figure is the one, nought included.

			   A week off is Time In to Time Out whatever the policy or hrms made
			   of the hours (HR, 28 December 2026) — the register's own figure, so
			   the two screens cannot offer different OT for one Sunday. */
			const auto = weekOff ? autoOtMinutes(spanMinutes(inAt, outAt) || 0, null, true)
				: judged && a.custom_attendance_policy ? Number(a.custom_ot_minutes) || 0
				: crossed ? 0 : autoOtMinutes(mins || 0, shiftMinutes(w));
			const od = otDay(otR, auto, weekOff);
			const ot = od.paidMin;
			/* A Sunday worked reads OT (HR, 8 December 2026). `status` is not
			   touched — the site's where it wrote the day, Weekly Off where it
			   did not — so no count and no pay moves with the word. */
			const offWorked = workedOffDay(iso, h,
				a ? status === "Present" || status === "Work From Home" : Boolean(inAt && outAt) && !crossed);

			/* How much of the day leave covers: all of it, or the half somebody
			   was not here for. A leave day with no application read is a whole one. */
			const lvOn = leaveOn(iso, lv.get(e.name));
			const leaveDays = status === "Half Day" ? (lvOn && lvOn.status === "Approved" ? 0.5 : 0)
				: status === "On Leave" || status === STATUS_WORD[LEAVE_PENDING] ? (halfDayOn(lvOn, iso) ? 0.5 : 1)
					: 0;

			rows.push({
				emp: e,
				date: iso,
				leaveDays,
				shift: shiftName,
				shiftWindow: startM != null && endM != null ? `${clockOf(w.start_time)}-${clockOf(w.end_time)}` : "",
				in: inAt ? String(inAt).slice(11, 16) : "",
				/* Day or Night off the punch-in's own clock. A day with no in
				   but a leaving the next morning is a night whose arrival is
				   missing — it can only have one because its shift ran past
				   midnight. */
				period: inAt ? periodOf(inAt) : outAt && String(outAt).slice(0, 10) > iso ? "Night" : "",
				out: outAt ? String(outAt).slice(11, 16) : "",
				/* The whole stamps: a night's leaving is on the next day's date. */
				inStamp: inAt || "",
				outStamp: outAt || "",
				/* The punch object, not the time — In Location opens it on a map. */
				inAt: (byDay.get(e.name + "|" + iso) || [])
					.filter((c) => c.log_type !== "OUT" && !Number(c.skip_auto_attendance))
					.sort((x, y) => String(x.time).localeCompare(String(y.time)))[0] || null,
				work: mins ? hm(mins) : "",
				ms: mins ? mins * 60000 : 0,
				late: hm(late) || (lateFlag ? "late" : ""),
				lateMin: late,
				early: hm(early),
				earlyMin: early,
				/* The site's policy read the day, so its minutes are the answer. */
				judged,
				ot: hm(ot),
				otMin: ot,
				otEntry: otR || null,
				/* Waiting for approval — shown, never paid. */
				otPending: hm(od.pendingMin),
				otPendingMin: od.pendingMin,
				otAutoMin: od.autoMin,
				otState: od.state,
				crossed,
				status,
				offWorked,
				/* What a screen prints for the day. */
				statusText: offWorked ? OT_DAY : status,
				/* "1" or "1/2" beside the status, never in a count (lib/attendanceratio.js):
				   off the day's punches where an auto one is among them, otherwise off the
				   first in and last out shown — the site's where it wrote the day. */
				ratio: (byDay.get(e.name + "|" + iso) || []).some(isAutoPunch)
					? getAttendanceRatio(byDay.get(e.name + "|" + iso))
					: ratioFromTimes(inAt, outAt),
				regularized: regularized(e.name, iso, inAt, outAt),
				weekOff,
				dayType: weekOff ? "weekoff" : h ? "holiday" : "",
				source,
				punchedAbsent,
				/* The policy's own words for the day, when it read it. */
				exceptions: judged ? a.custom_exceptions || "" : "",
				policyNote: judged ? a.custom_policy_note || "" : "",
				missedPunch: judged ? Number(a.custom_missed_punch) === 1 : false,
				msp: missedPunchOn({ date: iso, in: inAt, out: outAt }, today),
			});
		}
	}
	return { rows, capped, bad: false };
}

/** Month Wise: the same rows, one per person per month. */
export function monthRollup(rows) {
	const m = new Map();
	for (const r of rows) {
		const key = r.emp.name + "|" + r.date.slice(0, 7);
		const g = m.get(key) || { emp: r.emp, month: r.date.slice(0, 7), days: 0, off: 0, hol: 0, punched: 0,
			present: 0, absent: 0, leave: 0, half: 0, ms: 0, lateMin: 0, earlyMin: 0, otMin: 0, otPendingMin: 0, lateDays: 0 };
		g.days++;
		if (r.dayType === "weekoff") g.off++;
		else if (r.dayType === "holiday") g.hol++;
		if (r.in || r.out) g.punched++;
		if (r.status === "Present" || r.status === "Work From Home") g.present++;
		if (r.status === "Half Day") g.half++;
		if (r.status === "Absent") g.absent++;
		if (r.status === "On Leave") g.leave++;
		if (r.lateMin || r.late === "late") g.lateDays++;
		g.ms += r.ms || 0;
		g.lateMin += r.lateMin || 0;
		g.earlyMin += r.earlyMin || 0;
		g.otMin += r.otMin || 0;
		g.otPendingMin += r.otPendingMin || 0;
		m.set(key, g);
	}
	return [...m.values()].map((g) => ({
		...g,
		working: g.days - g.off - g.hol,
		work: g.ms ? hm(Math.round(g.ms / 60000)) : "",
		late: g.lateMin ? `${hm(g.lateMin)} (${g.lateDays} days)` : "",
		early: hm(g.earlyMin),
		ot: hm(g.otMin),
		otPending: hm(g.otPendingMin),
	}));
}

/**
 * What one person's days come to, for the line under them in the Excel
 * (lib/fhreport.js `dailyDetailSheet`).
 *
 * Every day goes in once, in Monthly Summary's order — the status the site
 * wrote first, then the week off or the festival — so the two cannot pay one
 * Sunday twice. A half day is ½ here and ½ in leave or absent, as Factor HR
 * counts it: the six figures always add up to the days. A day not over, or
 * not reached yet, is in none of them. Leave applied for is leave, as the tiles
 * over this report count it. `msp` is how many days miss a punch, and is beside
 * the others, not one of them: those days are already in the rest.
 */
export function dayTotals(rows) {
	const n = { present: 0, half: 0, leave: 0, off: 0, holiday: 0, absent: 0, msp: 0, otMin: 0 };
	for (const r of rows) {
		if (r.status === "Present" || r.status === "Work From Home") n.present++;
		else if (r.status === "Half Day") {
			n.half += 0.5;
			n.leave += r.leaveDays || 0;
			n.absent += 0.5 - (r.leaveDays || 0);
		} else if (r.status === "Absent" || r.status === "Out Only") n.absent++;
		else if (r.dayType === "weekoff") n.off++;
		else if (r.dayType === "holiday") n.holiday++;
		else if (r.status === "On Leave" || r.status === "Leave Applied") {
			n.leave += r.leaveDays;
			n.absent += 1 - r.leaveDays;
		}
		if (r.msp) n.msp++;
		n.otMin += r.otMin || 0;
	}
	return n;
}

/** The figures over Daily Detail: what the days came to. A day with one punch
    is counted as a missed punch — In Only or Out Only — not as an absence; leave
    applied for counts as leave, as Monthly Basic's tile counts it. */
export function daySummary(rows) {
	const n = { people: new Set(), days: rows.length, present: 0, absent: 0, half: 0, leave: 0, late: 0, missed: 0, off: 0, punchedAbsent: 0 };
	for (const r of rows) {
		n.people.add(r.emp.name);
		if (r.status === "Present" || r.status === "Work From Home") n.present++;
		else if (r.status === "Absent") n.absent++;
		else if (r.status === "Half Day") n.half++;
		else if (r.status === "On Leave" || r.status === "Leave Applied") n.leave++;
		else if (r.status === "In Only" || r.status === "Out Only") n.missed++;
		if (r.punchedAbsent) n.punchedAbsent++;
		if (r.dayType) n.off++;
		if (r.lateMin || r.late === "late") n.late++;
	}
	return { ...n, people: n.people.size };
}
