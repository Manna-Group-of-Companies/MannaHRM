/* ---------------------------------------------------------------------------
   Handing a manager's people to the manager who replaces them (asked for by
   HR, 17 December 2026: a manager was replaced, and everybody under the old
   one still named them as Reporting Manager).

   Done from the old manager's profile, active or not, because that is where
   "their people" are: everybody whose `reports_to` is them moves to the new
   manager in one go, instead of opening each record.

   Left people are not moved. Their record is history — who they reported to
   when they worked here — and the site validates a Left record's exit fields
   on save, so writing one would mostly collect refusals.

   Employee is a tree on the site (hrms's NestedSet on `reports_to`), and the
   site refuses a loop. So the new manager may not be somebody further down
   the old manager's tree: moving the old manager's report above them under
   them would be one. A direct report may be chosen — the deputy promoted into
   the seat — and then takes the seat: they report to whomever the old manager
   reported to, instead of to themselves.

   Pure: no store, no network.
   --------------------------------------------------------------------------- */

import { managerChoices } from "@/lib/newemp";

const byName = (a, b) => (a.employee_name || a.name).localeCompare(b.employee_name || b.name);

/** Everybody who names `old` as Reporting Manager and has not left. */
export function reportsOf(pool, old) {
	if (!old) return [];
	return (pool || []).filter((e) => e.reports_to === old && e.status !== "Left").sort(byName);
}

/** Everybody under `old` at any depth, by name. Guarded against a loop the
    data should not hold but a hand edit on the desk could. */
function below(pool, old) {
	const kids = new Map();
	for (const e of pool || []) {
		if (!e.reports_to) continue;
		if (!kids.has(e.reports_to)) kids.set(e.reports_to, []);
		kids.get(e.reports_to).push(e.name);
	}
	const seen = new Set();
	const todo = [...(kids.get(old) || [])];
	while (todo.length) {
		const n = todo.pop();
		if (seen.has(n) || n === old) continue;
		seen.add(n);
		todo.push(...(kids.get(n) || []));
	}
	return seen;
}

/** Who may take over from `old`: the active, tagged managers of their company
    (as Create Employee offers), less `old` and anybody further down their
    tree than a direct report. `tagged` is false when the company has nobody
    tagged at all, so the screen can say why the list is empty. */
export function handoverChoices(pool, old) {
	const me = (pool || []).find((e) => e.name === old);
	const company = me?.company;
	const mine = (pool || []).filter((e) => !company || e.company === company);
	const { list, tagged } = managerChoices(mine);
	const deep = below(pool, old);
	const direct = new Set(reportsOf(pool, old).map((e) => e.name));
	return {
		list: list.filter((e) => e.name !== old && (!deep.has(e.name) || direct.has(e.name))).sort(byName),
		tagged,
	};
}

/** What to write, one `{name, patch}` per person who moves from `old` to
    `next`. `next` is checked against `handoverChoices` by the caller; this
    only makes sure nobody is written as their own manager. */
export function handoverPlan(pool, old, next) {
	if (!old || !next || old === next) return [];
	const me = (pool || []).find((e) => e.name === old);
	return reportsOf(pool, old).map((e) => ({
		name: e.name,
		patch: { reports_to: e.name === next ? (me?.reports_to || null) : next },
	}));
}
