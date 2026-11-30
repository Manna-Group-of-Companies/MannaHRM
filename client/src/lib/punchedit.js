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
   earliest IN, so moving it earlier needs nothing marked; moving it later has
   to set aside every IN before the new time, or the old one still wins. Time
   Out mirrors that with the latest OUT.

   **Any time may be typed** (22 October 2026, asked for by HR). A Time Out at
   or before the Time In is the next morning — a night shift, which belongs to
   the day it started (CLAUDE.md §5) — and sets aside the day's own OUTs. A side
   left empty is **cleared**: its punches are set aside, as above, and none is
   written; api/punchedit.js leaves a comment on each saying who and why.

   Everything here is pure, so the plan can be tested without a site.
   --------------------------------------------------------------------------- */

import { fromMachine } from "@/lib/direction";

const hhmm = (t) => String(t || "").slice(11, 16);
const at = (day, v) => `${day} ${v}:00`;

/** The calendar day after `YYYY-MM-DD`, worked in UTC so no clock change moves it. */
export function nextDay(day) {
	const d = new Date(`${day}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + 1);
	return d.toISOString().slice(0, 10);
}
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * What saving one row would write.
 *
 * @param {string} day   `YYYY-MM-DD`
 * @param {object[]} punches  the day's punches as read (`name`, `time`, `log_type`, `skip_auto_attendance`)
 * @param {{in: string, out: string}} next  `HH:MM`, or "" to clear that side
 * @param {string} [now]  `YYYY-MM-DD HH:MM:SS`; a time after it is refused
 * @returns {{ok: boolean, why: string, add: {log_type, time}[], skip: {name, time, log_type}[], requestedIn: string, requestedOut: string, changed: boolean, overnight: boolean, cleared: {in: boolean, out: boolean}}}
 */
export function editPlan(day, punches, next, now = "") {
	const live = (punches || []).filter((c) => String(c.time || "").slice(0, 10) === day
		&& !Number(c.skip_auto_attendance));
	const ins = live.filter((c) => c.log_type !== "OUT");
	const outs = live.filter((c) => c.log_type === "OUT");
	const curIn = ins.map((c) => c.time).sort()[0] || "";
	const curOut = outs.map((c) => c.time).sort().slice(-1)[0] || "";

	const wantIn = String(next.in || "").trim();
	const wantOut = String(next.out || "").trim();
	const out = { ok: false, why: "", add: [], skip: [], requestedIn: "", requestedOut: "", changed: false, overnight: false, cleared: { in: false, out: false } };

	if (wantIn && !TIME.test(wantIn)) return { ...out, why: "Time In is not a time." };
	if (wantOut && !TIME.test(wantOut)) return { ...out, why: "Time Out is not a time." };
	/* An out at or before the in is the next morning: the one reading of it that
	   is a shift. A day already ending past midnight is read the same way, so
	   saving it again unchanged writes nothing. */
	const overnight = Boolean(wantIn && wantOut && wantOut <= wantIn);
	const outDay = overnight ? nextDay(day) : day;

	const inChanged = wantIn !== hhmm(curIn);
	const outChanged = overnight || wantOut !== hhmm(curOut);
	if (!inChanged && !outChanged) return { ...out, why: "Nothing changed." };

	if (inChanged) {
		if (wantIn) {
			const t = at(day, wantIn);
			if (!ins.some((c) => String(c.time).slice(0, 19) === t)) out.add.push({ log_type: "IN", time: t });
			out.skip.push(...ins.filter((c) => String(c.time).slice(0, 19) < t));
		} else {
			out.skip.push(...ins);
		}
	}
	if (outChanged) {
		if (wantOut) {
			const t = at(outDay, wantOut);
			if (!outs.some((c) => String(c.time).slice(0, 19) === t)) out.add.push({ log_type: "OUT", time: t });
			/* Overnight, every OUT on the day itself is earlier than the new one
			   and would still end the day there. */
			out.skip.push(...outs.filter((c) => overnight || String(c.time).slice(0, 19) > t));
		} else {
			out.skip.push(...outs);
		}
	}
	if (!out.add.length && !out.skip.length) return { ...out, why: "Nothing changed." };

	/* A time that has not come yet is a slip, most often PM for AM; the site
	   refuses it too (HR, 30 November 2026). */
	const early = now ? notYetHappened(wantIn ? at(day, wantIn) : "", wantOut ? at(outDay, wantOut) : "", now) : "";
	if (early) return { ...out, why: early };

	return {
		...out,
		ok: true,
		changed: true,
		overnight,
		cleared: { in: inChanged && !wantIn && ins.length > 0, out: outChanged && !wantOut && outs.length > 0 },
		skip: out.skip.map((c) => ({ name: c.name, time: c.time, log_type: c.log_type || "IN" })),
		requestedIn: wantIn ? at(day, wantIn) : "",
		requestedOut: wantOut ? at(outDay, wantOut) : "",
	};
}

/** Two punches the same way this close together are one finger read twice. */
const DOUBLE_READ_MS = 10 * 60 * 1000;

/**
 * The punches an approved correction replaces. **The time asked for becomes
 * the day's** (HR, 30 November 2026: approving Paul Sunny's 09:30 left his own
 * 12:01 punch-in as the day's). Set aside, never deleted:
 *
 *  · every live IN before the requested Time In, every live OUT after the
 *    requested Time Out — they would still win;
 *  · the day's own arrival when it is later than the In asked for — the punch
 *    being corrected — and the day's own leaving when it is earlier than the
 *    Out asked for; only those, so a lunch-return IN stays part of the day;
 *  · the second read of either, within ten minutes.
 *
 * A side the request leaves empty replaces nothing. An OUT before the day's
 * first arrival is the night before's leaving and is left alone. The same rule
 * as `replaced_by_correction` in manna_hr/correctiontime.py, which the site
 * runs on approval; the two are held to the same cases by their tests.
 *
 * @param {object[]} punches  the day's punches (`name`, `time`, `log_type`, `skip_auto_attendance`, `device_id`)
 * @param {string} requestedIn  `YYYY-MM-DD HH:MM:SS` or ""
 * @param {string} requestedOut `YYYY-MM-DD HH:MM:SS` or ""
 * @returns {{name, time, log_type}[]}
 */
export function supersededBy(punches, requestedIn, requestedOut) {
	const t = (c) => String(c.time || "").replace("T", " ").slice(0, 19);
	const wantIn = String(requestedIn || "").replace("T", " ").slice(0, 19);
	const wantOut = String(requestedOut || "").replace("T", " ").slice(0, 19);
	const isOut = (c) => c.log_type === "OUT";
	const live = (punches || [])
		.map(fromMachine)
		.filter((c) => !Number(c.skip_auto_attendance) && t(c) && t(c) !== wantIn && t(c) !== wantOut)
		.sort((a, b) => t(a).localeCompare(t(b)));
	const taken = new Set();
	const take = (c) => taken.add(c);
	const twinReads = (first, rest) => {
		for (const c of rest) {
			if (isOut(c) !== isOut(first)) break;
			if (Math.abs(Date.parse(t(c).replace(" ", "T")) - Date.parse(t(first).replace(" ", "T"))) > DOUBLE_READ_MS) break;
			take(c);
		}
	};

	if (wantIn) {
		for (const c of live) if (!isOut(c) && t(c) < wantIn) take(c);
		const later = live.filter((c) => t(c) > wantIn && t(c).slice(0, 10) === wantIn.slice(0, 10)
			&& (!wantOut || t(c) < wantOut));
		if (later.length && !isOut(later[0])) {
			take(later[0]);
			twinReads(later[0], later.slice(1));
		}
	}
	if (wantOut) {
		const dayOf = (wantIn || wantOut).slice(0, 10);
		const firstIn = (live.find((c) => !isOut(c) && t(c).slice(0, 10) === dayOf && t(c) < wantOut) || {}).time;
		const start = [wantIn, firstIn ? t({ time: firstIn }) : ""].filter(Boolean).sort()[0] || "";
		for (const c of live) {
			if (!isOut(c) || (start && t(c) < start)) continue;
			/* A night shift's Out lands on the next day: every OUT on an earlier
			   calendar day than it is this day's own. */
			if (t(c) > wantOut || (start && t(c).slice(0, 10) < wantOut.slice(0, 10))) take(c);
		}
		const earlier = live.filter((c) => start && start < t(c) && t(c) < wantOut);
		if (earlier.length && isOut(earlier[earlier.length - 1])) {
			const leaving = earlier[earlier.length - 1];
			take(leaving);
			twinReads(leaving, earlier.slice(0, -1).reverse());
		}
	}
	return live.filter((c) => taken.has(c))
		.map((c) => ({ name: c.name, time: c.time, log_type: c.log_type || "IN" }));
}

/** How far past now a requested time may be, for a clock that drifts. */
const FUTURE_GRACE_MS = 5 * 60 * 1000;

const ampm = (stamp) => {
	const h = Number(stamp.slice(11, 13));
	return `${h % 12 || 12}:${stamp.slice(14, 16)} ${h >= 12 ? "PM" : "AM"}`;
};

/**
 * Why a correction may not ask for these times yet, or "". Nobody punched at
 * a time that has not come; 9:30 PM for 9:30 AM is a slip on a 12-hour dial,
 * so the sentence names the morning it probably meant. The site refuses the
 * same (`not_yet_happened` in manna_hr/correctiontime.py); this says it first.
 *
 * @param {string} requestedIn  `YYYY-MM-DD HH:MM:SS` or ""
 * @param {string} requestedOut `YYYY-MM-DD HH:MM:SS` or ""
 * @param {string} now  `YYYY-MM-DD HH:MM:SS`, the site's local time
 */
export function notYetHappened(requestedIn, requestedOut, now) {
	const at = (s) => Date.parse(String(s || "").replace(" ", "T").slice(0, 19));
	const limit = at(now) + FUTURE_GRACE_MS;
	if (Number.isNaN(limit)) return "";
	for (const [label, v] of [["punch-in", requestedIn], ["punch-out", requestedOut]]) {
		const s = String(v || "").replace("T", " ").slice(0, 19);
		const when = at(s);
		if (Number.isNaN(when) || when <= limit) continue;
		const day = `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`;
		let said = `The ${label} time ${ampm(s)} on ${day} has not come yet.`;
		if (Number(s.slice(11, 13)) >= 12 && when - 12 * 3600 * 1000 <= limit) {
			const h = String(Number(s.slice(11, 13)) - 12).padStart(2, "0");
			said += ` Did you mean ${ampm(`${s.slice(0, 11)}${h}${s.slice(13)}`)}?`;
		}
		return said;
	}
	return "";
}
