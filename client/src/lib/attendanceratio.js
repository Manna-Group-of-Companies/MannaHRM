/* ---------------------------------------------------------------------------
   A day's attendance ratio: "1" for a complete punch record, "1/2" for an
   incomplete one (HR, 9 December 2026).

   **Shown, never counted.** The day's status is unchanged — a past day with a
   punch-in and no punch-out is still Absent to the site and to payroll
   (lib/rules.js `resolveDayStatus`, HR 17 November 2026) — and no total adds
   the ratio up. "1/2" is a badge beside the status, so an incomplete day is
   seen and corrected, not paid differently. Decided by HR on 9 December 2026.

   The four cases:
     1. a punch-in, no punch-out, and no auto punch-out after it   → "1/2"
     2. only auto-generated punches, no real one                    → "1/2"
     3. a punch-out with no punch-in                                → "1/2"
     4. a punch-in and a punch-out (real or auto)                   → "1"
   No punch at all is "" — an absence, not half a day (HR, 9 December 2026).

   **First in, last out.** The day's punches are read by `dayPunches`
   (lib/roster.js): the earliest is the in and the latest the out, whatever key
   was pressed, and a second read of the same finger is one punch.

   **A night is already one day.** Callers pass the work day's punches, with a
   night shift's next-morning leaving already placed on the day it started
   (`workDateOf`), so a timestamp order is the whole of midnight here.

   **Auto punches.** Nothing on this site writes one today. One is a punch
   flagged `auto` / `is_auto`, or one whose device is `AUTO…`; it can close a
   real day (case 4) but never makes one on its own (case 2).
   --------------------------------------------------------------------------- */

import { dayPunches } from "./roster.js";

export const RATIO_FULL = "1";
export const RATIO_HALF = "1/2";

/** Whether a punch was generated rather than punched. */
export function isAutoPunch(c) {
	if (!c) return false;
	return Number(c.auto) === 1 || c.auto === true || Number(c.is_auto) === 1 || c.is_auto === true
		|| /^AUTO/i.test(String(c.device_id || ""));
}

/**
 * The ratio of one person's one work day, from its punches.
 *
 * @param {{time: string, log_type?: string, device_id?: string, auto?: any, is_auto?: any, skip_auto_attendance?: any}[]|null|undefined} punches
 * @returns {"1"|"1/2"|""} "" when the day has no punch
 */
export function getAttendanceRatio(punches) {
	const live = (Array.isArray(punches) ? punches : [])
		.filter((c) => c && c.time && !Number(c.skip_auto_attendance));
	if (!live.length) return "";
	const real = live.filter((c) => !isAutoPunch(c));
	if (!real.length) return RATIO_HALF; // 2: only auto
	const { inAt, outAt } = dayPunches(real);
	if (inAt && outAt) return RATIO_FULL; // 4: in and out
	if (inAt) {
		/* 4 with an auto out, else 1. */
		const closed = live.some((c) => isAutoPunch(c) && String(c.time).slice(0, 19) > String(inAt).slice(0, 19));
		return closed ? RATIO_FULL : RATIO_HALF;
	}
	return RATIO_HALF; // 3: out, no in
}

/** The same, from a day's first-in and last-out stamps alone ("" or null for none). */
export function ratioFromTimes(inAt, outAt) {
	if (inAt && outAt) return RATIO_FULL;
	return inAt || outAt ? RATIO_HALF : "";
}
