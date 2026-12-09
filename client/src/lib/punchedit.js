/* ---------------------------------------------------------------------------
   Editing a day's Time In and Time Out on Attendance Regularization.

   Asked for on 16 September 2026: every punch-in and punch-out on the month
   editable, in place. What "edit" is allowed to mean here is fixed by two rules
   this repo does not bend (CLAUDE.md §5, lib/write.js):

     · **Attendance is never written.** The day is rebuilt from punches.
     · **A punch is never deleted or rewritten.** It is evidence, and the
       machine's copy may already be gone.

   So an edit is three things, all traceable:

     1. an `Employee Attendance Regularization`, raised as Pending Approval
        with the reason typed — the record of who asked for what and why.
        Nothing below happens until somebody else approves it
        (features/approvals/decide.js, since 17 September 2026);
     2. on approval, the new punch, `device_id` REG-<user>, the same spelling an approved
        correction writes (features/approvals/decide.js);
     3. the punches the new time replaces, **marked** `skip_auto_attendance`
        rather than removed — the flag hrms's shift job already honours, so
        the day is built without them and they stay on the record.

   Only the punches that would still win are marked. The day's Time In is its
   first punch and its Time Out its last, whatever key was pressed (16 November
   2026), so moving the in earlier needs nothing marked; moving it later has to
   set aside every IN before the new time, or the old one still wins. Time Out
   mirrors that with every punch after it — a leaving punched as IN included.

   **Any time may be typed** (22 October 2026, asked for by HR). A Time Out at
   or before the Time In is the next morning — a night shift, which belongs to
   the day it started (CLAUDE.md §5) — and sets aside the day's own OUTs. A side
   left empty is **cleared**: its punches are set aside, as above, and none is
   written; api/punchedit.js leaves a comment on each saying who and why.

   **The punch-out has a date of its own** (4 December 2026, Factor HR's form:
   Punch In Date and Punch Out Date beside the two times). It is worked out
   from the times and the day's shift by `outDayFor`, and HR may still pick
   it; `editPlan` takes it as `next.outDay`. Without one, the old reading
   above stands.

   Everything here is pure, so the plan can be tested without a site.
   --------------------------------------------------------------------------- */

import { clockMinutes, dayPunches } from "./roster.js";

const hhmm = (t) => String(t || "").slice(11, 16);
const at = (day, v) => `${day} ${v}:00`;

/** The calendar day after `YYYY-MM-DD`, worked in UTC so no clock change moves it. */
export function nextDay(day) {
	const d = new Date(`${day}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + 1);
	return d.toISOString().slice(0, 10);
}
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** How near the shift's start an arrival has to be to have come for that
    shift. Four hours either side: a late or an early one, never the morning
    of a night worker who came in for a day's work instead. */
const CAME_FOR_SHIFT_MIN = 4 * 60;

/**
 * The date a punch-out time falls on — the day itself, or the next morning.
 *
 * Factor HR works this out as the times are typed, and so does this (asked
 * for 4 December 2026: "if the punch-out is the next morning, calculate it").
 * Two readings move it to the next morning:
 *
 *   · **an out at or before the in.** Nobody leaves before they arrive, so it
 *     is a night shift's leaving, or a day that ran past midnight;
 *   · **a morning out on a shift that ends the next day** — a night shift, or
 *     Manna Tyre Retreads' 24-hour 09:00–08:59 (lib/direction.js). That worker
 *     is in at 09:00 and out at 09:10 the next morning: an out *after* the in
 *     on the clock, and still the next day. It counts when the in came for that
 *     shift, or there is no in to say otherwise. Before noon, the same line
 *     `workDateOf` (lib/roster.js) draws for a machine's punch.
 *
 * Anything else is the day itself. HR can still change the date on the form;
 * this is only where it starts.
 *
 * @param {string} day      `YYYY-MM-DD`, the day being corrected
 * @param {string} inTime   `HH:MM`, or "" for no punch-in
 * @param {string} outTime  `HH:MM`, or "" for no punch-out
 * @param {{start_time: string, end_time: string}|null} window  the day's shift, if known
 * @returns {string} `YYYY-MM-DD`
 */
export function outDayFor(day, inTime, outTime, window) {
	const o = TIME.test(String(outTime || "")) ? clockMinutes(outTime) : null;
	if (o == null) return day;
	const i = TIME.test(String(inTime || "")) ? clockMinutes(inTime) : null;
	if (i != null && o <= i) return nextDay(day);

	if (!endsNextDay(window) || o >= 12 * 60) return day;
	if (i == null) return nextDay(day);
	const gap = Math.abs(i - clockMinutes(window.start_time));
	return Math.min(gap, 1440 - gap) <= CAME_FOR_SHIFT_MIN ? nextDay(day) : day;
}

/**
 * Whether a shift runs past midnight — a night shift, or a 24-hour one.
 *
 * Only such a shift takes a next-morning punch back to the day it started:
 * the site's shift job matches a punch to the shift whose hours hold it, and
 * so does the month here (`workDateOf`, lib/roster.js). A next-morning out on
 * a day shift counts on the next day, which is why the form says so. Since
 * 1 December 2026 HR gives every night shift by hand (rota.NIGHT_FROM_PUNCH
 * on the site), so nothing gives it for them.
 */
export function endsNextDay(window) {
	const s = clockMinutes(window && window.start_time);
	const e = clockMinutes(window && window.end_time);
	return s != null && e != null && e <= s;
}

/**
 * The punches that belong to the work day `day` — what an edit or an approval
 * of that day may read and set aside (HR, 9 December 2026).
 *
 * A night shift's day is not its calendar date. 3 Dec on 20:30–04:30 starts
 * at 20:36 on 3 Dec and ends the morning of 4 Dec; the 04:30 punch on the
 * morning of 3 Dec is **2 Dec's** leaving. Reading the calendar date, saving
 * 3 Dec's punch-out set that one aside too, and 2 Dec lost its out — "when I
 * change a punch-out, the other punch-outs change".
 *
 * So for somebody on a night shift (`night`: their shift ends the next day,
 * `endsNextDay`), the day's own punches are those on `day` from the
 * line on, and those on the next morning before it. The line is noon — the
 * same line `workDateOf` (lib/roster.js) draws — or, for an arrival before
 * 16:00, four hours before it, so a 24-hour shift in at 09:00 keeps its
 * arrival. Anything earlier is the night before, and is never touched here.
 * A day shift keeps its calendar date, as before — moving a day worker's day
 * to a night still sets aside that day's punches.
 *
 * @param {string} day  `YYYY-MM-DD`
 * @param {object[]} punches  read from the day and the next (`time` `YYYY-MM-DD HH:MM:SS`)
 * @param {string} inTime  `HH:MM` or a full stamp, the day's arrival; "" for none
 * @param {boolean} night  the day ends the next morning
 */
export function ownPunches(day, punches, inTime, night) {
	const rows = punches || [];
	if (!night) return rows.filter((c) => String(c.time || "").slice(0, 10) === day);
	const line = nightLine(inTime);
	const next = nextDay(day);
	return rows.filter((c) => {
		const t = String(c.time || "");
		const d = t.slice(0, 10);
		const hm = t.slice(11, 16);
		return (d === day && hm >= line) || (d === next && hm < line);
	});
}

/** Where a night's own day begins: noon, or four hours before an earlier arrival. */
function nightLine(inTime) {
	const m = clockMinutes(String(inTime || "").length > 5 ? String(inTime).slice(11, 16) : inTime);
	if (m == null) return "12:00";
	const at = Math.max(0, Math.min(12 * 60, m - CAME_FOR_SHIFT_MIN));
	return `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
}

/**
 * Minutes from a punch-in on `day` to a punch-out on `outDay`, or null when
 * either time is missing. Negative when the out is before the in — the form
 * says so rather than showing a figure.
 */
export function spanMinutes(day, inTime, outDay, outTime) {
	if (!TIME.test(String(inTime || "")) || !TIME.test(String(outTime || ""))) return null;
	const a = Date.parse(`${day}T${inTime}:00Z`);
	const b = Date.parse(`${outDay || day}T${outTime}:00Z`);
	return isFinite(a) && isFinite(b) ? Math.round((b - a) / 60000) : null;
}

/**
 * What saving one row would write.
 *
 * @param {string} day   `YYYY-MM-DD`
 * @param {object[]} punches  the day's punches as read (`name`, `time`, `log_type`, `skip_auto_attendance`)
 * @param {{in: string, out: string, outDay?: string, night?: boolean}} next  `HH:MM`, or "" to clear that side;
 *        `outDay` is the Punch Out Date — the day itself or the next — when the form gives one;
 *        `night` that the person's shift ends the next day (`ownPunches`)
 * @returns {{ok: boolean, why: string, add: {log_type, time}[], skip: {name, time, log_type}[], requestedIn: string, requestedOut: string, changed: boolean, overnight: boolean, cleared: {in: boolean, out: boolean}}}
 */
export function editPlan(day, punches, next) {
	/* The work day's own punches, never the night before's (`ownPunches`):
	   `next.night` is the person's shift ending the next day. */
	const typedIn = TIME.test(String(next.in || "").trim()) ? String(next.in).trim() : "";
	const live = ownPunches(day, punches, typedIn, Boolean(next.night))
		.filter((c) => !Number(c.skip_auto_attendance));
	const ins = live.filter((c) => c.log_type !== "OUT");
	const outs = live.filter((c) => c.log_type === "OUT");
	const t19 = (c) => String(c.time).slice(0, 19);
	/* What the page shows for the day — its first punch and its last, whatever
	   key was pressed (lib/roster.js `dayPunches`, 16 November 2026) — so a
	   leaving punched as IN is the Time Out being edited. */
	const cur = dayPunches(live);
	const keyOf = (t) => (live.find((c) => String(c.time) === t) || {}).log_type || "";

	const wantIn = String(next.in || "").trim();
	const wantOut = String(next.out || "").trim();
	const out = { ok: false, why: "", add: [], skip: [], requestedIn: "", requestedOut: "", changed: false, overnight: false, cleared: { in: false, out: false } };

	if (wantIn && !TIME.test(wantIn)) return { ...out, why: "Punch In Time is not a time." };
	if (wantOut && !TIME.test(wantOut)) return { ...out, why: "Punch Out Time is not a time." };
	/* The out's date: the form's Punch Out Date where it gives one, otherwise
	   the next morning for an out at or before the in — the one reading of it
	   that is a shift. A day already ending past midnight is read the same way,
	   so saving it again unchanged writes nothing. */
	const given = String(next.outDay || "").slice(0, 10);
	if (wantOut && given && given !== day && given !== nextDay(day)) {
		return { ...out, why: "Punch Out Date is the day itself or the next morning." };
	}
	const outDay = !wantOut ? day : given || (wantIn && wantOut <= wantIn ? nextDay(day) : day);
	if (wantIn && wantOut && at(outDay, wantOut) <= at(day, wantIn)) {
		return { ...out, why: "Punch Out is not after Punch In — for a night shift, the Punch Out Date is the next day." };
	}
	const overnight = outDay > day;

	/* A side left on its own keeps only its key to go on (`dayPunches`): a lone
	   IN reads as an arrival and a lone OUT as a leaving. So a lone side whose
	   punch carries the other key is rewritten with the right one, or clearing
	   the other side would turn it round. */
	const inChanged = wantIn !== hhmm(cur.inAt)
		|| Boolean(wantIn && !wantOut && cur.inAt && keyOf(cur.inAt) === "OUT");
	const outChanged = overnight || wantOut !== hhmm(cur.outAt)
		|| Boolean(wantOut && !wantIn && cur.outAt && keyOf(cur.outAt) !== "OUT");
	if (!inChanged && !outChanged) return { ...out, why: "Nothing changed." };

	const skip = (side, rows) => rows.forEach((c) => out.skip.push({ ...c, side }));
	/* The in that stays: the new one, or the punch already there. */
	const keptIn = wantIn ? (inChanged ? at(day, wantIn) : t19({ time: cur.inAt })) : "";

	if (inChanged) {
		if (wantIn) {
			const t = at(day, wantIn);
			if (!ins.some((c) => t19(c) === t)) out.add.push({ log_type: "IN", time: t });
			out.skip.push(...ins.filter((c) => t19(c) < t).map((c) => ({ ...c, side: "in" })));
		} else {
			skip("in", ins);
		}
	}
	if (outChanged) {
		if (wantOut) {
			const t = at(outDay, wantOut);
			if (!outs.some((c) => t19(c) === t)) out.add.push({ log_type: "OUT", time: t });
			/* Overnight, every OUT on the day itself is earlier than the new one
			   and would still end the day there. A punch keyed IN after the new
			   out — or, overnight, after the in — would be read as the out
			   instead, so it goes too. An OUT before the in is not touched: it
			   may be last night's leaving. */
			skip("out", outs.filter((c) => overnight || t19(c) > t));
			skip("out", ins.filter((c) => (overnight ? keptIn && t19(c) > keptIn : t19(c) > t)));
		} else {
			skip("out", outs);
			skip("out", ins.filter((c) => keptIn && t19(c) > keptIn));
		}
	}
	/* One punch, set aside once, under the side that took it first. */
	const seen = new Set();
	out.skip = out.skip.filter((c) => !seen.has(c.name) && seen.add(c.name));
	if (!out.add.length && !out.skip.length) return { ...out, why: "Nothing changed." };

	return {
		...out,
		ok: true,
		changed: true,
		overnight,
		night: Boolean(next.night),
		cleared: {
			in: inChanged && !wantIn && out.skip.some((c) => c.side === "in"),
			out: outChanged && !wantOut && out.skip.some((c) => c.side === "out"),
		},
		skip: out.skip.map((c) => ({ name: c.name, time: c.time, log_type: c.log_type || "IN", side: c.side })),
		requestedIn: wantIn ? at(day, wantIn) : "",
		requestedOut: wantOut ? at(outDay, wantOut) : "",
	};
}

/**
 * The punches an approved correction replaces: every live IN before the
 * requested Time In, and every live punch after the requested Time Out on its
 * day — an IN as well as an OUT, because the day's last punch is its out
 * whatever key was pressed (16 November 2026), and a leaving punched as IN
 * would otherwise still end the day. On a same-day correction an OUT before
 * the Time In is not replaced: it may be last night's leaving. A side the request leaves empty
 * replaces nothing — that is a missed punch being added, not a time being
 * moved.
 *
 * @param {object[]} punches  the day's punches (`name`, `time`, `log_type`, `skip_auto_attendance`)
 * @param {string} requestedIn  `YYYY-MM-DD HH:MM:SS` or ""
 * @param {string} requestedOut `YYYY-MM-DD HH:MM:SS` or ""
 * @returns {{name, time, log_type}[]}
 */
export function supersededBy(punches, requestedIn, requestedOut) {
	const t = (c) => String(c.time || "").slice(0, 19);
	/* An out on a later day than the punch — a night shift's — replaces every
	   OUT on that punch's day, not only the later ones. On a night shift the
	   caller passes the day's own punches (`ownPunches`, 9 Dec 2026), so the
	   night before's leaving on the same date is not among them. */
	return (punches || [])
		.filter((c) => !Number(c.skip_auto_attendance))
		.filter((c) => (c.log_type === "OUT"
			? Boolean(requestedOut) && (t(c) > requestedOut || requestedOut.slice(0, 10) > t(c).slice(0, 10))
			: (Boolean(requestedIn) && t(c) < requestedIn)
				|| (Boolean(requestedOut) && t(c) > requestedOut && t(c).slice(0, 10) === requestedOut.slice(0, 10))))
		.map((c) => ({ name: c.name, time: c.time, log_type: c.log_type || "IN" }));
}
