/** One name shown once.
 *
 *  A Department is a record per company here — "Accounts - MR", "Accounts - MT"
 *  — and the suffix is taken off for reading, so with every company chosen a
 *  list offered Accounts eight times over (HR, 30 December 2026). A job title is
 *  one record for the whole group, but some were typed twice: "HR Manager" and
 *  "H.R Manager".
 *
 *  Lists only. No record is merged or renamed: a filter matches every record of
 *  the name it shows, and a form still saves the chosen company's own record.
 */

import { tidyDept } from "./format.js";

/** The letters and figures of a name, which is what two spellings share. */
export const titleKey = (name) => String(name || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export const deptKey = (name) => (name ? titleKey(tidyDept(name)) : "");

/** Whether two values are one name, for a filter's own comparison. */
const same = (key) => (a, b) => Boolean(key(a)) && key(a) === key(b);
export const sameDept = same(deptKey);
export const sameTitle = same(titleKey);
/** Whether a person is in the department a filter holds; none picked is everybody. */
export const inDept = (e, dept) => !dept || sameDept(e?.department, dept);
/** The comparison an Employee field is filtered by. */
export const sameIn = (field) => (field === "department" ? sameDept : field === "designation" ? sameTitle : (a, b) => a === b);

/** Each name once, sorted as it reads. The spelling most of `values` use is the
    one shown; `keep` — what a form already holds — is shown whichever it is, or
    opening a record would look like clearing it. */
function once(values, key, keep = "") {
	const by = new Map();
	for (const v of values) {
		if (!key(v)) continue;
		const g = by.get(key(v)) || new Map();
		by.set(key(v), g.set(v, (g.get(v) || 0) + 1));
	}
	if (key(keep)) by.set(key(keep), new Map([[keep, 1]]));
	return [...by.values()]
		.map((g) => [...g].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0][0])
		.sort((a, b) => String(a).localeCompare(String(b)));
}
export const deptsOnce = (values, keep) => once(values, deptKey, keep);
export const titlesOnce = (values, keep) => once(values, titleKey, keep);

/** The job titles to offer: every Designation, spelled as the most people have it. */
export const titleChoices = (s, keep) => {
	const names = (s.designations || []).map((d) => d.name || d);
	const known = new Set(names);
	/* A title held but not on the site is not offered: the site would refuse it. */
	return titlesOnce(names.concat((s.employees || []).map((e) => e.designation).filter((d) => known.has(d))), known.has(keep) ? keep : "");
};

/** The departments a form offers for a company: its own records, or each name
    once until one is chosen. A site that will not say which company a
    department is of offers them all, as before. */
export function departmentsFor(rows, company, keep) {
	const open = (rows || []).filter((d) => !Number(d.disabled) && d.name !== "All Departments");
	const own = company ? open.filter((d) => d.company === company) : [];
	return deptsOnce((own.length ? own : open).map((d) => d.name), (rows || []).some((d) => d.name === keep) ? keep : "");
}

/** The same department in another company, or "" where it has none. */
export function deptIn(rows, name, company) {
	if (!name || !company) return name || "";
	const known = (rows || []).some((d) => d.company);
	if (!known) return name;
	return (rows || []).find((d) => d.company === company && !Number(d.disabled) && sameDept(d.name, name))?.name || "";
}
