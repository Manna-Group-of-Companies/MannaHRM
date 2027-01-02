import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import * as exporter from "@/lib/export";
import LateEarlyReport, { lateRowsFrom, lateSheets } from "@/features/attendance/LateEarly";
import { ATT_REPORTS, runReport } from "@/features/attendance/reportrun";
import { dailyRows } from "@/lib/dailydetail";
import { lateEarlyDays, lateEarlyPeople } from "@/lib/lateearly";
import { set, store } from "@/store";
import { loadedState } from "./fixture";

/* Late Coming and Early Going Report (HR, 30 December 2026). September 2026's
   Sundays are the 6th, 13th, 20th and 27th; the 1st is a Tuesday. */

const [FROM, TO] = ["2026-09-01", "2026-09-30"];
const WINDOWS = {
	Day: { name: "Day", start_time: "8:30:00", end_time: "17:00:00" },
	Night: { name: "Night", start_time: "20:00:00", end_time: "06:00:00" },
	Late: { name: "Late", start_time: "10:00:00", end_time: "18:30:00" },
};
const E = (name, extra = {}) => ({ name, employee_name: name, employee_number: name, status: "Active", company: "Manna Rubber", default_shift: "Day", ...extra });
/** A day the site wrote, by its two clock times; an out before the in is the next morning. */
const A = (employee, date, inAt, outAt, extra = {}) => {
	const next = new Date(date + "T12:00:00");
	next.setDate(next.getDate() + 1);
	const after = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
	return { employee, attendance_date: date, status: "Present", docstatus: 1, shift: "Day",
		in_time: inAt ? `${date} ${inAt}:00` : null, out_time: outAt ? `${outAt < inAt ? after : date} ${outAt}:00` : null, ...extra };
};
const run = (attendance, extra = {}) => lateEarlyDays({
	people: [E("A")], from: FROM, to: TO, attendance, punches: [], leave: [], overtime: [], assignments: [],
	holidaysOf: () => [], windows: WINDOWS, today: "2026-12-30", now: "2026-12-30 12:00", ...extra,
});
const days = (...a) => run(...a).days.map((r) => [r.date, r.lateBy, r.earlyBy]);

describe("who could be measured at all", () => {
	const who = (attendance, extra) => { const { judged } = run(attendance, extra); return [[...judged.late], [...judged.early]]; };
	it("is_somebody_on_time_every_day_too_so_never_late_is_not_taken_for_nobody_can_say", () => {
		expect(who([A("A", "2026-09-01", "08:30", "17:00")])).toEqual([["A"], ["A"]]);
	});
	it("is_not_somebody_with_no_shift_time_no_punch_or_only_a_Sunday", () => {
		expect(who([A("A", "2026-09-01", "08:30", "17:00", { shift: "" })], { people: [E("A", { default_shift: "" })] })).toEqual([[], []]);
		expect(who([])).toEqual([[], []]);
		expect(who([A("A", "2026-09-06", "10:00", "15:00")])).toEqual([[], []]);
	});
	it("is_for_late_alone_when_every_day_has_only_an_in", () => {
		expect(who([A("A", "2026-09-01", "08:50", "")])).toEqual([["A"], []]);
	});
});

describe("a day somebody was late or left early", () => {
	it("is_measured_from_the_shifts_start_and_to_its_end", () => {
		expect(days([A("A", "2026-09-01", "08:50", "17:00"), A("A", "2026-09-02", "08:30", "16:15"), A("A", "2026-09-03", "09:30", "16:00")]))
			.toEqual([["2026-09-01", 20, 0], ["2026-09-02", 0, 45], ["2026-09-03", 60, 60]]);
	});

	it("is_not_one_on_time_in_early_or_out_late", () => {
		expect(days([A("A", "2026-09-01", "08:30", "17:00"), A("A", "2026-09-02", "07:50", "19:10")])).toEqual([]);
	});

	it("has_the_minutes_Daily_Detail_has", () => {
		const attendance = [A("A", "2026-09-01", "08:50", "16:40")];
		const [r] = dailyRows({ people: [E("A")], from: "2026-09-01", to: "2026-09-01", attendance, punches: [], leave: [],
			overtime: [], holidaysOf: () => [], windows: WINDOWS, today: "2026-12-30" }).rows;
		expect(days(attendance)).toEqual([["2026-09-01", r.lateMin, r.earlyMin]]);
	});

	it("takes_the_sites_own_minutes_where_a_policy_judged_the_day", () => {
		expect(days([A("A", "2026-09-01", "08:50", "16:40", { custom_punch_count: 2, custom_late_minutes: 5, custom_early_minutes: 0 })]))
			.toEqual([["2026-09-01", 5, 0]]);
	});

	it("on_a_night_belongs_to_the_day_it_began_and_ends_the_next_morning", () => {
		const night = (inAt, outAt) => A("A", "2026-09-01", inAt, outAt, { shift: "Night" });
		expect(days([night("20:15", "05:30")])).toEqual([["2026-09-01", 15, 30]]);
		expect(days([night("19:50", "06:10")])).toEqual([]);
	});

	it("on_a_night_reached_after_midnight_is_late_from_the_evening_before", () => {
		const r = { ...A("A", "2026-09-01", "", ""), shift: "Night", in_time: "2026-09-02 00:30:00", out_time: "2026-09-02 06:00:00" };
		expect(days([r])).toEqual([["2026-09-01", 270, 0]]);
	});

	it("is_early_however_long_before_the_end_where_they_came_for_that_shift", () => {
		const windows = { ...WINDOWS, Twelve: { name: "Twelve", start_time: "8:30:00", end_time: "20:30:00" } };
		const day = (date, inAt, outAt) => A("A", date, inAt, outAt, { shift: "Twelve", status: "Half Day" });
		expect(days([day("2026-09-01", "08:30", "14:30"), day("2026-09-02", "14:45", "20:30")], { windows }))
			.toEqual([["2026-09-01", 0, 360], ["2026-09-02", 375, 0]]);
	});
});

describe("who is never named", () => {
	it("somebody_who_worked_a_Sunday_which_is_all_overtime", () => {
		expect(days([A("A", "2026-09-06", "10:00", "13:00")])).toEqual([]);
	});

	it("somebody_on_approved_leave_that_day_half_a_day_included", () => {
		const leave = (status) => ({ leave: [{ employee: "A", leave_type: "Casual Leave", from_date: "2026-09-01", to_date: "2026-09-01", half_day: 1, half_day_date: "2026-09-01", status }] });
		const half = [A("A", "2026-09-01", "12:45", "17:00", { status: "Half Day" })];
		expect(days(half, leave("Approved"))).toEqual([]);
		expect(days(half, leave("Open"))).toEqual([["2026-09-01", 255, 0]]);
	});

	it("somebody_with_one_punch_as_leaving_early", () => {
		expect(days([A("A", "2026-09-01", "", "15:00"), A("A", "2026-09-02", "08:30", "")])).toEqual([]);
	});

	it("somebody_out_for_lunch_before_their_shift_has_ended", () => {
		const punches = [{ employee: "A", time: "2026-09-01 08:20:00", log_type: "IN" }, { employee: "A", time: "2026-09-01 13:00:00", log_type: "OUT" }];
		const at = (now) => days([], { from: "2026-09-01", to: "2026-09-01", today: "2026-09-01", now, punches });
		expect(at("2026-09-01 13:20")).toEqual([]);
		expect(at("2026-09-01 17:05")).toEqual([["2026-09-01", 0, 240]]);
	});

	it("a_night_worker_with_a_day_shift_on_record_or_a_day_worker_with_a_night", () => {
		expect(days([A("A", "2026-09-01", "19:55", "06:05", { late_entry: 1 })])).toEqual([]);
		expect(days([A("A", "2026-09-01", "08:30", "17:00", { shift: "Night" })])).toEqual([]);
	});

	it("somebody_seconds_past_the_start_whom_the_site_marked", () => {
		expect(days([{ ...A("A", "2026-09-01", "", "17:00"), in_time: "2026-09-01 08:30:40", late_entry: 1 }])).toEqual([]);
	});

	it("somebody_HR_gave_a_later_shift_for_the_date_before_the_site_has_written_the_day", () => {
		const today = { from: "2026-09-01", to: "2026-09-01", today: "2026-09-01", now: "2026-09-01 11:00", punches: [{ employee: "A", time: "2026-09-01 09:55:00", log_type: "IN" }] };
		expect(days([], today)).toEqual([["2026-09-01", 85, 0]]);
		expect(days([], { ...today, assignments: [{ employee: "A", shift_type: "Late", start_date: "2026-09-01", end_date: "2026-09-02" }] })).toEqual([]);
	});
});

describe("the people", () => {
	it("each_have_their_days_and_time_added_up_late_and_early_apart", () => {
		const { days: d } = run([A("A", "2026-09-01", "08:50", "17:00"), A("A", "2026-09-02", "09:00", "16:30")]);
		expect(lateEarlyPeople(d)).toMatchObject([{ lateDays: 2, lateBy: 50, earlyDays: 1, earlyBy: 30 }]);
	});

	it("with_no_shift_time_are_counted_and_not_passed_as_on_time", () => {
		const r = run([A("A", "2026-09-01", "11:00", "17:00", { shift: "" }), A("A", "2026-09-02", "11:00", "17:00", { shift: "" })],
			{ people: [E("A", { default_shift: "" })] });
		expect([r.days, r.noShift]).toEqual([[], 1]);
	});
});

const site = (attendance, extra = {}) => ({
	...loadedState(), company: "", employees: [E("B"), E("A")], shiftWindows: WINDOWS, shiftWindowState: "ok",
	datedShifts: { key: `${FROM}|${TO}`, state: "ok", err: "", rows: [] },
	ddaData: { key: `${FROM}|${TO}|`, state: "ok", err: "", attendance, punches: [], leave: [], overtime: [] }, ...extra,
});
const both = [A("A", "2026-09-01", "08:50", "17:00"), A("B", "2026-09-02", "08:30", "16:00")];

describe("the report off the store", () => {
	it("keeps_only_the_kind_asked_for", () => {
		const names = (kind) => lateRowsFrom(site(both), FROM, TO, kind).people.map((r) => r.emp.name);
		expect([names(""), names("late"), names("early")]).toEqual([["A", "B"], ["A"], ["B"]]);
	});

	it("has_the_days_of_somebody_who_has_since_left", () => {
		const s = site([A("L", "2026-09-01", "08:50", "17:00")], { employees: [E("L", { status: "Left", relieving_date: "2026-09-10" })] });
		expect(lateRowsFrom(s, FROM, TO).days).toHaveLength(1);
	});

	it("says_a_refused_read_of_shift_hours_or_dated_shifts_and_never_that_nobody_is_late", () => {
		expect(lateRowsFrom(site(both, { shiftWindowState: "none" }), FROM, TO)).toMatchObject({ ready: false, err: expect.stringContaining("shift hours") });
		expect(lateRowsFrom(site(both, { datedShifts: { key: `${FROM}|${TO}`, state: "ok", err: "no dated shifts", rows: [] } }), FROM, TO))
			.toMatchObject({ ready: false, err: "no dated shifts" });
		expect(lateRowsFrom(site(both, { shiftWindowState: "loading" }), FROM, TO)).toMatchObject({ ready: false, err: "" });
	});

	it("comes_as_a_file_by_person_and_by_day_whose_tabs_Excel_will_take", () => {
		const [m, d] = lateSheets(lateRowsFrom(site(both), FROM, TO), FROM, TO);
		expect([m.title, d.title].every((t) => t.length <= 31)).toBe(true);
		expect(m.sub).toBe("September 2026");
		expect(m.head).toEqual(["Emp Code", "Name", "Company", "Late Days", "Late Time", "Early Days", "Early Time"]);
		expect(m.rows[0]).toEqual(["A", "A", "Manna Rubber", 1, "0:20", 0, ""]);
		expect(d.head).toEqual(["Date", "Emp Code", "Name", "Company", "Shift", "In", "Out", "Late By", "Early By"]);
		expect(d.rows[0].slice(4)).toEqual(["08:30-17:00", "08:30", "16:00", "", "1:00"]);
	});
});

describe("the page", () => {
	const read = (attendance) => vi.spyOn(client, "listAll").mockImplementation(async (dt, fields, filters) => {
		if (dt === "Shift Type") return Object.values(WINDOWS);
		if (dt !== "Attendance") return [];
		const at = (op) => filters.find((f) => f[0] === "attendance_date" && f[1] === op)[2];
		return (await attendance()).filter((r) => r.attendance_date >= at(">=") && r.attendance_date <= at("<="));
	});
	const anand = () => Promise.resolve([A("HR-EMP-00001", "2026-09-01", "08:50", "17:00"), A("HR-EMP-00001", "2026-09-02", "08:30", "16:15")]);
	const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
	const pick = async (label, value) => {
		await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); });
		await settle();
	};
	const open = async () => {
		await act(async () => { render(<Provider store={store}><LateEarlyReport /></Provider>); });
		await pick("Month", "2026-09");
	};
	const heads = () => [...document.querySelectorAll("thead th")].map((h) => h.textContent);
	const cells = () => [...document.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => c.textContent));
	beforeEach(() => set({ ...loadedState(), company: "", shiftWindows: {}, shiftWindowState: "", datedShifts: { key: "", state: "", err: "", rows: [] },
		ddaData: { key: "", state: "", err: "", attendance: [], punches: [], leave: [], overtime: [] } }));
	afterEach(() => vi.restoreAllMocks());

	it("opens_month_wise_a_line_per_person_with_the_time_in_words", async () => {
		read(anand);
		await open();
		expect(cells()).toHaveLength(1);
		expect(cells()[0].slice(3)).toEqual(["1", "20m", "1", "45m"]);
	});

	it("day_wise_is_a_line_for_each_day_newest_first_with_its_punches", async () => {
		read(anand);
		await open();
		await pick("Show", "day");
		expect(cells().map((c) => c.slice(4))).toEqual([["08:30-17:00", "08:30", "16:15", "—", "45m"], ["08:30-17:00", "08:50", "17:00", "20m", "—"]]);
	});

	it("shows_late_coming_or_early_going_alone_with_its_own_columns_and_name", async () => {
		read(anand);
		await open();
		await pick("Type", "late");
		expect(heads()).toEqual(["Emp Code", "Name", "Company", "Late Days", "Late Time"]);
		expect(document.querySelector(".legend").textContent).toContain("Late Coming Report");
		await pick("Type", "early");
		await pick("Show", "day");
		expect(heads().slice(-1)).toEqual(["Early By"]);
		expect(cells()).toHaveLength(1);
	});

	it("counts_only_the_dates_picked", async () => {
		read(anand);
		await open();
		await pick("From", "2026-09-02");
		expect(cells()[0].slice(3)).toEqual(["0", "—", "1", "45m"]);
		await pick("From", "2026-10-05");
		expect(document.body.textContent).toContain("Pick a From date on or before the To date");
	});

	it("a_refused_read_is_said_and_never_drawn_as_nobody_late", async () => {
		read(() => Promise.reject(new Error("403")));
		await open();
		expect(screen.getByRole("alert").textContent).toContain("attendance");
		expect(document.body.textContent).not.toContain("Nobody late");
	});

	it("is_in_Daily_Details_own_file_too_with_the_same_minutes", async () => {
		read(anand);
		const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
		await runReport("late", "Excel", { from: FROM, to: TO });
		const [month] = file.mock.calls[0][0];
		await runReport("daily", "Excel", { from: FROM, to: TO });
		const [[sh]] = file.mock.calls.at(-1);
		const mins = (t) => (t ? Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]) : 0);
		const sum = (rows, head, name) => rows.filter((r) => !r.band).reduce((n, r) => n + mins(r[head.indexOf(name)]), 0);
		const was = [sum(month.rows, month.head, "Late Time"), sum(month.rows, month.head, "Early Time")];
		expect(was.every((n) => n > 0)).toBe(true);
		expect([sum(sh.rows, sh.head, "Late Coming By"), sum(sh.rows, sh.head, "Early Going By")]).toEqual(was);
	});

	it("comes_from_the_Download_report_dialog_by_dates_with_both_tabs", async () => {
		expect(ATT_REPORTS.find((r) => r[0] === "late")[2]).toBe("range");
		read(anand);
		const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
		expect(await runReport("late", "Excel", { from: FROM, to: TO })).toContain("1 row");
		expect(file.mock.calls[0][0].map((sh) => sh.rows.length)).toEqual([1, 2]);
	});
});
