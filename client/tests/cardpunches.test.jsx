import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import Approvals from "@/features/approvals/Approvals";
import { forgetCardPunches } from "@/api/cardpunches";
import { store, set, resetStore, getState } from "@/store";
import { loadedState } from "./fixture";

/* ---------------------------------------------------------------------------
   The in time on a time-correction card (IT, 4 December 2026).

   The card showed only what a correction asked for, so a missed punch-out read
   "In —" though the person had punched in that morning, and HR decided the
   leaving without seeing when the day began. It now shows the punch on record
   for the side the correction leaves alone — plain, beside the bold asked
   time — and measures Working over the two.
   --------------------------------------------------------------------------- */

const asked = [];
let punches; // what Employee Checkin answers, per test
let shifts;  // what Shift Type answers, per test

vi.mock("@/api/client", async (importOriginal) => ({
	...(await importOriginal()),
	listAll: (label, fields, filters) => {
		if (label === "Employee Checkin") {
			asked.push(filters);
			return punches(filters);
		}
		if (label === "Shift Type") return shifts();
		return Promise.resolve([]);
	},
}));

vi.mock("@/api/load", async (importOriginal) => ({
	...(await importOriginal()),
	load: () => Promise.resolve(),
}));

const EMP = "HR-EMP-00001";

/** A missed punch-out: only the leaving is asked for. */
const OUT_ONLY = {
	name: "HR-REG-2026-00090", employee: EMP, employee_name: "Anand Raghavan",
	attendance_date: "2026-12-02", requested_in: "", requested_out: "2026-12-02 18:29:00",
	reason: "Forgot to punch out", status: "Pending Approval", owner: "hr@mannarubber.com",
};

const punch = (time, log_type, more = {}) => ({ name: "EMP-CKIN-" + time, employee: EMP, time, log_type, ...more });

const card = (view, name) =>
	[...view.container.querySelectorAll(".reqhead")].find((h) => h.textContent.includes(name)).nextElementSibling;
/* Planned | Attended, row by row: 0 blank, 1 Planned, 2 Attended,
   3 In, 4 planned in, 5 attended in, 6 Out, 7 planned out, 8 attended out. */
const cell = (view, name, i) => card(view, name).querySelector(".pa").children[i];
const line = (view, name) => card(view, name).querySelector(".onrec").textContent;
const working = (view, name) => card(view, name).querySelector(".hrs").textContent;

async function draw(rows) {
	set({ section: "dashboard", apptab: "attendance", approvals: { ...getState().approvals, attendance: rows } });
	let view;
	await act(async () => { view = render(<Provider store={store}><Approvals /></Provider>); });
	return view;
}

beforeEach(() => {
	asked.length = 0;
	punches = () => Promise.resolve([punch("2026-12-02 09:31:00", "IN", { skip_auto_attendance: 0 })]);
	shifts = () => Promise.resolve([]);
	forgetCardPunches();
	resetStore();
	set(loadedState());
	set({ user: "hr@mannarubber.com" });
});

describe("the in time on a time-correction card", () => {
	it("fills the in time from the record on a missed punch-out, plain beside the asked leaving", async () => {
		const view = await draw([OUT_ONLY]);
		const n = OUT_ONLY.name;

		expect(cell(view, n, 5).textContent).toBe("09:31");
		expect(cell(view, n, 5).className).toBe("rec");
		expect(cell(view, n, 8).textContent).toBe("18:29");
		expect(cell(view, n, 8).className).toBe("att");
		expect(line(view, n)).toBe("On record: IN 09:31 · OUT —");
		expect(working(view, n)).toContain("8 hrs 58 minutes");
	});

	it("reads that one person, from the day before to the next noon", async () => {
		await draw([OUT_ONLY]);
		expect(asked).toEqual([[["employee", "=", EMP],
			["time", ">=", "2026-12-01 00:00:00"], ["time", "<=", "2026-12-03 11:59:59"]]]);
	});

	it("leaves out a punch set aside, and the days either side", async () => {
		punches = () => Promise.resolve([
			punch("2026-12-01 09:00:00", "IN"),
			punch("2026-12-01 18:00:00", "OUT"),
			punch("2026-12-02 08:02:00", "IN", { skip_auto_attendance: 1 }),
			punch("2026-12-02 09:31:00", "IN", { skip_auto_attendance: 0 }),
			punch("2026-12-03 09:05:00", "IN"),
		]);
		const view = await draw([OUT_ONLY]);
		expect(cell(view, OUT_ONLY.name, 5).textContent).toBe("09:31");
		expect(line(view, OUT_ONLY.name)).toBe("On record: IN 09:31 · OUT —");
	});

	it("keeps a time that is asked for, and names what the record holds", async () => {
		punches = () => Promise.resolve([punch("2026-12-02 08:02:00", "IN")]);
		const r = { ...OUT_ONLY, requested_in: "2026-12-02 09:00:00" };
		const view = await draw([r]);

		expect(cell(view, r.name, 5).textContent).toBe("09:00");
		expect(cell(view, r.name, 5).className).toBe("att");
		expect(line(view, r.name)).toBe("On record: IN 08:02 · OUT —");
		expect(working(view, r.name)).toContain("9 hrs 29 minutes");
	});

	it("counts a night shift's morning leaving on the night it began, and marks it +1", async () => {
		shifts = () => Promise.resolve([{ name: "Night", start_time: "20:00:00", end_time: "08:00:00" }]);
		set({ byName: { ...getState().byName, [EMP]: { ...getState().byName[EMP], default_shift: "Night" } } });
		punches = () => Promise.resolve([
			punch("2026-12-02 06:10:00", "OUT"), // the night before's leaving
			punch("2026-12-03 08:04:00", "OUT"),
		]);
		const r = { ...OUT_ONLY, requested_in: "2026-12-02 20:00:00", requested_out: "" };
		const view = await draw([r]);

		expect(cell(view, r.name, 4).textContent).toBe("20:00");
		expect(cell(view, r.name, 5).textContent).toBe("20:00");
		expect(cell(view, r.name, 8).textContent).toBe("08:04 +1");
		expect(cell(view, r.name, 8).className).toBe("rec");
		expect(line(view, r.name)).toBe("On record: IN — · OUT 08:04 +1");
		expect(working(view, r.name)).toContain("12 hrs 4 minutes");
	});

	it("fills Planned from the shift's own window", async () => {
		shifts = () => Promise.resolve([{ name: "General", start_time: "8:30:00", end_time: "17:30:00" }]);
		const view = await draw([OUT_ONLY]);
		expect(cell(view, OUT_ONLY.name, 4).textContent).toBe("08:30");
		expect(cell(view, OUT_ONLY.name, 7).textContent).toBe("17:30");
	});

	it("says so, and draws a dash rather than an empty day, when the site will not say", async () => {
		punches = () => Promise.reject(new Error("Not permitted"));
		const view = await draw([OUT_ONLY]);
		expect(cell(view, OUT_ONLY.name, 5).textContent).toBe("—");
		expect(line(view, OUT_ONLY.name)).toBe("On record: could not be read");
		expect(working(view, OUT_ONLY.name)).toContain("Working: —");
	});

	it("says a day with nothing on it has no punches", async () => {
		punches = () => Promise.resolve([]);
		const view = await draw([OUT_ONLY]);
		expect(line(view, OUT_ONLY.name)).toBe("On record: no punches");
	});

	it("asks the site again on Refresh", async () => {
		const view = await draw([OUT_ONLY]);
		expect(asked).toHaveLength(1);

		punches = () => Promise.resolve([punch("2026-12-02 09:31:00", "IN"), punch("2026-12-02 18:40:00", "OUT")]);
		await act(async () => { view.container.querySelector('button[aria-label="Refresh"]').click(); });

		expect(asked).toHaveLength(2);
		expect(line(view, OUT_ONLY.name)).toBe("On record: IN 09:31 · OUT 18:40");
	});
});
