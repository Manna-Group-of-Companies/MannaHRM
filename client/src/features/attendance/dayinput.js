import { useEffect } from "react";

import { loadDda, loadShiftWindows } from "@/api/attendance";
import { reportInput } from "@/data/reports";
import { punchesByWorkDay } from "@/lib/dailydetail";
import { todayIso } from "@/lib/format";
import { onBooks, scoped } from "@/lib/scope";
import { getState, useApp } from "@/store";

/* ---------------------------------------------------------------------------
   What Present, In / Out Count and Head Count read for the day they are asked
   about (23 December 2026).

   They read the store's `checkins`, which is today's punches and nothing
   older, so any other date came out as nobody at work. This is Daily Detail's
   own read and its own work day, so a night worker's 08:00 leaving is on the
   night it ends and not on the next day, and Present cannot name somebody
   Absent names for the same date.

   Leave is the approved applications covering the day. The store's list is the
   approval queue — open applications only — which counted undecided leave as
   leave and approved leave as not in.
   --------------------------------------------------------------------------- */

/** The input for one day off the store: `ready` once both reads are in, and
    `err` when the site refused one, because "nobody punched" and "the punches
    could not be read" are opposite findings. */
export function dayInputFrom(s, day) {
	const base = reportInput(s, "attendance");
	const d = s.ddaData;
	const ready = Boolean(day) && d.key === `${day}|${day}|` && d.state === "ok"
		&& (s.shiftWindowState === "ok" || s.shiftWindowState === "none");
	if (!ready) return { ready, err: "", input: { ...base, checkins: [], leave: [] } };
	const people = scoped(s).filter((e) => onBooks(e, day));
	const checkins = [];
	for (const [k, list] of punchesByWorkDay({ people, punches: d.punches, attendance: d.attendance, windows: s.shiftWindows })) {
		if (!k.endsWith("|" + day)) continue;
		/* A punch HR set aside is not counted on any page. */
		for (const c of list) if (!Number(c.skip_auto_attendance)) checkins.push({ ...c, work_day: day });
	}
	return { ready, err: d.err, input: { ...base, rows: people, checkins, leave: d.leave.filter((l) => l.status === "Approved") } };
}

/* Today is read again each time it is opened, as punches are still arriving;
   so is a day the site refused, which would otherwise stay refused. */
const read = (day) => Promise.all([loadShiftWindows(),
	loadDda(day, day, "", day === todayIso() || Boolean(getState().ddaData.err))]);

/** The day's input, read when the day changes; `day` empty reads nothing. */
export function useDayInput(day) {
	const s = useApp();
	useEffect(() => { if (day) void read(day); }, [day]);
	return dayInputFrom(s, day);
}

/** The same, for the Download report dialog. Throws the site's refusal. */
export async function readDayInput(day) {
	if (!day) throw new Error("Pick a date.");
	await read(day);
	const r = dayInputFrom(getState(), day);
	if (r.err) throw new Error(r.err);
	if (!r.ready) throw new Error("The day is still being read. Try again.");
	return r.input;
}
