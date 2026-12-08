import { describe, expect, it } from "vitest";

import { statutoryNow, statutoryPlan, statutorySaid } from "@/lib/pfesi";

/* ---------------------------------------------------------------------------
   Salary Setup → PF and ESI by employee. A switch is a move to the structure
   with those rates, from a date — never a flag beside the structure that could
   say otherwise.
   --------------------------------------------------------------------------- */

const CO = "Manna Rubber";
const COMPS = [
	{ name: "Basic", type: "Earning", salary_component_abbr: "B" },
	{ name: "Provident Fund", type: "Deduction", salary_component_abbr: "PF" },
	{ name: "Employee State Insurance", type: "Deduction", salary_component_abbr: "ESI" },
];
const ssa = (extra) => ({ name: "SSA-1", employee: "E1", salary_structure: `Salary PF 12 ESI 0.75 - ${CO}`, base: 20000, from_date: "2026-10-01", docstatus: 1, custom_cash_amount: 8000, ...extra });
const plan = (over = {}) => statutoryPlan({
	employee: "E1", name: "Abhilash", company: CO, from: "2026-11-01", pf: true, esi: true,
	assignments: [ssa()], structures: [{ name: `Salary PF 12 ESI 0.75 - ${CO}` }], comps: COMPS, slips: [], ...over,
});

describe("PF and ESI by employee", () => {
	it("reads whether somebody pays PF and ESI off the structure they are on", () => {
		expect(statutoryNow([ssa()], "E1", "2026-11-01")).toMatchObject({ pf: true, esi: true });
		expect(statutoryNow([ssa({ salary_structure: `Salary PF 12 no ESI - ${CO}` })], "E1", "2026-11-01")).toMatchObject({ pf: true, esi: false });
		expect(statutoryNow([ssa()], "E1", "2026-09-01").now).toBe(null);
	});

	it("changes nothing when the switches say what the structure already says", () => {
		expect(plan()).toMatchObject({ ok: true, change: false });
	});

	it("turns ESI off by moving the person to the structure without it, same base and same cash on top", () => {
		const p = plan({ esi: false });
		expect(p).toMatchObject({ ok: true, change: true, structure: `Salary PF 12 no ESI - ${CO}`, base: 20000, cash: 8000, pfRate: 12, esiRate: 0, replace: false });
		expect(p.exists).toBe(false);
		expect(p.components).toEqual([]);
	});

	it("turns PF on at 12% for somebody not in it, and makes the component when the site has none", () => {
		const p = plan({
			assignments: [ssa({ salary_structure: `Salary no PF ESI 0.75 - ${CO}` })],
			comps: COMPS.filter((c) => c.name !== "Provident Fund"),
		});
		expect(p).toMatchObject({ structure: `Salary PF 12 ESI 0.75 - ${CO}`, pfRate: 12, exists: true });
		expect(p.components).toEqual([]);
		const q = plan({
			pf: true, esi: false,
			assignments: [ssa({ salary_structure: `Salary no PF no ESI - ${CO}` })],
			structures: [], comps: COMPS.filter((c) => c.name !== "Provident Fund"),
		});
		expect(q.components.map((c) => c.name)).toEqual(["Provident Fund"]);
	});

	it("keeps the company's EPF calculation", () => {
		const p = plan({ esi: false, assignments: [ssa({ salary_structure: `Salary Basic 50 PF 12 ESI 0.75 - ${CO}` })] });
		expect(p.structure).toBe(`Salary Basic 50 PF 12 no ESI - ${CO}`);
	});

	it("replaces a salary that starts on the same day, since hrms takes one a person a day", () => {
		expect(plan({ esi: false, from: "2026-10-01" }).replace).toBe(true);
	});

	it("remakes the draft slips the change reaches and never touches a submitted one", () => {
		const slips = [
			{ name: "S-SEP", employee: "E1", start_date: "2026-09-01", end_date: "2026-09-30", docstatus: 1 },
			{ name: "S-OCT", employee: "E1", start_date: "2026-10-01", end_date: "2026-10-31", docstatus: 1 },
			{ name: "S-NOV", employee: "E1", start_date: "2026-11-01", end_date: "2026-11-30", docstatus: 0 },
			{ name: "S-X", employee: "E2", start_date: "2026-11-01", end_date: "2026-11-30", docstatus: 0 },
		];
		const p = plan({ esi: false, slips });
		expect(p.remake.map((s) => s.name)).toEqual(["S-NOV"]);
		expect(p.booked.map((s) => s.name)).toEqual([]);
		const q = plan({ esi: false, from: "2026-10-01", slips });
		expect(q.booked.map((s) => s.name)).toEqual(["S-OCT"]);
	});

	it("refuses a date before the person has a salary, or before a later salary of theirs", () => {
		expect(plan({ from: "2026-09-01" }).error).toContain("has no salary on 2026-09-01");
		const later = [ssa(), ssa({ name: "SSA-2", from_date: "2026-12-01" })];
		expect(plan({ assignments: later }).error).toContain("has a salary starting 2026-12-01");
	});

	it("refuses a structure made by hand, whose rates cannot be read", () => {
		expect(plan({ assignments: [ssa({ salary_structure: "Staff Monthly" })] }).error).toContain("made by hand");
	});

	it("says ESI is nothing while the salary is over ₹21,000", () => {
		const p = plan({ assignments: [ssa({ base: 28000, salary_structure: `Salary PF 12 no ESI - ${CO}` })] });
		expect(p.notes.join(" ")).toContain("over ₹21,000");
	});

	it("says the change in a sentence before it is saved", () => {
		expect(statutorySaid(plan({ esi: false }), "Abhilash", "2026-11-01"))
			.toBe(`Abhilash: ESI off from 2026-11-01 — a new salary on Salary PF 12 no ESI - ${CO}, ₹20,000.`);
	});
});
