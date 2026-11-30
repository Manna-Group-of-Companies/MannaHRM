/* Whose time corrections the signed-in login decides — the dashboard's copy of
   `correction_scope` in manna_hr/permissions.py.

   HR, 30 November 2026: a correction goes to its employee's company. Group HR
   decides every one; a login locked to a company decides only that company's;
   nobody decides their own. **The site is what decides** — its list hook
   hides another company's rows and its controller refuses the decision. This
   copy only keeps the queue to what this login can act on and turns a refusal
   into a sentence before anything is written.

   The scope comes from `manna_hr.api.my_correction_scope`. A site without it
   (manna_hr not yet deployed) answers nothing, and the scope is `null`: the
   queue is then left as the site listed it. */

/**
 * The site's answer, as the shape the rules below read, or null.
 * @param {object|null|undefined} msg
 */
export function scopeFrom(msg) {
	if (!msg || typeof msg !== "object") return null;
	return {
		everything: !!msg.everything,
		companies: new Set((msg.companies || []).filter(Boolean)),
		reports: new Set((msg.reports || []).filter(Boolean)),
		own: msg.own || "",
	};
}

/** The company a correction goes to: its own, else its employee's. */
export const rowCompany = (r, byName) =>
	(r && r.company) || (byName && r && byName[r.employee] && byName[r.employee].company) || "";

/** Whether this login may approve or reject `r`. */
export function mayDecide(scope, r, byName) {
	if (!scope || !r) return false;
	if (scope.own && r.employee === scope.own) return false;
	if (scope.everything) return true;
	const co = rowCompany(r, byName);
	if (co && scope.companies.has(co)) return true;
	return !!r.employee && scope.reports.has(r.employee);
}

/** Why this login may not decide `r`, as a sentence, or "". */
export function whyNotDecide(scope, r, byName) {
	if (mayDecide(scope, r, byName)) return "";
	if (scope && scope.own && r && r.employee === scope.own) {
		return "This is your own attendance correction. It goes to HR, not to you.";
	}
	const co = rowCompany(r, byName);
	return co
		? `This correction belongs to ${co}. It is decided by ${co}'s own users and by group HR.`
		: "This correction is not one you decide.";
}

/** The rows this login decides. With no scope from the site, every row. */
export function decidable(scope, rows, byName) {
	if (!scope) return rows || [];
	return (rows || []).filter((r) => mayDecide(scope, r, byName));
}
