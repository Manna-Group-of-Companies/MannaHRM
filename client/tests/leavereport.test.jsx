import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import * as exporter from "@/lib/export";
import LeaveReport, { LEAVE_COLS, leaveRowsFrom } from "@/features/leave/LeaveReport";
import Reports from "@/features/reports/Reports";
import { lvmRows } from "@/features/leave/LeaveMonthly";
import { getState, resetStore, set, store } from "@/store";
import { loadedState } from "./fixture";

/* Leave Report (HR, 30 December 2026): Emp Code, Name, Available Leave and
   Leave Taken, one row a person for a month. Available is before what was
   taken, asked for the same day. */

const CL = "Casual Leave";
const LWP = "Leave Without Pay";
const SEP = "2026-09";
const E = (name, extra = {}) => ({ name, employee_name: name, employee_number: "C-" + name, status: "Active", company: "Manna Rubber", ...extra });
const given = (employee, from_date, leaves, leave_type = CL, extra = {}) =>
	({ employee, leave_type, transaction_type: "Leave Allocation", from_date, leaves, ...extra });
const took = (employee, from_date, to_date, total_leave_days, leave_type = CL, extra = {}) =>
	({ employee, leave_type, from_date, to_date, total_leave_days, status: "Approved", ...extra });
const site = (people, lvbLedger, lvbRows = []) => ({
	...loadedState(), company: "", employees: people, byName: Object.fromEntries(people.map((e) => [e.name, e])), lvbLedger, lvbRows, lvbState: "done",
});
const figures = (s, ym = SEP, type) => leaveRowsFrom(s, ym, type).map((r) => [r.emp.name, r.available, r.taken]);

describe("a month's leave", () => {
	it("is_what_they_had_for_the_month_before_what_they_took_in_it", () => {
		const s = site([E("A")], [given("A", "2026-08-01", 1), given("A", "2026-09-01", 1), given("A", "2026-10-01", 1)],
			[took("A", "2026-08-10", "2026-08-10", 0.5), took("A", "2026-09-10", "2026-09-10", 1)]);
		expect(figures(s, "2026-08")).toEqual([["A", 1, 0.5]]);
		expect(figures(s)).toEqual([["A", 1.5, 1]]);
		expect(figures(s, "2026-10")).toEqual([["A", 1.5, 0]]);
	});

	it("shows_two_available_to_somebody_who_had_two_and_took_both_and_not_0", () => {
		expect(figures(site([E("A")], [given("A", "2026-08-01", 1), given("A", "2026-09-01", 1)],
			[took("A", "2026-09-10", "2026-09-11", 2)]))).toEqual([["A", 2, 2]]);
	});

	it("does_not_take_off_what_lapses_at_the_years_end", () => {
		const s = site([E("A")], [given("A", "2026-12-01", 3), given("A", "2026-12-31", -2, CL, { is_expired: 1 })], [took("A", "2026-12-10", "2026-12-10", 1)]);
		expect(figures(s, "2026-12")).toEqual([["A", 3, 1]]);
	});

	it("splits_leave_that_runs_into_the_next_month_at_the_months_end", () => {
		const s = site([E("A")], [given("A", "2026-09-01", 5)], [took("A", "2026-09-29", "2026-10-02", 4)]);
		expect(figures(s)).toEqual([["A", 5, 2]]);
		expect(figures(s, "2026-10")).toEqual([["A", 3, 2]]);
	});

	it("is_one_row_a_person_with_every_leave_type_together_or_the_one_picked", () => {
		const s = site([E("A")], [given("A", "2026-09-01", 2), given("A", "2026-09-01", 6, "Sick Leave")],
			[took("A", "2026-09-03", "2026-09-03", 1), took("A", "2026-09-04", "2026-09-04", 1, "Sick Leave")]);
		expect(figures(s)).toEqual([["A", 8, 2]]);
		expect(figures(s, SEP, "Sick Leave")).toEqual([["A", 6, 1]]);
	});

	it("leaves_available_blank_for_leave_nobody_was_given_and_never_makes_it_a_debt", () => {
		expect(figures(site([E("A")], [], [took("A", "2026-09-03", "2026-09-04", 2, LWP)]))).toEqual([["A", null, 2]]);
		expect(figures(site([E("A")], [given("A", "2026-09-01", 1)], [took("A", "2026-09-03", "2026-09-04", 2, LWP)]))).toEqual([["A", 1, 2]]);
	});

	it("leaves_out_who_was_given_none_and_took_none_and_who_left_before_it", () => {
		const s = site([E("Z"), E("A"), E("None"), E("Gone", { status: "Left", relieving_date: "2026-08-20" }),
			E("Leaver", { status: "Left", relieving_date: "2026-09-20" })],
		["Z", "A", "Gone", "Leaver"].map((n) => given(n, "2026-08-01", 1)));
		expect(figures(s).map((r) => r[0])).toEqual(["A", "Leaver", "Z"]);
	});

	it("agrees_with_Leave_Monthly_Availed", () => {
		const s = site([E("A")], [given("A", "2026-08-01", 3), given("A", "2026-09-01", 1), given("A", "2026-09-30", -1, CL, { is_expired: 1 })],
			[took("A", "2026-09-10", "2026-09-10", 1)]);
		const [m] = lvmRows({ ...s, lvm: { emps: ["A"], status: "Active", ltype: "", month: SEP, fmt: "Excel" } });
		expect(figures(s)).toEqual([["A", m.brought + m.earned, m.availed]]);
		expect(m.available).toBe(m.brought + m.earned - m.availed - m.lapsed);
	});
});

describe("the page and the file", () => {
	const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
	const read = (ledger, applications = []) => vi.spyOn(client, "listAll").mockImplementation(async (dt) =>
		(dt === "Leave Ledger Entry" ? ledger() : dt === "Leave Application" ? applications : []));
	const open = async (ui = <LeaveReport />) => {
		await act(async () => { render(<Provider store={store}>{ui}</Provider>); });
		await settle();
		await act(async () => { fireEvent.change(screen.getByLabelText("Month"), { target: { value: SEP } }); });
	};
	const cells = () => [...document.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => c.textContent));
	const ANAND = "HR-EMP-00001";
	beforeEach(() => { resetStore(); set({ ...loadedState(), company: "", lvbState: "", lvbRows: [], lvbLedger: null }); });
	afterEach(() => vi.restoreAllMocks());

	it("has_the_four_columns_HR_asked_for_and_downloads_the_same", async () => {
		read(async () => [given(ANAND, "2026-08-01", 2)], [took(ANAND, "2026-09-10", "2026-09-10", 0.5)]);
		const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
		await open();
		const heads = ["Emp Code", "Name", "Available Leave", "Leave Taken"];
		expect([...document.querySelectorAll("thead th")].map((h) => h.textContent)).toEqual(heads);
		expect(LEAVE_COLS.map((c) => c[0])).toEqual(heads);
		expect(cells()).toHaveLength(1);
		expect(cells()[0].slice(1)).toEqual(["Anand Raghavan", "2", "0.5"]);

		await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Excel" })); });
		await settle();
		const [sheet] = file.mock.calls[0][0];
		expect([sheet.title, sheet.sub, sheet.head]).toEqual(["Leave Report", "September 2026 · Casual Leave", heads]);
		expect(sheet.rows[0].slice(1)).toEqual(["Anand Raghavan", 2, 0.5]);
		expect(sheet.note).toContain("before the leave taken");
	});

	it("opens_on_Casual_Leave_with_the_other_types_to_pick", async () => {
		read(async () => [given(ANAND, "2026-09-01", 1)], [took(ANAND, "2026-09-10", "2026-09-11", 2, LWP)]);
		await open();
		expect(screen.getByLabelText("Leave Type").value).toBe(CL);
		expect(cells()[0].slice(2)).toEqual(["1", "0"]);
		await act(async () => { fireEvent.change(screen.getByLabelText("Leave Type"), { target: { value: "" } }); });
		expect(cells()[0].slice(2)).toEqual(["1", "2"]);
	});

	it("says_so_when_the_balances_are_refused_and_never_draws_them_as_zero", async () => {
		read(() => Promise.reject(new Error("403")), [took(ANAND, "2026-09-10", "2026-09-10", 1)]);
		await open();
		expect(screen.getByRole("alert").textContent).toContain("balances could not be read");
		expect(cells()[0].slice(2)).toEqual(["—", "1"]);
	});

	it("says_so_when_the_leave_itself_is_refused_and_not_that_there_is_none", async () => {
		vi.spyOn(client, "listAll").mockRejectedValue(new Error("403"));
		await open();
		expect(screen.getByRole("alert").textContent).toContain("could not be read");
		expect(document.body.textContent).not.toContain("No leave given");
	});

	it("opens_from_its_own_box_in_Reports", async () => {
		read(async () => []);
		await act(async () => { set({ user: "hr@mannarubber.com", admin: true, section: "reports", subtab: "overview" }); });
		await act(async () => { render(<Provider store={store}><Reports /></Provider>); });
		await act(async () => { [...document.querySelectorAll(".k-tile")].find((b) => b.querySelector("h3").textContent === "Leave Report").click(); });
		await settle();
		expect([getState().section, getState().subtab]).toEqual(["reports", "leave"]);
		expect(document.querySelector(".k-back").textContent).toBe("Leave Report");
		expect(screen.getByLabelText("Month")).toBeTruthy();
	});
});
