import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import * as exporter from "@/lib/export";
import Corrections from "@/features/attendance/Corrections";
import { correctionFile, correctionSheets, inFilter, statusTab } from "@/lib/correctionsheet";
import { Provider } from "react-redux";
import { set, store } from "@/store";
import { loadedState } from "./fixture";

/* Attendance Regularization's filters and Excel file (HR, 22 December 2026). */

const row = (name, employee, employee_name, attendance_date, status, over = {}) =>
	({ name, employee, employee_name, attendance_date, status, company: "Manna Rubber", ...over });

const byName = {
	A: { name: "A", employee_number: "MR001", employee_name: "Anand", company: "Manna Rubber" },
	B: { name: "B", employee_number: "MT001", employee_name: "Biju", company: "Manna Treads" },
};
const rows = [
	row("R1", "B", "Biju", "2026-12-05", "Rejected", { company: "Manna Treads" }),
	row("R2", "A", "Anand", "2026-12-10", "Approved", { requested_in: "2026-12-10 08:31:00", reason: "Forgot" }),
	row("R3", "A", "Anand", "2026-12-01", "Approved"),
];

describe("which corrections the filters keep", () => {
	it("both_dates_are_inclusive_and_an_empty_one_is_open", () => {
		const names = (f) => rows.filter((r) => inFilter(r, f, byName)).map((r) => r.name);
		expect(names({ from: "2026-12-05", to: "2026-12-10" })).toEqual(["R1", "R2"]);
		expect(names({ from: "2026-12-06" })).toEqual(["R2"]);
		expect(names({ to: "2026-12-01" })).toEqual(["R3"]);
		expect(names({})).toHaveLength(3);
	});

	it("an_old_correction_with_no_company_is_its_employees_company", () => {
		expect(inFilter({ employee: "B", company: "" }, { company: "Manna Treads" }, byName)).toBe(true);
		expect(inFilter({ employee: "B", company: "" }, { company: "Manna Rubber" }, byName)).toBe(false);
	});
});

describe("Pending and Completed", () => {
	it("every_correction_is_under_exactly_one_and_a_decided_one_is_completed", () => {
		expect(["Draft", "Pending Approval", "", "Approved", "Rejected", "Completed"].map((status) => statusTab({ status })))
			.toEqual(["pending", "pending", "pending", "completed", "completed", "completed"]);
	});
});

describe("the Excel file", () => {
	const [all, company, employee] = correctionSheets(rows, { from: "2026-12-01", to: "" }, byName);
	const at = (sh, r, head) => r[sh.head.indexOf(head)];

	it("lists_every_correction_by_company_then_employee_then_date", () => {
		expect(all.rows.map((r) => at(all, r, "ID"))).toEqual(["R3", "R2", "R1"]);
		expect(at(all, all.rows[1], "Emp Code")).toBe("MR001");
		expect(at(all, all.rows[1], "Date")).toBe("10-12-2026");
		expect(at(all, all.rows[1], "Punch In")).toBe("10-12-2026 08:31");
		expect(at(all, all.rows[1], "Punch Out")).toBe("");
	});

	it("has_a_line_per_company_and_a_line_per_employee_that_add_up", () => {
		expect(company.rows.map((r) => [r[0], at(company, r, "Employees"), at(company, r, "Corrections"), at(company, r, "Approved"), at(company, r, "Rejected")]))
			.toEqual([["Manna Rubber", 1, 2, 2, 0], ["Manna Treads", 1, 1, 0, 1], ["Total", 2, 3, 2, 1]]);
		expect(employee.rows.map((r) => [at(employee, r, "Name"), at(employee, r, "Corrections")]))
			.toEqual([["Anand", 2], ["Biju", 1], ["", 3]]);
		for (const sh of [all, company, employee]) for (const r of sh.rows) expect(r).toHaveLength(sh.head.length);
	});

	it("says_what_it_was_narrowed_to_and_is_named_for_the_dates", () => {
		expect(all.sub).toBe("All companies · from 01-12-2026");
		expect(correctionFile({ from: "2026-12-01", to: "2026-12-22" }, "x")).toBe("attendance-regularization-2026-12-01-to-2026-12-22.xlsx");
		expect(correctionSheets(rows, { status: "completed" }, byName)[0].sub).toBe("All companies · Completed · all dates");
		expect(correctionFile({ status: "pending" }, "2026-12-22")).toBe("attendance-regularization-pending-2026-12-22.xlsx");
		expect(correctionFile({}, "2026-12-22")).toBe("attendance-regularization-2026-12-22.xlsx");
	});
});

describe("the page", () => {
	const live = [
		row("R1", "HR-EMP-00001", "Anand", "2026-12-05", "Approved"),
		row("R2", "HR-EMP-00003", "Rahul Nair", "2026-12-10", "Approved", { company: "Manna Tyre UAE" }),
	];
	beforeEach(() => set({ ...loadedState(), company: "" }));
	afterEach(() => vi.restoreAllMocks());
	const ids = (v) => [...v.container.querySelectorAll('tbody td[data-label="ID"]')].map((t) => t.textContent);
	const draw = async () => { let v; await act(async () => { v = render(<Provider store={store}><Corrections /></Provider>); }); return v; };

	it("narrows_by_date_and_company_and_downloads_only_what_is_on_screen", async () => {
		vi.spyOn(client, "listAll").mockResolvedValue(live);
		const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
		const v = await draw();
		expect(ids(v)).toEqual(["R2", "R1"]);
		fireEvent.change(v.getByLabelText("From"), { target: { value: "2026-12-06" } });
		expect(ids(v)).toEqual(["R2"]);
		expect(v.container.textContent).toContain("1 of 2 records");
		await act(async () => { v.getByText("Excel").click(); });
		expect(file.mock.calls[0][0][0].rows.map((r) => r.at(-1))).toEqual(["R2"]);
		fireEvent.click(v.getByText("Clear"));
		fireEvent.change(v.getByLabelText("Company"), { target: { value: "Manna Rubber" } });
		expect(ids(v)).toEqual(["R1"]);
	});

	it("still_lists_the_corrections_on_a_site_missing_one_of_the_files_fields", async () => {
		vi.spyOn(client, "listAll").mockImplementation((_, fields) =>
			(fields.includes("decision_note") ? Promise.reject(new Error("417")) : Promise.resolve(live)));
		expect(ids(await draw())).toEqual(["R2", "R1"]);
	});

	/* 23 days of December, the latest three still waiting. */
	const month = Array.from({ length: 23 }, (_, i) => {
		const d = String(i + 1).padStart(2, "0");
		return row(`D${d}`, "HR-EMP-00001", "Anand", `2026-12-${d}`, i >= 20 ? "Pending Approval" : i % 2 ? "Rejected" : "Approved");
	});
	const tab = (v, name) => fireEvent.click(v.getByRole("tab", { name: new RegExp(`^${name}`) }));

	it("shows_ten_to_a_page_latest_first_and_another_filter_starts_at_the_first_page", async () => {
		vi.spyOn(client, "listAll").mockResolvedValue(month);
		const v = await draw();
		expect(ids(v)).toHaveLength(10);
		expect(ids(v)[0]).toBe("D23");
		fireEvent.click(v.getByLabelText("Next page"));
		fireEvent.click(v.getByLabelText("Next page"));
		expect(ids(v)).toEqual(["D03", "D02", "D01"]);
		expect(v.container.textContent).toContain("Showing 21 to 23 of 23 entries");
		tab(v, "Completed");
		expect(ids(v)[0]).toBe("D20");
		fireEvent.change(v.getByLabelText("Rows per page"), { target: { value: "25" } });
		expect(ids(v)).toHaveLength(20);
	});

	it("counts_each_status_and_the_file_carries_every_page_of_the_one_picked", async () => {
		vi.spyOn(client, "listAll").mockResolvedValue(month);
		const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
		const v = await draw();
		expect(v.getAllByRole("tab").map((t) => t.textContent)).toEqual(["All23", "Pending3", "Completed20"]);
		tab(v, "Completed");
		await act(async () => { v.getByText("Excel").click(); });
		expect(file.mock.calls[0][0][0].rows).toHaveLength(20);
		tab(v, "Pending");
		expect(ids(v)).toEqual(["D23", "D22", "D21"]);
	});
});
