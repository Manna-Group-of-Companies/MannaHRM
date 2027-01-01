import { beforeEach, describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import CreateEmployee from "@/features/employees/CreateEmployee";
import { NEW_EMP_STEPS } from "@/data/employees";
import { PROFILE_CHECKS } from "@/data/profile";
import { EMP_FIELDS_HEAD_OFFICE, EMP_FIELDS_OFFICE, EMP_FIELDS_TAGGED } from "@/api/load";
import { isOffice } from "@/lib/monthlyleave";
import { needsOfficeApproval } from "@/lib/correctionscope";
import { FIXED_LOCKS } from "@/lib/fieldaccess";
import { NEW_EMP_BLANK, approverChoices, employeeDoc, managerChoices } from "@/lib/newemp";
import { store, set, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* ---------------------------------------------------------------------------
   Managers, tagged (asked for by HR, 9 November 2026).

   A person is ticked as a Manager when they are created, or later on their
   profile; Create Employee's Reporting Manager then offers only the tagged
   managers of the company the new person is joining. A company with nobody
   tagged yet still offers everybody, and says so — an empty list would leave
   HR unable to create anybody.
   --------------------------------------------------------------------------- */

const person = (name, company, over = {}) => ({
	name, employee_name: name, company, status: "Active", designation: "", ...over,
});

describe("who Reporting Manager offers", () => {
	const pool = [
		person("Asha", "Manna Rubber", { custom_is_manager: 1 }),
		person("Biju", "Manna Rubber"),
		person("Chitra", "Manna Rubber", { custom_is_manager: 1, status: "Left" }),
	];

	it("is only the active people ticked as a Manager", () => {
		const r = managerChoices(pool);
		expect(r.list.map((e) => e.name)).toEqual(["Asha"]);
		expect(r.tagged).toBe(true);
	});

	it("is nobody when nobody is tagged, and says nobody is", () => {
		const r = managerChoices([person("Biju", "Manna Rubber"), person("Dev", "Manna Rubber", { custom_is_manager: 0 })]);
		expect(r.list).toEqual([]);
		expect(r.tagged).toBe(false);
	});

	it("reads a site that has no Manager field as nobody tagged", () => {
		expect(managerChoices([person("Biju", "Manna Rubber")]).tagged).toBe(false);
	});
});

describe("the Office tick", () => {
	it("is beside Manager on Create Employee, sent when ticked, and Yes / No on the profile", () => {
		const group = NEW_EMP_STEPS.find((st) => st[0] === "org")[2].find(([, rows]) => rows.some((r) => r[0] === "custom_is_manager"));
		expect(group[1].map((r) => r[0])).toContain("custom_is_office");
		expect(employeeDoc({ ...NEW_EMP_BLANK().f, custom_is_office: 1 }).custom_is_office).toBe(1);
		expect(EMP_FIELDS_OFFICE).toContain("custom_is_office");
		expect(PROFILE_CHECKS.has("custom_is_office")).toBe(true);
	});
});

describe("the Head Office tick", () => {
	it("is beside Office on Create Employee, sent when ticked, and Yes / No on the profile", () => {
		const group = NEW_EMP_STEPS.find((st) => st[0] === "org")[2].find(([, rows]) => rows.some((r) => r[0] === "custom_is_office"));
		expect(group[1].map((r) => r[0])).toContain("custom_is_head_office");
		expect(employeeDoc({ ...NEW_EMP_BLANK().f, custom_is_head_office: 1 }).custom_is_head_office).toBe(1);
		expect(EMP_FIELDS_HEAD_OFFICE).toContain("custom_is_head_office");
		expect(PROFILE_CHECKS.has("custom_is_head_office")).toBe(true);
	});

	it("is a field the older read does not ask for, so a site without it still loads", () => {
		expect(EMP_FIELDS_OFFICE).not.toContain("custom_is_head_office");
	});

	it("makes nobody an office employee and moves nobody's approvals", () => {
		const e = { designation: "PLANT HELPER", custom_is_head_office: 1 };
		expect(isOffice(e)).toBe(false);
		expect(needsOfficeApproval("clerk@manna.test", e)).toBe(false);
		expect(needsOfficeApproval("clerk@manna.test", { ...e, custom_is_office: 1 })).toBe(true);
		expect(FIXED_LOCKS).not.toContain("custom_is_head_office");
	});
});

describe("the Manager tick", () => {
	it("is on Create Employee beside Reporting Manager, and sent when ticked", () => {
		const org = NEW_EMP_STEPS.find((st) => st[0] === "org");
		const group = org[2].find(([, rows]) => rows.some((r) => r[0] === "reports_to"));
		expect(group[1].map((r) => r[0])).toContain("custom_is_manager");
		expect(employeeDoc({ ...NEW_EMP_BLANK().f, custom_is_manager: 1 }).custom_is_manager).toBe(1);
		expect(employeeDoc({ ...NEW_EMP_BLANK().f, custom_is_manager: "" })).not.toHaveProperty("custom_is_manager");
	});

	it("is read with the employees, and editable as Yes / No on the profile", () => {
		expect(EMP_FIELDS_TAGGED).toContain("custom_is_manager");
		expect(PROFILE_CHECKS.has("custom_is_manager")).toBe(true);
	});
});

describe("Create Employee's Reporting Manager", () => {
	beforeEach(() => resetStore());

	const drawOrgStep = (employees, company) => {
		const step = NEW_EMP_STEPS.findIndex((st) => st[0] === "org");
		const blank = NEW_EMP_BLANK();
		act(() => set({ ...loadedState(), employees,
			newemp: { ...blank, step, f: { ...blank.f, company } } }));
		return render(<Provider store={store}><CreateEmployee /></Provider>);
	};
	const offered = (view) => [...view.container.querySelectorAll("#ne-reports_to option")]
		.map((o) => o.value).filter(Boolean);

	it("offers only the tagged managers of the company being typed in", () => {
		const view = drawOrgStep([
			person("HR-EMP-1", "Manna Rubber", { custom_is_manager: 1, user_id: "asha@manna.test" }),
			person("HR-EMP-2", "Manna Rubber"),
			person("HR-EMP-3", "Manna Treads", { custom_is_manager: 1 }),
		], "Manna Rubber");
		expect(offered(view)).toEqual(["HR-EMP-1"]);
		expect(view.container.querySelector(".wizmgr")).toBeNull();
	});

	it("offers nobody, and says why, when nobody in the company is tagged", () => {
		const view = drawOrgStep([
			person("HR-EMP-2", "Manna Rubber"),
			person("HR-EMP-3", "Manna Treads", { custom_is_manager: 1 }),
		], "Manna Rubber");
		expect(offered(view)).toEqual([]);
		expect(view.container.querySelector(".wizmgr").textContent).toContain("Nobody in Manna Rubber is tagged as a Manager");
	});
});

describe("Create Employee's Approving Manager", () => {
	beforeEach(() => resetStore());

	const drawOrgStep = (employees, company) => {
		const step = NEW_EMP_STEPS.findIndex((st) => st[0] === "org");
		const blank = NEW_EMP_BLANK();
		act(() => set({ ...loadedState(), employees,
			newemp: { ...blank, step, f: { ...blank.f, company } } }));
		return render(<Provider store={store}><CreateEmployee /></Provider>);
	};
	const offered = (view) => [...view.container.querySelectorAll("#ne-leave_approver option")]
		.map((o) => o.value).filter(Boolean);

	it("offers the company's tagged managers by their login, since leave_approver is a User", () => {
		const view = drawOrgStep([
			person("HR-EMP-1", "Manna Rubber", { custom_is_manager: 1, user_id: "asha@manna.test" }),
			person("HR-EMP-2", "Manna Rubber", { user_id: "biju@manna.test" }),
			person("HR-EMP-3", "Manna Treads", { custom_is_manager: 1, user_id: "dev@manna.test" }),
		], "Manna Rubber");
		expect(offered(view)).toEqual(["asha@manna.test"]);
	});

	it("leaves out a manager with no login, and says so when that leaves nobody", () => {
		const view = drawOrgStep([
			person("HR-EMP-1", "Manna Rubber", { custom_is_manager: 1 }),
		], "Manna Rubber");
		expect(offered(view)).toEqual([]);
		expect(view.container.textContent).toContain("No manager in Manna Rubber has a login yet");
	});

	it("is the same pure list the form draws", () => {
		expect(approverChoices([
			person("A", "X", { custom_is_manager: 1, user_id: "a@x.test", designation: "Head" }),
			person("B", "X", { custom_is_manager: 1 }),
		])).toEqual([["a@x.test", "A · Head"]]);
	});
});

describe("Reporting Manager is required on Create Employee (26 November 2026)", () => {
	it("is a gap until a Reporting Manager is chosen", async () => {
		const { managerGap } = await import("@/lib/newemp");
		expect(managerGap({})).toHaveLength(1);
		expect(managerGap({ reports_to: "HR-EMP-00001" })).toEqual([]);
	});

	it("is not asked of somebody ticked as a Manager, who may report to nobody", async () => {
		const { managerGap } = await import("@/lib/newemp");
		expect(managerGap({ custom_is_manager: 1 })).toEqual([]);
	});

	it("is reported on the step that holds Reporting Manager, and nowhere else", async () => {
		const { missing } = await import("@/lib/newemp");
		const { NEW_EMP_STEPS } = await import("@/data/employees");
		const step = NEW_EMP_STEPS.findIndex((st) => st[2].some(([, rows]) => rows.some((r) => r[0] === "reports_to")));
		expect(step).toBeGreaterThanOrEqual(0);
		const label = (i, f) => missing(i, f).filter((g) => g.startsWith("Reporting Manager"));
		expect(label(step, {})).toHaveLength(1);
		expect(label(step, { custom_is_manager: 1 })).toEqual([]);
		NEW_EMP_STEPS.forEach((_, i) => { if (i !== step) expect(label(i, {})).toEqual([]); });
	});
});
