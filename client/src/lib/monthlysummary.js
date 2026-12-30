/* ---------------------------------------------------------------------------
   Monthly Summary Attendance — one row per person per month, in the columns HR
   asked for on 30 December 2026: Emp Code, Name, Shift, In, Out, Present Days,
   Absent Days, CL, HD, OT, WH, HO and Actual Time. HR had the shift's name
   taken off that morning, when its column cut it short, and asked for it back.

   Built on `dailyRows` — the same one row per person per day that Daily Detail
   and Monthly Basic both read — so this report cannot disagree with either
   about what a day was. Nothing here is a second opinion; it counts what
   `dailyRows` already decided.

   **A day is counted once.** The status the site wrote comes first, and only a
   day with no such status is a week off (WH) or a festival (HO). A Sunday the
   site wrote as Present was counted in both Present and the week off until
   30 December 2026, so the row came to more days than the month has, and
   anybody paying Present + WH off it paid that Sunday twice.

   **CL is the leave, by day.** Approved Casual Leave only, half on its half
   day, and nothing on a week off or a festival inside the leave, which is how
   hrms takes it off the balance. An application still Open has not happened
   yet as far as a month is concerned.

   **OT is the approved hours**, the ones that are paid. Overtime waiting for
   approval is on the OT Report and is not in this figure.

   **Standard Working Hours is derived, not stored**, and is read by Monthly
   Basic. Nothing on this site holds a person's monthly quota, so it is read
   back out of their own numbers: the shift's own span (`Shift Type.start_time`/
   `end_time`) times how many days they are paid for. "Paid for" here is Present
   days plus half of any Half Day — the same weight Monthly Basic's Payable
   column gives them (`MB_PAID`). A leave or a holiday adds nothing to it: there
   is no policy to say what a paid leave day's hours should be, and inventing a
   number here would be a second, disagreeing engine. */

import { clockOf, dailyRows, hm, minutesOf } from "./dailydetail.js";
import { periodOf } from "./format.js";
import { LEAVE_TYPE_NAME } from "./monthlyleave.js";
import { halfDayOn } from "./roster.js";

const hmSigned = (mins) => (mins < 0 ? "-" + hm(-mins) : hm(mins) || "0:00");

/** A Shift Type's own daily span, in minutes — end minus start, wrapped past
    midnight for a night shift. Null when the shift or its times are unknown,
    which a report reads as "no quota to compare against" rather than zero. */
function shiftDayMinutes(shiftName, windows) {
	const w = (windows || {})[shiftName];
	if (!w) return null;
	const s = minutesOf(w.start_time);
	const e = minutesOf(w.end_time);
	if (s == null || e == null) return null;
	let mins = e - s;
	if (mins <= 0) mins += 24 * 60;
	return mins;
}

/** "Day" or "Night", read off a shift's own start time — nothing on Shift
    Type says which it is. The same cut as a punch-in's (`periodOf`), so a
    shift and the people who punch in for it are never called two things. */
export function shiftPeriod(shiftName, windows) {
	const w = (windows || {})[shiftName];
	return w ? periodOf(w.start_time) : "";
}

/** Approved Casual Leave on one day: 1, ½ on its half day, 0 for none. */
function casualLeaveOn(iso, leaveRows) {
	const l = (leaveRows || []).find((r) => {
		const from = String(r.from_date || "").slice(0, 10);
		const to = String(r.to_date || "").slice(0, 10) || from;
		return r.leave_type === LEAVE_TYPE_NAME && r.status === "Approved" && from && from <= iso && iso <= to;
	});
	if (!l) return 0;
	return halfDayOn(l, iso) ? 0.5 : 1;
}

/** The shift a month's row is headed by: the one most of the days they punched
    were on, since a dated shift can run the whole month over a default nobody
    changed. Their default when it ties, and when nothing was punched. */
function monthShift(rows, own) {
	const days = new Map();
	for (const r of rows) if (r.shift && (r.in || r.out)) days.set(r.shift, (days.get(r.shift) || 0) + 1);
	let best = own || "";
	for (const [name, n] of days) if (n > (days.get(best) || 0)) best = name;
	return best;
}

/**
 * The report's rows, one per person.
 *
 * @param {object} a - everything `dailyRows` takes; `leave` is read a second
 *   time here, for its type
 * @returns {object[]}
 */
export function monthlySummaryRows({ people, from, to, attendance, punches, leave, overtime, holidaysOf, windows, today }) {
	const { rows: dayRows } = dailyRows({
		people, from, to, attendance, punches, leave, overtime, holidaysOf, windows, today, limit: 100000,
	});

	const byEmp = new Map();
	for (const r of dayRows) {
		const k = r.emp.name;
		if (!byEmp.has(k)) byEmp.set(k, []);
		byEmp.get(k).push(r);
	}
	const leaveOf = new Map();
	for (const l of leave || []) {
		if (!leaveOf.has(l.employee)) leaveOf.set(l.employee, []);
		leaveOf.get(l.employee).push(l);
	}

	const out = [];
	for (const e of people || []) {
		const rows = byEmp.get(e.name) || [];
		const theirs = leaveOf.get(e.name);
		let P = 0, HD = 0, WH = 0, HO = 0, AB = 0, CL = 0, otMin = 0, actualMs = 0;
		for (const r of rows) {
			if (r.status === "Present" || r.status === "Work From Home") P++;
			else if (r.status === "Half Day") {
				HD++;
				/* The half they were not here for. */
				CL += Math.min(casualLeaveOn(r.date, theirs), 0.5);
			} else if (r.status === "Absent") AB++;
			else if (r.dayType === "weekoff") WH++;
			else if (r.dayType === "holiday") HO++;
			else if (r.status === "On Leave") CL += casualLeaveOn(r.date, theirs);
			otMin += r.otMin || 0;
			actualMs += r.ms || 0;
		}

		const shift = monthShift(rows, e.default_shift);
		const shiftWindow = (windows || {})[shift] || {};
		const dayMin = shiftDayMinutes(e.default_shift, windows);
		const payableDays = P + HD * 0.5;
		const standardMin = dayMin != null ? Math.round(dayMin * payableDays) : null;
		const actualMin = Math.round(actualMs / 60000);
		const deficitMin = standardMin != null ? actualMin - standardMin : null;

		out.push({
			emp: e,
			/* Without a window written into the name: some disagree with the one
			   the site runs (see shiftLabel), and In and Out are beside it. */
			shift: shift.replace(/\s*\([^()]*\)$/, ""),
			shiftIn: clockOf(shiftWindow.start_time),
			shiftOut: clockOf(shiftWindow.end_time),
			P, AB, CL, HD, WH, HO,
			OT: hm(otMin) || "0:00",
			actualHours: hm(actualMin) || "0:00",
			standardHours: standardMin != null ? hm(standardMin) || "0:00" : "—",
			deficitHours: deficitMin != null ? hmSigned(deficitMin) : "—",
			actualPerDay: P ? hm(Math.round(actualMin / P)) || "0:00" : "—",
			standardPerDay: dayMin != null ? hm(dayMin) || "0:00" : "—",
		});
	}
	return out;
}
