import { inDept } from "./oncename.js";

/* Which rows a page of people's daily records keeps: Attendance
   Regularization's corrections and Overtime Entries (HR, 31 December 2026).
   One rule, so the same filters cannot mean two things on the two pages.
   `on` is the field the record's day is in. Pure: no React, no network. */

const day = (v) => String(v || "").slice(0, 10);

/** The company of the person's own record, for an older row whose own
    `company` is empty — the fallback the site's permission rule makes. */
export const companyOf = (r, byName) => r.company || byName?.[r.employee]?.company || "";

/** An empty filter lets everything through; both dates are inclusive. */
export function inRecord(r, { from = "", to = "", company = "", dept = "", employee = "" }, byName, on) {
	const d = day(r[on]);
	return (!from || d >= from) && (!to || d <= to)
		&& (!company || companyOf(r, byName) === company)
		&& inDept(byName?.[r.employee], dept)
		&& (!employee || r.employee === employee);
}

/** Latest day first: an old list opened on its first page would show September
    and keep this week's on the last. */
export const newestBy = (on) => (a, b) => day(b[on]).localeCompare(day(a[on])) || b.name.localeCompare(a.name);
