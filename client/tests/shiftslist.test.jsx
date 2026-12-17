import { beforeEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Provider } from "react-redux";

import Shifts from "@/features/attendance/Shifts";
import { store, set, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* Attendance → Manage Shift under Manna Treads lists its seven shifts by their
   hours and nothing else (asked for 15 December 2026). */

const MT = "Manna Treads";
const SITE = [
	{ name: "Hi-Tech Pretreads-Cook shift", company: MT },
	{ name: "Hi-Tech Pretreads-Production shift1", company: MT },
	{ name: "Hi-Tech Pretreads-Production shift2", company: MT },
	{ name: "Hi-Tech Pretreads-Production shift4", company: MT },
	{ name: "MT-Day Shift", company: MT },
	{ name: "MT-Night Shift", company: MT },
	{ name: "Manna Rubber Products Pvt.Ltd-Production12hrshift1", company: "Manna Rubber Products Private Limited" },
	{ name: "Unassigned shift", company: "" },
];

const titles = (view) => [...view.container.querySelectorAll(".k-list-row b")].map((b) => b.textContent);

describe("Manage Shift under Manna Treads", () => {
	beforeEach(() => {
		resetStore();
		set(loadedState());
		set({ shiftTypes: SITE, shiftCo: true, shMaster: "shift", shq: "", employees: [] });
	});

	it("lists only the listed shifts the site holds, by their hours, in the list's order", () => {
		set({ company: MT });
		const view = render(<Provider store={store}><Shifts /></Provider>);
		expect(titles(view)).toEqual(["08:30 AM – 05:00 PM", "05:00 PM – 01:00 AM", "08:30 PM – 08:30 AM"]);
	});

	it("still lists every company's shifts by name under All", () => {
		set({ company: "" });
		const view = render(<Provider store={store}><Shifts /></Provider>);
		expect(titles(view)).toContain("Hi-Tech Pretreads-Cook shift");
		expect(titles(view)).toContain("Manna Rubber Products Pvt.Ltd-Production12hrshift1");
	});

	it("shows each shift's start and end under its name, and a listed shift's hours once", () => {
		set({ company: "", shiftWindowState: "ok", shiftWindows: {
			"Unassigned shift": { start_time: "8:30:00", end_time: "16:30:00" },
			"Hi-Tech Pretreads-Production shift1": { start_time: "8:30:00", end_time: "17:00:00" },
		} });
		const view = render(<Provider store={store}><Shifts /></Provider>);
		const row = (title) => [...view.container.querySelectorAll(".k-list-row")]
			.find((r) => r.querySelector("b").textContent === title).querySelector("small").textContent;
		expect(row("Unassigned shift")).toMatch(/^08:30 AM – 04:30 PM · /);
		expect(row("08:30 AM – 05:00 PM")).not.toMatch(/AM/);
		expect(row("Hi-Tech Pretreads-Cook shift")).toMatch(/^0 people/);
	});

	it("finds a shift by its hours", () => {
		set({ company: "", shq: "04:30 pm", shiftWindowState: "ok", shiftWindows: {
			"Unassigned shift": { start_time: "8:30:00", end_time: "16:30:00" },
		} });
		const view = render(<Provider store={store}><Shifts /></Provider>);
		expect(titles(view)).toEqual(["Unassigned shift"]);
	});

	it("leaves another company's list as it was", () => {
		set({ company: "Manna Rubber Products Private Limited" });
		const view = render(<Provider store={store}><Shifts /></Provider>);
		expect(titles(view)).toEqual(["Manna Rubber Products Pvt.Ltd-Production12hrshift1", "Unassigned shift"]);
	});
});
