import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import MonthlySummary from "@/features/attendance/MonthlySummary";
import { monthlySummaryRows } from "@/lib/monthlysummary";
import { MS_COLS, monthlySummaryXlsx, msCells } from "@/lib/xlsx";
import { set, store } from "@/store";
import { loadedState } from "./fixture";

/* Monthly Summary Attendance in the columns HR asked for (30 December 2026).
   September 2026 starts on a Tuesday; its Sundays are the 6th, 13th, 20th, 27th. */

const E = { name: "E1", employee_name: "Anand", employee_number: "MR001", default_shift: "Office", company: "C" };
const windows = {
	Office: { start_time: "8:30:00", end_time: "17:30:00" },
	"Cook shift (08:00-04:00)": { start_time: "08:00:00", end_time: "16:00:00" },
};
const on = (date, status, extra = {}) => ({ employee: "E1", attendance_date: date, docstatus: 1, status, shift: "Office", ...extra });
const worked = (date, from, to, extra) => on(date, "Present", { in_time: `${date} ${from}:00`, out_time: `${date} ${to}:00`, ...extra });
const casual = (from, to, extra = {}) => ({ employee: "E1", leave_type: "Casual Leave", status: "Approved", from_date: from, to_date: to, ...extra });

const row = (a) => monthlySummaryRows({
	people: [E], from: "2026-09-01", to: "2026-09-07", windows, today: "2026-10-01",
	attendance: [], punches: [], leave: [], overtime: [], holidaysOf: () => [], ...a,
})[0];

describe("the columns", () => {
	it("are_the_ones_HR_asked_for_in_that_order", () => {
		expect(MS_COLS.map((c) => c[0])).toEqual(["Emp Code", "Name", "Shift", "In", "Out",
			"Present Days", "Absent Days", "CL", "HD", "OT", "WH", "HO", "Actual Time"]);
	});

	it("each_carry_their_own_figure", () => {
		const r = row({
			attendance: [
				worked("2026-09-01", "08:30", "17:30"), worked("2026-09-02", "08:30", "17:30"),
				on("2026-09-03", "Absent"), on("2026-09-04", "On Leave"), on("2026-09-07", "Half Day"),
			],
			leave: [casual("2026-09-04", "2026-09-04")],
			overtime: [{ employee: "E1", ot_date: "2026-09-02", hours: 1.5, status: "Approved" }],
			holidaysOf: () => [{ holiday_date: "2026-09-05", description: "Onam" }],
		});
		expect(msCells(r)).toEqual(["MR001", "Anand", "Office", "08:30", "17:30", 2, 1, 1, 1, "1:30", 1, 1, "18:00"]);
	});
});

describe("a day", () => {
	it("that_is_a_Sunday_the_site_wrote_as_Present_is_counted_once", () => {
		const r = row({ from: "2026-09-06", to: "2026-09-06", attendance: [worked("2026-09-06", "08:30", "17:30")] });
		expect([r.P, r.WH]).toEqual([1, 0]);
	});

	it("that_is_a_Sunday_with_punches_and_no_Attendance_stays_the_weekly_holiday", () => {
		const r = row({ from: "2026-09-06", to: "2026-09-06", punches: [
			{ employee: "E1", time: "2026-09-06 08:30:00", log_type: "IN" }, { employee: "E1", time: "2026-09-06 17:30:00", log_type: "OUT" }] });
		expect([r.P, r.WH]).toEqual([0, 1]);
	});
});

describe("casual leave", () => {
	it("takes_nothing_for_a_Sunday_or_a_festival_inside_it", () => {
		const r = row({ from: "2026-09-04", to: "2026-09-07", leave: [casual("2026-09-04", "2026-09-07")],
			holidaysOf: () => [{ holiday_date: "2026-09-05", description: "Onam" }] });
		expect([r.CL, r.WH, r.HO, r.AB]).toEqual([2, 1, 1, 0]);
	});

	it("is_half_a_day_on_its_half_day", () => {
		const r = row({ attendance: [on("2026-09-03", "Half Day")],
			leave: [casual("2026-09-03", "2026-09-03", { half_day: 1, half_day_date: "2026-09-03" })] });
		expect([r.HD, r.CL]).toEqual([1, 0.5]);
	});

	it("counts_only_the_days_inside_the_month_asked_for", () => {
		expect(row({ from: "2026-09-01", to: "2026-09-02", leave: [casual("2026-08-28", "2026-09-01")] }).CL).toBe(1);
	});

	it("is_not_an_application_nobody_approved_or_another_kind_of_leave", () => {
		expect(row({ leave: [casual("2026-09-03", "2026-09-03", { status: "Open" }),
			casual("2026-09-04", "2026-09-04", { leave_type: "Sick Leave" })] }).CL).toBe(0);
	});
});

describe("overtime", () => {
	it("waiting_for_approval_is_not_in_the_OT_column", () => {
		expect(row({ attendance: [worked("2026-09-01", "08:30", "20:30")] }).OT).toBe("0:00");
	});
});

describe("the shift", () => {
	const cook = "Cook shift (08:00-04:00)";

	it("is_the_one_most_days_were_worked_on_and_its_In_and_Out_are_the_sites_own", () => {
		const r = row({ attendance: [worked("2026-09-01", "08:00", "16:00", { shift: cook }),
			worked("2026-09-02", "08:00", "16:00", { shift: cook }), worked("2026-09-03", "08:30", "17:30")] });
		expect([r.shift, r.shiftIn, r.shiftOut]).toEqual(["Cook shift", "08:00", "16:00"]);
	});

	it("is_their_own_when_two_tie_or_nothing_was_punched", () => {
		expect(row({ attendance: [worked("2026-09-01", "08:00", "16:00", { shift: cook }), worked("2026-09-02", "08:30", "17:30")] }).shift).toBe("Office");
		expect(row({}).shift).toBe("Office");
	});

	it("is_blank_for_somebody_with_none", () => {
		const r = row({ people: [{ ...E, default_shift: "" }] });
		expect([r.shift, r.shiftIn, r.shiftOut]).toEqual(["", "", ""]);
	});
});

/* exceljs is loaded by the first of these, which on a busy computer is most of
   the usual five seconds — as in export.test.jsx. */
const SLOW = 30_000;

describe("the Excel", () => {
	afterEach(() => { delete URL.createObjectURL; delete URL.revokeObjectURL; });

	/* The sheet, read back from the file the browser would save. */
	const saved = async (rows) => {
		let blob = null;
		URL.createObjectURL = (b) => { blob = b; return "blob:x"; };
		URL.revokeObjectURL = () => {};
		await monthlySummaryXlsx(rows, { from: "2026-09-05", till: "2026-09-07", company: "C", name: "x.xlsx" });
		const buf = await new Promise((done) => { const f = new FileReader(); f.onload = () => done(f.result); f.readAsArrayBuffer(blob); });
		const wb = new (await import("exceljs")).default.Workbook();
		await wb.xlsx.load(buf);
		return wb.worksheets[0];
	};
	const SHIFT = MS_COLS.findIndex((c) => c[0] === "Shift") + 1;

	it("has_those_columns_with_a_row_for_each_person_under_them", async () => {
		const lines = [];
		(await saved([row({ from: "2026-09-05", attendance: [worked("2026-09-05", "08:30", "17:30"), on("2026-09-07", "Absent")] })]))
			.eachRow((x) => lines.push(x.values.slice(1)));
		const head = lines.findIndex((l) => l[0] === "Emp Code");
		expect(lines[head]).toEqual(MS_COLS.map((c) => c[0]));
		expect(lines[head + 1]).toEqual(["MR001", "Anand", "Office", "08:30", "17:30", 1, 1, 0, 0, "0:00", 1, 0, "9:00"]);
	}, SLOW);

	it("is_wide_enough_for_the_longest_shift_name_and_never_narrower_than_its_head", async () => {
		const long = "Manna Rubber Products Pvt.Ltd-Production12hrshift1";
		const ws = await saved([row({}), row({ people: [{ ...E, default_shift: long }] })]);
		expect(ws.getColumn(SHIFT).width).toBeGreaterThan(long.length);
		expect((await saved([row({})])).getColumn(SHIFT).width).toBe(28);
	}, SLOW);
});

describe("the page", () => {
	beforeEach(() => set(loadedState()));
	afterEach(() => vi.restoreAllMocks());

	it("draws_the_same_columns_as_the_Excel", async () => {
		vi.spyOn(client, "listAll").mockResolvedValue([]);
		await act(async () => { render(<Provider store={store}><MonthlySummary /></Provider>); });
		await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
		expect([...document.querySelectorAll("table.muster thead th")].map((h) => h.textContent)).toEqual(MS_COLS.map((c) => c[0]));
		const first = document.querySelector("table.muster tbody tr");
		expect(first.children).toHaveLength(MS_COLS.length);
		expect(first.textContent).toContain("Anand Raghavan");
	});
});
