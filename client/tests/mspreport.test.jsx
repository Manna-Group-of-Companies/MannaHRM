import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import { MspReport, missedDays, mspSheet } from "@/features/attendance/RangeReports";
import { ATT_REPORTS } from "@/features/attendance/reportrun";
import { set, store } from "@/store";
import { loadedState } from "./fixture";

/* MSP Report over a range (22 December 2026: it read today's punches only, so
   every past date came out empty). */

const day = (name, date, i, o) => ({ emp: { name, employee_name: name, employee_number: name }, date, in: i, out: o, status: "Present", shift: "General" });

describe("a missed punch", () => {
	const rows = [
		day("A", "2026-12-01", "08:30", ""), day("B", "2026-12-02", "", "17:00"),
		day("C", "2026-12-02", "08:30", "17:00"), day("D", "2026-12-02", "", ""),
		day("E", "2026-12-22", "08:30", ""), day("F", "2026-12-22", "", "17:00"),
	];

	it("is_a_day_with_one_side_only_and_not_a_whole_day_or_an_empty_one", () => {
		expect(missedDays(rows, "2026-12-23").map((r) => r.emp.name)).toEqual(["E", "F", "B", "A"]);
	});

	it("is_not_somebody_still_at_work_today", () => {
		expect(missedDays(rows, "2026-12-22").map((r) => r.emp.name)).toEqual(["F", "B", "A"]);
	});

	it("says_which_side_is_missing", () => {
		const sh = mspSheet(rows.slice(0, 2), "2026-12-01", "2026-12-02");
		expect(sh.rows.map((r) => r[sh.head.indexOf("Missing")])).toEqual(["IN", "OUT"]);
	});
});

describe("the page", () => {
	beforeEach(() => set(loadedState()));
	afterEach(() => vi.restoreAllMocks());

	it("reads_the_dates_picked_and_lists_a_missed_punch_from_a_past_month", async () => {
		const read = vi.spyOn(client, "listAll").mockImplementation((dt) => Promise.resolve(dt === "Employee Checkin"
			? [{ name: "C1", employee: "HR-EMP-00001", time: "2026-08-04 09:01:00", log_type: "IN" }] : []));
		await act(async () => { render(<Provider store={store}><MspReport /></Provider>); });
		await act(async () => { fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-08-03" } }); });
		await act(async () => { fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-08-07" } }); });
		await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
		expect(read.mock.calls.some(([dt]) => dt === "Employee Checkin")).toBe(true);
		const trs = [...document.querySelectorAll("tbody tr")];
		expect(trs).toHaveLength(1);
		expect(trs[0].textContent).toContain("09:01");
		expect(trs[0].textContent).toContain("OUT");
	});

	it("takes_a_range_in_the_Download_report_dialog_too", () => {
		expect(ATT_REPORTS.find((r) => r[0] === "msp")[2]).toBe("range");
	});
});
