import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import * as exporter from "@/lib/export";
import { AbsentReport, PresentReport, absentRowsFrom, absentSheet, presentRowsFrom, presentSheet } from "@/features/attendance/RangeReports";
import { ATT_REPORTS, runReport } from "@/features/attendance/reportrun";
import { monthlySummaryRows } from "@/lib/monthlysummary";
import { todayIso } from "@/lib/format";
import { onBooksDuring } from "@/lib/scope";
import { set, store } from "@/store";
import { loadedState } from "./fixture";

/* Present and Absent Reports month wise and by date (HR, 30 December 2026). September 2026's Sundays
   are the 6th, 13th, 20th and 27th. */

const [FROM, TO] = ["2026-09-01", "2026-09-30"];
const E = (name, extra = {}) => ({ name, employee_name: name, employee_number: name, status: "Active", company: "Manna Rubber", default_shift: "Day", ...extra });
const A = (employee, attendance_date, status) => ({ employee, attendance_date, status, docstatus: 1 });
const site = (people, attendance, extra = {}) => ({
	...loadedState(), company: "", employees: people, shiftWindows: { Day: { start_time: "8:30:00", end_time: "17:00:00" } }, shiftWindowState: "ok",
	ddaData: { key: `${FROM}|${TO}|`, state: "ok", err: "", attendance, punches: [], leave: [], overtime: [], ...extra },
});
const figures = (s) => presentRowsFrom(s, FROM, TO).rows.map((r) => [r.emp.name, r.P, r.HD]);
const absences = (s) => absentRowsFrom(s, FROM, TO).rows.map((r) => [r.emp.name, r.AB]);
/* Every working day of the month but the dates given, so only those can be absent. */
const presentBut = (name, ...absent) => Array.from({ length: 30 }, (_, i) => `2026-09-${String(i + 1).padStart(2, "0")}`)
	.filter((iso) => new Date(iso + "T00:00:00").getDay() !== 0)
	.map((iso) => A(name, iso, absent.includes(iso) ? "Absent" : "Present"));

describe("the month", () => {
	it("counts_each_persons_present_and_half_days", () => {
		expect(figures(site([E("B"), E("A")], [A("A", "2026-09-01", "Present"), A("A", "2026-09-02", "Present"),
			A("A", "2026-09-03", "Half Day"), A("A", "2026-09-04", "Absent"), A("B", "2026-09-01", "Work From Home")])))
			.toEqual([["A", 2, 1], ["B", 1, 0]]);
	});

	it("leaves_out_somebody_who_was_never_present", () => {
		expect(figures(site([E("A"), E("Z")], [A("A", "2026-09-01", "Present"), A("Z", "2026-09-01", "Absent")]))).toEqual([["A", 1, 0]]);
	});

	it("has_somebody_who_left_part_way_through_it_and_not_who_left_before", () => {
		const left = (n, on) => E(n, { status: "Left", relieving_date: on });
		expect(figures(site([left("L", "2026-09-10"), left("O", "2026-08-31")],
			[A("L", "2026-09-01", "Present"), A("O", "2026-09-01", "Present")]))).toEqual([["L", 1, 0]]);
		expect(onBooksDuring(E("J", { status: "Left", date_of_joining: "2026-09-05", relieving_date: "2026-09-10" }), FROM, TO)).toBe(true);
		expect(onBooksDuring(E("N", { date_of_joining: "2026-10-01" }), FROM, TO)).toBe(false);
	});

	it("gives_the_days_Monthly_Summary_gives", () => {
		const s = site([E("A")], [A("A", "2026-09-01", "Present"), A("A", "2026-09-06", "Present"), A("A", "2026-09-07", "Half Day")]);
		const [m] = monthlySummaryRows({ people: s.employees, from: FROM, to: TO, attendance: s.ddaData.attendance,
			punches: [], leave: [], overtime: [], holidaysOf: () => [], windows: s.shiftWindows, today: "2026-12-30" });
		expect(figures(s)).toEqual([["A", m.P, m.HD]]);
	});

	it("is_not_ready_on_another_ranges_read", () => {
		expect(presentRowsFrom(site([E("A")], [A("A", "2026-09-01", "Present")]), FROM, "2026-09-15")).toMatchObject({ ready: false, rows: [] });
	});

	it("is_headed_by_its_name_in_the_file_and_part_of_one_by_its_dates", () => {
		const { rows } = presentRowsFrom(site([E("A")], [A("A", "2026-09-01", "Present")]), FROM, TO);
		const sh = presentSheet(rows, FROM, TO);
		expect(sh.sub).toBe("September 2026");
		expect(presentSheet(rows, FROM, "2026-09-15").sub).not.toContain("September 2026");
		expect(sh.head).toEqual(["Emp Code", "Name", "Department", "Company", "Present Days", "Half Days", "Actual Time"]);
		expect(sh.rows[0].slice(4, 6)).toEqual([1, 0]);
	});
});

describe("the month's absences", () => {
	it("counts_each_persons_absent_days_and_leaves_out_who_had_none", () => {
		expect(absences(site([E("B"), E("A"), E("Z")], [...presentBut("A", "2026-09-01", "2026-09-02"),
			...presentBut("B", "2026-09-03"), ...presentBut("Z")]))).toEqual([["A", 2], ["B", 1]]);
	});

	it("does_not_count_a_Sunday_a_half_day_or_approved_leave", () => {
		const rows = presentBut("A").filter((r) => !["2026-09-07", "2026-09-08"].includes(r.attendance_date));
		expect(absences(site([E("A")], [...rows, A("A", "2026-09-07", "Half Day"), A("A", "2026-09-08", "On Leave")]))).toEqual([]);
	});

	it("counts_a_past_day_with_nothing_on_it_and_not_a_day_still_to_come", () => {
		const s = site([E("A")], []);
		s.ddaData.key = "2099-01-01|2099-01-31|";
		expect(absentRowsFrom(s, "2099-01-01", "2099-01-31").rows).toEqual([]);
		expect(absences(site([E("A")], []))).toEqual([["A", 26]]);
	});

	it("has_the_days_of_somebody_who_left_part_way_through_it_up_to_the_day_they_left", () => {
		expect(absences(site([E("L", { status: "Left", relieving_date: "2026-09-03" })], [A("L", "2026-09-01", "Present")]))).toEqual([["L", 2]]);
	});

	it("is_headed_by_its_name_in_the_file", () => {
		const { rows } = absentRowsFrom(site([E("A")], presentBut("A", "2026-09-01")), FROM, TO);
		const sh = absentSheet(rows, FROM, TO);
		expect([sh.title, sh.sub]).toEqual(["Absent Report", "September 2026"]);
		expect(sh.head).toEqual(["Emp Code", "Name", "Company", "Absent Days"]);
		expect(sh.rows[0][3]).toBe(1);
	});
});

describe("the page and the file", () => {
	/* Answers the dates asked for, as the site does. */
	const read = (attendance) => vi.spyOn(client, "listAll").mockImplementation(async (dt, fields, filters) => {
		if (dt !== "Attendance") return [];
		const at = (op) => filters.find((f) => f[0] === "attendance_date" && f[1] === op)[2];
		return (await attendance()).filter((r) => r.attendance_date >= at(">=") && r.attendance_date <= at("<="));
	});
	const days = () => Promise.resolve([A("HR-EMP-00001", "2026-09-01", "Present"), A("HR-EMP-00001", "2026-09-02", "Present")]);
	const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
	const open = async (Page = PresentReport) => {
		await act(async () => { render(<Provider store={store}><Page /></Provider>); });
		await act(async () => { fireEvent.change(screen.getByLabelText("Month"), { target: { value: "2026-09" } }); });
		await settle();
	};
	beforeEach(() => set({ ...loadedState(), company: "" }));
	afterEach(() => vi.restoreAllMocks());

	it("opens_month_wise_and_reads_the_month_picked", async () => {
		read(days);
		await open();
		const trs = [...document.querySelectorAll("tbody tr")];
		expect(trs).toHaveLength(1);
		expect(trs[0].textContent).toContain("Anand Raghavan");
		expect([...trs[0].children].map((c) => c.textContent)[4]).toBe("2");
	});

	it("counts_only_the_dates_picked_once_From_or_To_is_changed", async () => {
		read(days);
		await open();
		await act(async () => { fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-09-02" } }); });
		await settle();
		expect([...document.querySelector("tbody tr").children].map((c) => c.textContent)[4]).toBe("1");
		expect(screen.getByLabelText("Month").value).toBe("");
		expect(screen.getByLabelText("To").value).toBe("2026-09-30");
	});

	it("a_From_after_the_To_is_said_and_not_read", async () => {
		read(days);
		await open();
		await act(async () => { fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-05" } }); });
		await settle();
		expect(document.body.textContent).toContain("Pick a From date on or before the To date");
	});

	it("a_refused_read_is_said_and_never_drawn_as_nobody_present", async () => {
		read(() => Promise.reject(new Error("403")));
		await open();
		expect(screen.getByRole("alert").textContent).toContain("attendance");
		expect(document.body.textContent).not.toContain("Nobody present");
	});

	it("still_has_one_day_with_where_each_punch_was_made", async () => {
		read(days);
		await open();
		await act(async () => { fireEvent.change(screen.getByLabelText("Show"), { target: { value: "day" } }); });
		await settle();
		expect(screen.getByLabelText("Date")).toBeTruthy();
		expect(screen.queryByLabelText("Month")).toBeNull();
	});

	it("comes_from_the_Download_report_dialog_by_dates", async () => {
		expect(ATT_REPORTS.find((r) => r[0] === "present")[2]).toBe("range");
		read(days);
		const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
		expect(await runReport("present", "Excel", { from: FROM, to: TO })).toContain("1 row");
		expect(file.mock.calls[0][0][0].sub).toBe("September 2026");
	});

	it("Absent_opens_month_wise_counts_the_dates_picked_and_still_has_one_day", async () => {
		read(() => Promise.resolve(presentBut("HR-EMP-00001", "2026-09-01", "2026-09-02", "2026-09-22")));
		const anand = () => [...document.querySelectorAll("tbody tr")].find((r) => r.textContent.includes("Anand Raghavan")).children[3].textContent;
		await open(AbsentReport);
		expect(anand()).toBe("3");
		await act(async () => { fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-09-15" } }); });
		await settle();
		expect(anand()).toBe("2");
		await act(async () => { fireEvent.change(screen.getByLabelText("Show"), { target: { value: "day" } }); });
		await settle();
		expect(screen.getByLabelText("Date")).toBeTruthy();
		expect(screen.queryByLabelText("Month")).toBeNull();
	});

	it("Absent_has_no_department_designation_or_machine_code_by_month_or_by_day", async () => {
		const today = todayIso();
		read(() => Promise.resolve([...presentBut("HR-EMP-00001", "2026-09-01"), A("HR-EMP-00001", today, "Absent")]));
		const heads = () => [...document.querySelectorAll("thead th")].map((h) => h.textContent);
		await open(AbsentReport);
		expect(heads()).toEqual(["Emp Code", "Name", "Company", "Absent Days"]);
		await act(async () => { fireEvent.change(screen.getByLabelText("Show"), { target: { value: "day" } }); });
		await settle();
		expect(heads()).toEqual(["Emp Code", "Name", "Company", "Shift", "Status"]);
	});

	it("a_refused_read_is_never_drawn_as_nobody_absent_by_month_or_by_day", async () => {
		read(() => Promise.reject(new Error("403")));
		await open(AbsentReport);
		expect(screen.getByRole("alert").textContent).toContain("attendance");
		expect(document.body.textContent).not.toContain("Nobody absent");
		await act(async () => { fireEvent.change(screen.getByLabelText("Show"), { target: { value: "day" } }); });
		await settle();
		expect(screen.getByRole("alert").textContent).toContain("attendance");
		expect(document.body.textContent).not.toContain("Nobody absent");
	});

	it("Absent_comes_from_the_Download_report_dialog_by_dates", async () => {
		expect(ATT_REPORTS.find((r) => r[0] === "absent")[2]).toBe("range");
		read(() => Promise.resolve(presentBut("HR-EMP-00001", "2026-09-01")));
		const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
		await runReport("absent", "Excel", { from: FROM, to: TO });
		const [sheet] = file.mock.calls[0][0];
		expect(sheet.title).toBe("Absent Report");
		expect(sheet.rows.find((r) => r[1] === "Anand Raghavan")[3]).toBe(1);
	});
});
