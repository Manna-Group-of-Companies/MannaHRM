/* ---------------------------------------------------------------------------
   One person's PF and ESI switched, on the site. lib/pfesi.js says what a
   switch is — a Salary Structure Assignment on the structure with those rates
   — and decides everything; this writes it, in the order that cannot leave the
   person with no salary.

   1. Any component and the structure that are missing — the same documents
      Upload salaries makes (lib/salaryupload.js).
   2. The assignment starting on the same day, when there is one, cancelled —
      hrms takes one a person a day — then the new one made, with the same base
      and the same cash on top. If the new one is refused, the old one is made
      again, so the person is never left without a salary.
   3. Each draft slip the change reaches deleted and made again by a run of its
      own (api/payroll.js `addLateSlips`), so hrms works the deductions out
      afresh. A draft is a calculation, not a payment; a submitted slip is
      never touched.
   --------------------------------------------------------------------------- */

import { apiCreate, apiCreateSubmitted, apiDelete, listAll } from "@/api/client";
import { cancel } from "@/api/crud";
import { addLateSlips } from "@/api/payroll";
import { assignmentDoc } from "@/lib/salarysetup";
import { uploadComponentDoc, uploadStructureDoc } from "@/lib/salaryupload";

/** One person's slips for months ending on or after a date: what a change from
    that date reaches. */
export const loadSlipsFrom = (employee, from) => listAll("Salary Slip",
	["name", "employee", "start_date", "end_date", "docstatus", "payroll_entry"],
	[["employee", "=", employee], ["end_date", ">=", from], ["docstatus", "<", 2]], 100);

const withCash = (doc, cash) => (cash > 0 ? { ...doc, custom_cash_amount: cash } : doc);

/** @returns {Promise<{ok: boolean, error?: string, made?: string, slips: string[], slipErrors: string[]}>} */
export async function saveStatutory(plan, { employee, company, from }, onStep = () => {}) {
	const out = { ok: false, slips: [], slipErrors: [] };
	try {
		for (const c of plan.components) {
			onStep(`making the ${c.name} component`);
			await apiCreate("Salary Component", uploadComponentDoc(c));
		}
		if (!plan.exists) {
			onStep(`making ${plan.structure}`);
			await apiCreateSubmitted("Salary Structure", uploadStructureDoc(plan.pfRate, plan.esiRate, company, plan.roles, plan.method));
		}
	} catch (e) {
		return { ...out, error: `${e.message || e}. Nothing about the person was changed.` };
	}

	if (plan.replace) {
		onStep(`cancelling ${plan.now.name}`);
		const r = await cancel("Salary Structure Assignment", plan.now.name);
		if (!r.ok) return { ...out, error: `${plan.now.name} could not be cancelled — ${r.error}. Nothing was changed.` };
	}
	onStep("saving the new salary");
	try {
		const made = await apiCreateSubmitted("Salary Structure Assignment",
			withCash(assignmentDoc({ employee, base: plan.base }, plan.structure, from, company), plan.cash));
		out.made = made && made.name;
	} catch (e) {
		const why = e.message || String(e);
		if (!plan.replace) return { ...out, error: `The new salary was refused — ${why}. Nothing was changed.` };
		/* The old one is cancelled: put it back as it was, whatever that costs. */
		try {
			await apiCreateSubmitted("Salary Structure Assignment",
				withCash(assignmentDoc({ employee, base: plan.base }, plan.now.salary_structure, from, company), plan.cash));
			return { ...out, error: `The new salary was refused — ${why}. The old one was made again as it was.` };
		} catch (e2) {
			return { ...out, error: `The new salary was refused — ${why} — and the old one could not be made again (${e2.message || e2}). The person has no salary from ${from}: give them one on Upload salaries.` };
		}
	}
	out.ok = true;

	for (const s of plan.remake) {
		onStep(`remaking the slip for ${s.start_date.slice(0, 7)}`);
		try {
			await apiDelete("Salary Slip", s.name);
			const r = await addLateSlips(company, s.start_date, s.end_date, s.end_date, [employee]);
			out.slips.push(`${r.name} (${s.start_date.slice(0, 7)})`);
		} catch (e) {
			out.slipErrors.push(`${s.start_date.slice(0, 7)} — ${e.message || e}`);
		}
	}
	return out;
}
