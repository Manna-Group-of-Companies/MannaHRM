import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { Provider } from "react-redux";

import DeptPick, { withDept } from "@/components/DeptPick";
import ApplyLeave from "@/features/leave/ApplyLeave";
import DailyDetail, { ddaDownload } from "@/features/attendance/DailyDetail";
import Payslips from "@/features/payroll/Payslips";
import Approvals from "@/features/approvals/Approvals";
import { qFilter } from "@/features/approvals/queue";
import { deptInput, reportInput } from "@/data/reports";
import { periodOf } from "@/lib/payroll";
import { payKey } from "@/api/payroll";
import { lastMonth } from "@/lib/payrollrun";
import { todayIso } from "@/lib/format";
import * as doc from "@/lib/doc";
import { store, set, patch, getState, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* Department on every page that lists or finds people (HR, 31 December 2026). */

const p = (name, department, company, x = {}) => ({ name, employee_name: name, employee_number: "C-" + name, department, company, status: "Active", ...x });
const PEOPLE = [
	p("Anil", "Accounts - MR", "Manna Rubber"), p("Babu", "Stores - MR", "Manna Rubber"),
	p("Cyril", "Accounts - MTU", "Manna Tyre UAE"), p("Deepa", "", "Manna Rubber"),
];
const ACCOUNTS = "Accounts - MR";

const draw = async (ui) => {
	let out;
	await act(async () => { out = render(<Provider store={store}>{ui}</Provider>); });
	return out;
};
const choose = (out, value) => act(async () => { fireEvent.change(out.getByLabelText("Department"), { target: { value } }); });

beforeEach(() => {
	resetStore();
	set({ ...loadedState(), employees: PEOPLE, byName: Object.fromEntries(PEOPLE.map((e) => [e.name, e])) });
});
afterEach(() => vi.restoreAllMocks());

describe("the box", () => {
	it("offers each department once, whichever company's record it is", async () => {
		const out = await draw(<DeptPick people={PEOPLE} value="" onChange={() => {}} />);
		expect([...out.getByLabelText("Department").options].map((o) => o.textContent)).toEqual(["All departments", "Accounts", "Stores"]);
	});

	it("keeps showing the choice when nobody on the page is in it", async () => {
		const out = await draw(<DeptPick people={[PEOPLE[1]]} value={ACCOUNTS} onChange={() => {}} />);
		expect(out.getByLabelText("Department").selectedOptions[0].textContent).toBe("Accounts");
	});

	it("a file's heading names the department it was narrowed to, and nothing when it was not", () => {
		expect(withDept("Manna Rubber", ACCOUNTS)).toBe("Manna Rubber · Accounts");
		expect(withDept("Manna Rubber", "")).toBe("Manna Rubber");
	});
});

describe("the reports", () => {
	const names = (out) => [...out.container.querySelectorAll(".ddaout tbody tr")].map((tr) => tr.textContent).join("|");

	it("Daily Detail lists the picked department's people, of every company", async () => {
		const t = todayIso();
		set({ ddaData: { key: `${t}|${t}|`, state: "ok", err: "", attendance: [], punches: [], leave: [] } });
		const out = await draw(<DailyDetail />);
		expect(names(out)).toContain("Babu");
		await choose(out, ACCOUNTS);
		expect(names(out)).toContain("Anil");
		expect(names(out)).toContain("Cyril");
		expect(names(out)).not.toContain("Babu");
		expect(names(out)).not.toContain("Deepa");
	});

	it("the Download dialog's file is everybody's, whatever department the page was left on", async () => {
		patch("dda", { dept: ACCOUNTS });
		await act(async () => { await ddaDownload(todayIso(), todayIso(), "none").catch(() => {}); });
		expect(getState().dda.dept).toBe("");
	});

	it("a report is given only the department's people, so Head Count, whose rows are companies, counts them", () => {
		const input = reportInput(getState(), "employee");
		expect(deptInput(input, "", getState().byName)).toBe(input);
		expect(deptInput(input, ACCOUNTS, getState().byName).rows.map((e) => e.name)).toEqual(["Anil", "Cyril"]);
	});
});

describe("approvals", () => {
	it("a request outside the department is not on screen, so Select all cannot reach it", () => {
		const rows = PEOPLE.map((e) => ({ name: "R-" + e.name, employee: e.name, employee_name: e.name, creation: `${todayIso()} 09:00:00` }));
		set({ appdept: ACCOUNTS });
		expect(qFilter(getState(), rows).map((r) => r.employee).sort()).toEqual(["Anil", "Cyril"]);
		set({ appdept: "" });
		expect(qFilter(getState(), rows)).toHaveLength(4);
	});

	it("changing the department unticks what was ticked, so nothing out of sight is decided", async () => {
		set({ appsel: new Set(["HR-AREG-00001"]) });
		const out = await draw(<Approvals />);
		await choose(out, "Stores - MR");
		expect(getState().appsel.size).toBe(0);
	});
});

describe("payslips", () => {
	it("Print all prints the department on screen, and its count says so", async () => {
		const ym = lastMonth();
		const [start, end] = periodOf(ym).iso;
		const slip = (e) => ({ name: "S-" + e.name, employee: e.name, employee_name: e.name, company: e.company, docstatus: 1, start_date: start, end_date: end, net_pay: 100, gross_pay: 100 });
		set({ pay: { [payKey("", start, end)]: { state: "ok", slips: PEOPLE.map(slip), details: [] } } });
		const print = vi.spyOn(doc, "printPaper").mockImplementation(() => {});
		const out = await draw(<Payslips />);
		await choose(out, "Stores - MR");
		await act(async () => { fireEvent.click(out.getByRole("button", { name: "Print all 1" })); });
		expect(print.mock.calls[0][0]).toContain("Babu");
		expect(print.mock.calls[0][0]).not.toContain("Anil");
	});
});

describe("Apply Leave", () => {
	const found = (out) => [...out.container.querySelectorAll(".regfind button")].map((b) => b.textContent).join("|");

	it("lists the picked department's people on opening the box, before a letter is typed", async () => {
		const out = await draw(<ApplyLeave />);
		const box = out.getByLabelText("Search employee");
		await act(async () => { fireEvent.focus(box); });
		expect(out.container.querySelector(".regfind")).toBeNull();
		await choose(out, ACCOUNTS);
		await act(async () => { fireEvent.focus(box); });
		expect(found(out)).toContain("Anil");
		expect(found(out)).toContain("Cyril");
		expect(found(out)).not.toContain("Babu");
	});

	it("picking a department the chosen person is not in clears them, so no leave is raised for somebody off screen", async () => {
		patch("apply", { emp: "Babu" });
		const out = await draw(<ApplyLeave />);
		await choose(out, "Stores - MR");
		expect(getState().apply.emp).toBe("Babu");
		await choose(out, ACCOUNTS);
		expect(getState().apply.emp).toBe("");
	});
});
