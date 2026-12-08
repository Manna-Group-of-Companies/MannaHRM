import { ESI_CEILING, componentsFor, ratesOf, structureName } from "@/lib/salaryupload";

/* ---------------------------------------------------------------------------
   Payroll → Salary Setup → PF and ESI (HR, 16 November 2026): one person's PF
   and ESI switched on or off, from a date.

   **A switch is a salary structure, not a flag.** Whether somebody pays PF or
   ESI is read off the structure they are on (lib/salaryupload.js), and every
   figure downstream — the slip's deductions, the registers, the 5-tab, the
   payslip — is hrms's own off that structure. So turning PF off is a new
   Salary Structure Assignment on `Salary no PF ESI 0.75 - <Company>`, same
   base, same cash on top, from the date chosen; the one before it stays and
   pays the months before. A second flag on the Employee would be a second
   answer to the same question, and the two would disagree the first time
   somebody forgot one.

   An assignment already starting on that very date is replaced — hrms takes
   one a person a day. A draft slip in a month the change reaches was worked
   out on the old structure; it is remade (api/pfesi.js). A submitted one
   is paid and booked, and is said, never touched.

   Pure.
   --------------------------------------------------------------------------- */

/** The usual rates a switch turns on with. */
export const PF_ON = 12;
export const ESI_ON = 0.75;

const num = (v) => Number(v) || 0;
const live = (a) => Number(a.docstatus ?? 1) === 1;

/** The assignment in force on a date, and any that start after it. */
export function inForce(assignments, employee, date) {
	const mine = (assignments || []).filter((a) => a.employee === employee && live(a))
		.sort((a, b) => String(b.from_date).localeCompare(String(a.from_date)));
	return {
		now: mine.find((a) => String(a.from_date) <= date) || null,
		later: mine.filter((a) => String(a.from_date) > date),
	};
}

/** Whether a person pays PF and ESI now, off their structure. `null` rates
    for a structure somebody made by hand, whose are not knowable. */
export function statutoryNow(assignments, employee, date) {
	const { now } = inForce(assignments, employee, date);
	if (!now) return { now: null, rates: null, pf: false, esi: false };
	const rates = ratesOf(now.salary_structure);
	return { now, rates, pf: Boolean(rates && rates.pf > 0), esi: Boolean(rates && rates.esi > 0) };
}

/** What switching one person's PF and ESI to `pf` and `esi` from `from` takes.
    @returns {{ok: false, error: string} | {ok: true, change: boolean, ...}} */
export function statutoryPlan({ employee, name, company, from, pf, esi, assignments, structures, comps, slips }) {
	if (!company) return { ok: false, error: "Pick a company in the top bar first." };
	if (!employee) return { ok: false, error: "Pick an employee." };
	if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from || ""))) return { ok: false, error: "Choose the date the change applies from." };
	const { now, later } = inForce(assignments, employee, from);
	if (!now) return { ok: false, error: `${name || employee} has no salary on ${from}. Give them one on Upload salaries first.` };
	if (later.length) {
		return { ok: false, error: `${name || employee} has a salary starting ${later[later.length - 1].from_date}, after ${from}. Choose that date or a later one.` };
	}
	const rates = ratesOf(now.salary_structure);
	if (!rates) {
		return { ok: false, error: `${now.salary_structure} was made by hand on the site, so its PF and ESI cannot be switched here. Give the person a salary on Upload salaries.` };
	}

	const pfRate = pf ? (rates.pf > 0 ? rates.pf : PF_ON) : 0;
	const esiRate = esi ? (rates.esi > 0 ? rates.esi : ESI_ON) : 0;
	const structure = structureName(pfRate, esiRate, company, rates.method);
	const base = num(now.base);
	const notes = [];
	if (esi && base > ESI_CEILING) notes.push(`The salary ₹${base.toLocaleString("en-IN")} is over ₹${ESI_CEILING.toLocaleString("en-IN")}, so ESI comes to nothing while it is.`);
	if (structure === now.salary_structure) return { ok: true, change: false, now, structure, notes };

	const exists = (structures || []).some((s) => s.name === structure);
	const roles = componentsFor(comps);
	const needs = exists ? [] : ["basic", ...(rates.method === "half" ? ["allowance"] : []), ...(pfRate > 0 ? ["pf"] : []), ...(esiRate > 0 ? ["esi"] : [])];
	const components = needs.map((role) => ({ role, ...roles[role] })).filter((c) => !c.exists);

	/* The slips the change reaches: a month that ends on or after the date. */
	const reached = (slips || []).filter((s) => s.employee === employee && Number(s.docstatus) < 2 && String(s.end_date) >= from);
	return {
		ok: true, change: true, now, structure, exists, components, roles, method: rates.method,
		pfRate, esiRate, base, cash: num(now.custom_cash_amount),
		replace: String(now.from_date) === from,
		remake: reached.filter((s) => Number(s.docstatus) === 0),
		booked: reached.filter((s) => Number(s.docstatus) === 1),
		notes,
	};
}

/** The change in words, for the confirm. */
export function statutorySaid(plan, name, from) {
	if (!plan || !plan.ok || !plan.change) return "";
	const was = ratesOf(plan.now.salary_structure);
	const bit = (label, before, after) => (before === after ? null : `${label} ${after > 0 ? "on" : "off"}`);
	const what = [bit("PF", was.pf > 0 ? 1 : 0, plan.pfRate > 0 ? 1 : 0), bit("ESI", was.esi > 0 ? 1 : 0, plan.esiRate > 0 ? 1 : 0)].filter(Boolean).join(" and ");
	const slips = plan.remake.length ? `, and remake ${plan.remake.length} draft salary slip${plan.remake.length === 1 ? "" : "s"}` : "";
	return `${name}: ${what} from ${from} — ${plan.replace ? "replaces the salary starting that day with" : "a new salary on"} ${plan.structure}, ₹${plan.base.toLocaleString("en-IN")}${slips}.`;
}
