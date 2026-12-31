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

import { isTaggedOffice } from "./monthlyleave.js";

/** Who decides the corrections of somebody tagged Office (HR, 23 December
    2026): the HR office's login, whichever company they are in.
    permissions.OFFICE_DECIDERS. */
export const OFFICE_DECIDERS = ["hr@mannarubber.com", "administrator"];

/** Whether this login's change to `emp`'s day has to be approved first — and,
    since 30 December 2026, whether their leave is only for it to look at. */
export const needsOfficeApproval = (user, emp) =>
	isTaggedOffice(emp) && !OFFICE_DECIDERS.includes(String(user || "").trim().toLowerCase());

/** Why this login may not decide a correction about `emp`, or "". The site's
    own words, permissions.office_refusal. */
export const officeRefusal = (user, emp) => (needsOfficeApproval(user, emp)
	? "This is office staff. Their attendance corrections are decided only by hr@mannarubber.com."
	: "");

/** Why this login may not approve or reject `emp`'s leave, or "" (HR, 30
    December 2026). The site's own words, permissions.office_leave_refusal. */
export const officeLeaveRefusal = (user, emp) => (needsOfficeApproval(user, emp)
	? "This is office staff. Their leave is decided only by hr@mannarubber.com."
	: "");

/**
 * Open leave as the two lists the store holds: `leave`, the queue this login
 * decides, and `leaveView`, office staff's, which it sees and does not decide.
 * Nothing is dropped between them.
 */
export function splitLeave(user, rows, byName) {
	const view = (r) => needsOfficeApproval(user, byName && byName[r.employee]);
	return { leave: (rows || []).filter((r) => !view(r)), leaveView: (rows || []).filter(view) };
}

/** Every open application on this login's screens, whoever decides it: what a
    report or a count of leave applied for reads. The queue is `leave` alone. */
export const openLeave = (approvals) => [...(approvals?.leave || []), ...(approvals?.leaveView || [])];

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

/**
 * The scope the queues are kept to: the site's, or — on a site without
 * `my_correction_scope`, manna_hr not yet deployed — the companies this login
 * can read. Frappe's Company lock already narrows that list: a company login
 * reads its one company, group HR reads every one. So the two answers agree,
 * and no login is named here (HR, 30 November 2026: every company's own user
 * decides, not one administrator).
 *
 * @param {object|null} siteScope what `scopeFrom` made of the site's answer
 * @param {{name: string}[]} companies the companies this login reads
 */
export function queueScope(siteScope, companies) {
	if (siteScope) return siteScope;
	return {
		everything: false,
		companies: new Set((companies || []).map((c) => c && c.name).filter(Boolean)),
		reports: new Set(),
		own: "",
	};
}

/** The rows this login decides. With no scope at all, every row. */
export function decidable(scope, rows, byName) {
	if (!scope) return rows || [];
	return (rows || []).filter((r) => mayDecide(scope, r, byName));
}
