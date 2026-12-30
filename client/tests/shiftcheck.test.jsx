import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import { loadShiftCheck, shiftCheckRows } from "@/api/shiftcheck";
import ShiftCheck from "@/features/attendance/ShiftCheck";
import Home from "@/features/dashboard/Home";
import { getState, resetStore, set, store } from "@/store";
import { loadedState } from "./fixture";

/* Shift Check (30 December 2026): whose punches do not match their shift. The
   rule's own cases are shared/fixtures/shift_check.json, run by
   tests/shared.test.js; these are the read, the page and the front page. */

const ANAND = "HR-EMP-00001";
const PRIYA = "HR-EMP-00002";
const SHIFTS = [
	{ name: "General", start_time: "8:30:00", end_time: "20:30:00" },
	{ name: "Night", start_time: "20:30:00", end_time: "8:30:00" },
];
const PUNCHES = [
	[ANAND, "2026-12-28 08:31:00"], [ANAND, "2026-12-28 20:33:00"], [ANAND, "2026-12-29 08:29:00"], [ANAND, "2026-12-29 20:31:00"],
	[PRIYA, "2026-12-28 08:31:00"], [PRIYA, "2026-12-28 20:33:00"], [PRIYA, "2026-12-29 08:29:00"], [PRIYA, "2026-12-29 20:31:00"],
].map(([employee, time]) => ({ employee, time }));
const ON_NIGHT = [{ name: "SA1", employee: ANAND, shift_type: "Night", start_date: "2026-12-20", end_date: null, status: "Active", docstatus: 1 }];

let answers;
const site = () => vi.spyOn(client, "listAll").mockImplementation((dt) => {
	const a = answers[dt];
	return a instanceof Error ? Promise.reject(a) : Promise.resolve(a || []);
});
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
const draw = async (page) => {
	let view;
	await act(async () => { view = render(<Provider store={store}>{page}</Provider>); });
	await settle();
	return view;
};

beforeEach(() => {
	resetStore();
	localStorage.clear();
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(2026, 11, 30, 21, 0));
	answers = { "Employee Checkin": PUNCHES, "Shift Assignment": ON_NIGHT, "Shift Type": SHIFTS };
	const st = loadedState();
	set({
		...st, user: "hr@mannarubber.com", admin: true, connState: "live", company: "",
		employees: st.employees.map((e) => ({ ...e, default_shift: "General" })),
	});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("the page", () => {
	it("lists each day somebody worked the other side of the clock, and nobody whose shift matches", async () => {
		site();
		await draw(<ShiftCheck />);
		const trs = [...document.querySelectorAll("tbody tr")];
		expect(trs).toHaveLength(2);
		for (const tr of trs) expect(tr.textContent).toContain("Anand Raghavan");
		expect(trs[0].textContent).toContain("Night");
		expect(trs[0].textContent).toMatch(/Day\s*08:31\s*20:33/);
		expect(document.body.textContent).toContain("1 person");
		expect(document.body.textContent).not.toContain("Priya Menon");
	});

	it("reads the days before the range, where the run of punches began, and leaves out what HR set aside", async () => {
		const read = site();
		await draw(<ShiftCheck />);
		const [, , filters] = read.mock.calls.find(([dt]) => dt === "Employee Checkin");
		expect(filters).toContainEqual(["time", ">=", "2026-12-15 00:00:00"]);
		expect(filters).toContainEqual(["skip_auto_attendance", "=", 0]);
	});

	it("opens Assign shift on that person alone and those days, with the shift left to HR", async () => {
		site();
		await draw(<ShiftCheck />);
		expect(screen.getAllByRole("button", { name: /^Assign shift to/ })).toHaveLength(1);
		await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Assign shift to Anand Raghavan" })); });
		const box = within(screen.getByRole("dialog"));
		expect(box.getByLabelText("Tick Anand Raghavan").checked).toBe(true);
		expect(box.getAllByLabelText(/^Tick (?!everybody)/)).toHaveLength(1);
		expect(box.getByLabelText("From").value).toBe("2026-12-28");
		expect(box.getByLabelText("To (blank = ongoing)").value).toBe("2026-12-29");
		expect(box.getByLabelText("Shift").value).toBe("");
	});

	it("reads again when the dialog is closed, so a shift just given takes the row away", async () => {
		site();
		await draw(<ShiftCheck />);
		await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Assign shift to Anand Raghavan" })); });
		answers["Shift Assignment"] = [];
		await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: "Close" }).at(-1)); });
		await settle();
		expect(document.body.textContent).toContain("Every shift matches the punches");
	});

	it.each(["Employee Checkin", "Shift Assignment", "Shift Type"])("says so and names nobody when the site refuses %s", async (dt) => {
		answers[dt] = new Error("403");
		site();
		await draw(<ShiftCheck />);
		expect(screen.getByRole("alert").textContent).toContain("would not answer");
		expect(document.querySelector("tbody")).toBeNull();
		expect(document.body.textContent).not.toContain("Every shift matches");
	});
});

describe("the read", () => {
	it("is kept for five minutes, and made again when it is asked for or was refused", async () => {
		const read = site();
		const count = () => read.mock.calls.filter(([dt]) => dt === "Employee Checkin").length;
		await act(() => loadShiftCheck("2026-12-23", "2026-12-30"));
		await act(() => loadShiftCheck("2026-12-23", "2026-12-30"));
		expect(count()).toBe(1);
		await act(() => loadShiftCheck("2026-12-23", "2026-12-30", true));
		expect(count()).toBe(2);
		vi.setSystemTime(new Date(2026, 11, 30, 21, 6));
		await act(() => loadShiftCheck("2026-12-23", "2026-12-30"));
		expect(count()).toBe(3);
	});

	it("names only the company picked, and nobody who has left", async () => {
		site();
		await act(() => loadShiftCheck("2026-12-23", "2026-12-30"));
		const rows = () => shiftCheckRows(getState(), "2026-12-23", "2026-12-30").rows.length;
		expect(rows()).toBe(2);
		await act(async () => set({ company: "Some Other Company" }));
		expect(rows()).toBe(0);
		await act(async () => set({ company: "", employees: getState().employees.map((e) => ({ ...e, status: "Left" })) }));
		expect(rows()).toBe(0);
	});
});

describe("the front page", () => {
	const strip = () => [...document.querySelectorAll(".k-alert")].find((e) => e.textContent.includes("do not match their shift"));

	it("says how many people, on a strip of its own whose button opens the list", async () => {
		site();
		await draw(<Home />);
		expect(strip().textContent).toContain("1 person whose punches do not match their shift");
		await act(async () => { fireEvent.click(within(strip()).getByRole("link", { name: "Shift Check" })); });
		expect([getState().section, getState().subtab]).toEqual(["reports", "shiftcheck"]);
	});

	it("draws no strip when every shift matches, or when the site would not say", async () => {
		answers["Shift Assignment"] = [];
		site();
		await draw(<Home />);
		expect(strip()).toBeUndefined();
	});

	it("reads nothing for a login that is not shown Shift Check", async () => {
		const read = site();
		await act(async () => set({ admin: false }));
		await draw(<Home />);
		expect(read.mock.calls.some(([dt]) => dt === "Employee Checkin")).toBe(false);
		expect(strip()).toBeUndefined();
	});
});
