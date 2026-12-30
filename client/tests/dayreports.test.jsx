import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import * as exporter from "@/lib/export";
import { reportFor } from "@/data/reports";
import { dayInputFrom } from "@/features/attendance/dayinput";
import { ATT_REPORTS, runReport } from "@/features/attendance/reportrun";
import report from "@/features/reports/makeReport";
import { onBooks } from "@/lib/scope";
import { getState, set, store } from "@/store";
import { loadedState } from "./fixture";

/* Present (its Day wise view), In / Out Count and Head Count on the day picked
   (23 December 2026: they read today's punches only, so any other date had
   nobody at work). Present's month is presentmonth.test.jsx. */

const DAY = "2026-08-04";
const E = (name, extra = {}) => ({ name, employee_name: name, employee_number: name, status: "Active", company: "Manna Rubber", default_shift: "Day", ...extra });
const P = (employee, time, log_type = "", extra = {}) => ({ name: employee + time, employee, time, log_type, device_id: "BIO-1", ...extra });
const windows = { Day: { start_time: "8:30:00", end_time: "17:00:00" }, Night: { start_time: "20:00:00", end_time: "8:00:00" } };

const store4 = (people, punches, leave = [], err = "") => ({
	...loadedState(), company: "", employees: people, byName: Object.fromEntries(people.map((e) => [e.name, e])),
	shiftWindows: windows, shiftWindowState: "ok",
	ddaData: { key: `${DAY}|${DAY}|`, state: "ok", err, attendance: [], punches, leave, overtime: [] },
});
const names = (id, s) => reportFor("attendance", id).build(dayInputFrom(s, DAY).input, { day: DAY });

describe("the day a report is asked about", () => {
	it("a_night_workers_morning_leaving_is_on_the_night_it_ends_not_the_next_day", () => {
		const N = E("N", { default_shift: "Night" });
		expect(names("present", store4([N], [P("N", "2026-08-04 08:05:00")]))).toEqual([]);
		const [n] = names("present", store4([N], [P("N", "2026-08-04 19:55:00"), P("N", "2026-08-05 08:05:00")]));
		expect([n.first, n.last, n.punches]).toEqual(["2026-08-04 19:55:00", "2026-08-05 08:05:00", 2]);
	});

	it("a_punch_HR_set_aside_is_not_counted", () => {
		expect(names("present", store4([E("A")], [P("A", "2026-08-04 08:30:00", "", { skip_auto_attendance: 1 })]))).toEqual([]);
	});

	it("head_count_takes_approved_leave_and_not_an_open_application", () => {
		const off = (employee, status) => ({ employee, from_date: DAY, to_date: DAY, status });
		const [g] = names("headcount", store4([E("A"), E("B"), E("C")], [P("A", "2026-08-04 08:30:00")], [off("B", "Approved"), off("C", "Open")]));
		expect([g.team, g.in, g.leave, g.notIn]).toEqual([3, 1, 1, 1]);
	});

	it("counts_who_was_on_the_books_that_day_and_not_who_is_today", () => {
		expect(onBooks(E("J", { date_of_joining: "2026-08-05" }), DAY)).toBe(false);
		expect(onBooks(E("L", { status: "Left", relieving_date: "2026-08-10" }), DAY)).toBe(true);
		expect(onBooks(E("L", { status: "Left", relieving_date: "2026-08-03" }), DAY)).toBe(false);
		expect(onBooks(E("X", { status: "Inactive" }), DAY)).toBe(false);
	});

	it("is_not_ready_on_another_days_read", () => {
		expect(dayInputFrom(store4([E("A")], []), "2026-08-06").ready).toBe(false);
	});
});

describe("the pages and the files", () => {
	const Present = report("attendance", "present");
	const site = (punches) => vi.spyOn(client, "listAll").mockImplementation((dt) =>
		(dt === "Employee Checkin" ? punches() : Promise.resolve([])));
	const punch = () => Promise.resolve([P("HR-EMP-00001", "2026-08-04 09:01:00", "IN")]);
	const open = async () => {
		await act(async () => { render(<Provider store={store}><Present /></Provider>); });
		await act(async () => { fireEvent.change(screen.getByLabelText("Date"), { target: { value: DAY } }); });
		await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
	};
	beforeEach(() => set({ ...loadedState(), company: "" }));
	afterEach(() => vi.restoreAllMocks());

	it("Present_reads_the_punches_of_the_date_picked", async () => {
		site(punch);
		await open();
		expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
		expect(document.querySelector("tbody").textContent).toContain("Anand");
	});

	it("a_refused_read_is_said_and_never_drawn_as_nobody_at_work", async () => {
		site(() => Promise.reject(new Error("403")));
		await open();
		expect(screen.getByRole("alert").textContent).toContain("punches");
		expect(document.body.textContent).not.toContain("No punches have reached");
	});

	it("the_Download_report_dialog_takes_a_day_for_the_two_that_ask_one", async () => {
		for (const k of ["iocount", "headcount"]) expect(ATT_REPORTS.find((r) => r[0] === k)[2]).toBe("day");
		site(punch);
		const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
		expect(await runReport("iocount", "Excel", { day: DAY, from: DAY, to: DAY })).toContain("1 row");
		expect(file.mock.calls[0][0][0].sub).toContain("04");
		expect(getState().ddaData.key).toBe(`${DAY}|${DAY}|`);
	});
});
