import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { Provider } from "react-redux";

import EmployeeProfile from "@/features/employees/EmployeeProfile";
import { handoverChoices, handoverPlan, reportsOf } from "@/lib/handover";
import { store, set, getState, resetStore } from "@/store";
import { loadedState } from "./fixture";
import { SALARY_VIEW_ONLY } from "@/data/menus";

/* ---------------------------------------------------------------------------
   Handing a manager's people to the one who replaces them (asked for by HR,
   17 December 2026: a manager was replaced, and everybody under the old one
   still named them as Reporting Manager). See lib/handover.js.
   --------------------------------------------------------------------------- */

const person = (name, over = {}) => ({
	name, employee_name: name, company: "Manna Rubber", status: "Active", reports_to: "", ...over,
});

/* Boss ← Old ← (Asha, Biju ← Chitra), Dev Left under Old; New and Other tagged. */
const POOL = [
	person("Boss", { custom_is_manager: 1 }),
	person("Old", { reports_to: "Boss", custom_is_manager: 1, status: "Inactive" }),
	person("Asha", { reports_to: "Old" }),
	person("Biju", { reports_to: "Old", custom_is_manager: 1 }),
	person("Chitra", { reports_to: "Biju", custom_is_manager: 1 }),
	person("Dev", { reports_to: "Old", status: "Left" }),
	person("New", { custom_is_manager: 1 }),
	person("Elsewhere", { company: "Manna Tyre", custom_is_manager: 1 }),
];

describe("who is handed over", () => {
	it("is everybody naming the old manager, except those who have left", () => {
		expect(reportsOf(POOL, "Old").map((e) => e.name)).toEqual(["Asha", "Biju"]);
	});

	it("is nobody for somebody nobody reports to", () => {
		expect(reportsOf(POOL, "Asha")).toEqual([]);
	});
});

describe("who may take over", () => {
	const offered = () => handoverChoices(POOL, "Old").list.map((e) => e.name);

	it("is the tagged, active managers of the old manager's company", () => {
		expect(offered()).toContain("New");
		expect(offered()).toContain("Boss");
		expect(offered()).not.toContain("Elsewhere");
	});

	it("is never the old manager themself", () => {
		expect(offered()).not.toContain("Old");
	});

	it("includes a direct report, the deputy promoted into the seat", () => {
		expect(offered()).toContain("Biju");
	});

	it("excludes anybody further down, because the site refuses a loop", () => {
		// Biju under Chitra, and Chitra under Biju.
		expect(offered()).not.toContain("Chitra");
	});
});

describe("what is written", () => {
	it("moves every report to the new manager", () => {
		expect(handoverPlan(POOL, "Old", "New")).toEqual([
			{ name: "Asha", patch: { reports_to: "New" } },
			{ name: "Biju", patch: { reports_to: "New" } },
		]);
	});

	it("gives a promoted report the old manager's own manager, never themself", () => {
		expect(handoverPlan(POOL, "Old", "Biju")).toEqual([
			{ name: "Asha", patch: { reports_to: "Biju" } },
			{ name: "Biju", patch: { reports_to: "Boss" } },
		]);
	});

	it("clears a promoted report's manager when the old one reported to nobody", () => {
		const pool = POOL.map((e) => (e.name === "Old" ? { ...e, reports_to: "" } : e));
		expect(handoverPlan(pool, "Old", "Biju").find((p) => p.name === "Biju").patch).toEqual({ reports_to: null });
	});

	it("writes nothing without a new manager, or to the same one", () => {
		expect(handoverPlan(POOL, "Old", "")).toEqual([]);
		expect(handoverPlan(POOL, "Old", "Old")).toEqual([]);
	});
});

/* --- the profile ---------------------------------------------------------- */

const wrote = [];
let writes;

vi.mock("@/api/client", async (importOriginal) => {
	const actual = await importOriginal();
	return {
		...actual,
		apiWrite: (...a) => {
			wrote.push(a);
			return writes(...a);
		},
	};
});

const NEW_MGR = {
	name: "HR-EMP-00009", employee_name: "Meera Thomas", employee_number: "MR009",
	company: "Manna Rubber", designation: "Production Manager", status: "Active",
	reports_to: "", custom_is_manager: 1,
};

const draw = () => render(<Provider store={store}><EmployeeProfile /></Provider>);
const button = (v, start) => [...v.container.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(start));

function open(over = {}) {
	const base = loadedState();
	const employees = [...base.employees.map((e) => (e.name === "HR-EMP-00001" ? { ...e, ...over } : e)), NEW_MGR];
	set({
		...base, employees, byName: Object.fromEntries(employees.map((e) => [e.name, e])),
		empSel: "HR-EMP-00001", empDoc: { "HR-EMP-00001": { ...employees[0], doctype: "Employee" } }, proftab: "about",
	});
	return draw();
}

beforeEach(() => {
	wrote.length = 0;
	writes = () => Promise.resolve({ ok: true });
	resetStore();
});

describe("Hand over on the old manager's profile", () => {
	it("counts the people who still report to them, leaving out those who left", () => {
		// The fixture's Anand has Priya and Rahul, and Sunitha, who has left.
		const v = open();
		expect(button(v, "Hand over")?.textContent).toContain("Hand over 2 people");
	});

	it("is there on a deactivated manager too, which is the usual case", () => {
		const v = open({ status: "Inactive" });
		expect(button(v, "Hand over")).toBeDefined();
	});

	it("moves each of them to the manager picked, and nobody else", async () => {
		const v = open({ status: "Inactive" });
		act(() => { button(v, "Hand over").click(); });
		expect(button(v, "Move").disabled).toBe(true);
		const pick = v.container.querySelector('select[aria-label="New Reporting Manager"]');
		act(() => { fireEvent.change(pick, { target: { value: "HR-EMP-00009" } }); });
		await act(async () => { button(v, "Move").click(); });

		expect(wrote.map(([dt, name, patch]) => [dt, name, patch])).toEqual([
			["Employee", "HR-EMP-00002", { reports_to: "HR-EMP-00009" }],
			["Employee", "HR-EMP-00003", { reports_to: "HR-EMP-00009" }],
		]);
		expect(getState().byName["HR-EMP-00002"].reports_to).toBe("HR-EMP-00009");
		expect(getState().byName["HR-EMP-00004"].reports_to).toBe("HR-EMP-00001");
		expect(button(v, "Hand over")).toBeUndefined();
	});

	it("names whoever the site refused, and keeps the rest moved", async () => {
		writes = (dt, name) => Promise.resolve(name === "HR-EMP-00003" ? { ok: false, error: "Not permitted" } : { ok: true });
		const v = open();
		act(() => { button(v, "Hand over").click(); });
		act(() => { fireEvent.change(v.container.querySelector('select[aria-label="New Reporting Manager"]'), { target: { value: "HR-EMP-00009" } }); });
		await act(async () => { button(v, "Move").click(); });

		expect(v.container.textContent).toContain("Rahul Nair: Not permitted");
		expect(getState().byName["HR-EMP-00002"].reports_to).toBe("HR-EMP-00009");
		expect(getState().byName["HR-EMP-00003"].reports_to).toBe("HR-EMP-00001");
	});

	it("is not offered to a company login, which changes nobody's record", () => {
		const base = loadedState();
		set({ ...base, user: SALARY_VIEW_ONLY[0], empSel: "HR-EMP-00001", proftab: "about",
			empDoc: { "HR-EMP-00001": { ...base.byName["HR-EMP-00001"], doctype: "Employee" } } });
		const v = draw();
		expect(v.container.textContent).toContain("Anand Raghavan");
		expect(button(v, "Hand over")).toBeUndefined();
	});
});
