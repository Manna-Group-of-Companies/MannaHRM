/* ---------------------------------------------------------------------------
   Why a time is corrected, picked from a list as on Factor HR's
   regularization form (asked for 4 December 2026, with a screenshot of theirs:
   a "Select Reason" box and a Remarks box beside it).

   **One list with the phone app.** `app/lib/core/correction_reasons.dart` has
   had it since 2 December 2026, in Factor HR's own order, and a correction
   raised on the phone and one saved here are read by the same people — so the
   two copies are pinned together by `tests/correctionreasons.test.js`. A
   reason added to one is added to the other.

   The site keeps one `reason` text on `Employee Attendance Regularization`, so
   the picked reason goes into it first and the remarks after it, the same way
   the phone writes it. Pure, so it is testable without a site.
   --------------------------------------------------------------------------- */

export const CORRECTION_REASONS = [
	"Medical Reason",
	"Personal",
	"Store Visit",
	"Not feeling well",
	"Forgot to Punch",
	"Outstation Travelling",
	"System Error",
	"Hiring",
	"Warehouse Visit",
	"Training",
	"Family Emergency",
	"New store opening",
];

/** What the box shows before anything is picked — Factor HR's words. */
export const PICK_REASON = "Select Reason";

/**
 * The correction's `reason`: "Forgot to Punch", or "Forgot to Punch — gate
 * machine did not read" with remarks, as the phone app writes it. Either half
 * may be empty here — HR's reason has been optional since 17 September 2026 —
 * and "" means neither was given.
 */
export function correctionReason(picked, remarks) {
	const a = String(picked || "").trim();
	const b = String(remarks || "").trim();
	return a && b ? `${a} — ${b}` : a || b;
}
