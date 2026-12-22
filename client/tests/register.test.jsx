import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import Regularization from "@/features/attendance/Regularization";
import { REGISTER_CODE, monthRegister, monthRoster } from "@/lib/roster";
import { store, set, resetStore, getState } from "@/store";
import { loadedState } from "./fixture";

/* ---------------------------------------------------------------------------
   Attendance → Attendance Regularization, before anybody is picked: the
   register. Everybody down the side, the days of the cycle across.

   The one rule worth pinning is that a cell is the same answer the person's own
   month gives for that day — the register is `monthRoster` run per person, not
   a second opinion about what a day was.
   --------------------------------------------------------------------------- */

const IN = (employee, time) => ({ employee, time, log_type: "IN" });
const OUT = (employee, time) => ({ employee, time, log_type: "OUT" });

const PEOPLE = [
	{ name: "E1", employee_name: "Anand", status: "Active" },
	{ name: "E2", employee_name: "Priya", status: "Active" },
];

const base = {
	ym: "2026-08",
	people: PEOPLE,
	punches: [
		IN("E1", "2026-08-03 08:30:00"), OUT("E1", "2026-08-03 17:30:00"),
		IN("E2", "2026-08-03 09:10:00"),
	],
	leave: [{ employee: "E2", from_date: "2026-08-04", to_date: "2026-08-04", status: "Approved" }],
	corrections: [{ employee: "E1", attendance_date: "2026-08-05", status: "Pending Approval" }],
	holidaysOf: () => [{ holiday_date: "2026-08-02", weekly_off: 1 }],
	today: "2026-08-10",
};

describe("the register", () => {
	it("has a row per person and a column per day of the cycle", () => {
		const reg = monthRegister(base);
		expect(reg.map((r) => r.emp.name)).toEqual(["E1", "E2"]);
		expect(reg.every((r) => r.rows.length === 31)).toBe(true);
	});

	it("gives each person only their own punches, leave and corrections", () => {
		const [e1, e2] = monthRegister(base);
		const day = (r, iso) => r.rows.find((d) => d.iso === iso);
		expect(day(e1, "2026-08-03").display).toBe("full");
		// Only a punch-in on a past day: absent to the rule (17 November 2026),
		// drawn ½ on the register (9 December 2026).
		expect(day(e2, "2026-08-03").display).toBe("partial");
		expect(day(e2, "2026-08-04").display).toBe("leave");
		expect(day(e1, "2026-08-04").display).toBe("absent");
		expect(day(e1, "2026-08-05").ar.status).toBe("Pending Approval");
		expect(day(e2, "2026-08-05").ar).toBeNull();
	});

	it("says for every cell exactly what the person's own month says for that day", () => {
		const [e1] = monthRegister(base);
		const own = monthRoster({
			ym: base.ym,
			punches: base.punches.filter((p) => p.employee === "E1"),
			leave: [],
			corrections: base.corrections,
			holidays: base.holidaysOf(),
			shift: "",
			today: base.today,
		});
		expect(e1.rows.map((d) => d.display)).toEqual(own.rows.map((d) => d.display));
	});

	it("reads a day not yet reached as nothing rather than as an absence", () => {
		const [e1] = monthRegister(base);
		expect(e1.rows.find((d) => d.iso === "2026-08-20").display).toBe("unmarked");
		expect(REGISTER_CODE.unmarked).toBe("");
	});

	it("reads a dated night shift as the person's own month does: HPT-047, 14 December 2026", () => {
		const DAY = { name: "Day", start_time: "8:30:00", end_time: "17:00:00" };
		const NIGHT = { name: "Night", start_time: "17:00:00", end_time: "5:00:00" };
		const gate = (employee, time) => ({ employee, time, log_type: "", device_id: "BIO-GATE" });
		const shifts = {
			assignments: [{ employee: "E1", shift_type: "Night", start_date: "2026-12-14", end_date: "2026-12-14" }],
			windows: { Day: DAY, Night: NIGHT },
		};
		const [e1, e2] = monthRegister({
			...base, ...shifts, ym: "2026-12", today: "2026-12-22", leave: [], corrections: [], holidaysOf: () => [],
			people: PEOPLE.map((p) => ({ ...p, default_shift: "Day" })), windowOf: () => DAY,
			punches: [
				gate("E1", "2026-12-14 17:04:00"), gate("E1", "2026-12-15 08:32:00"),
				gate("E2", "2026-12-14 08:28:00"), gate("E2", "2026-12-14 17:04:00"), gate("E2", "2026-12-15 08:32:00"),
			],
		});
		const on = (r, iso) => r.rows.find((d) => d.iso === iso);
		expect(on(e1, "2026-12-14")).toMatchObject({
			display: "full", shift: "Night", inAt: "2026-12-14 17:04:00", outAt: "2026-12-15 08:32:00", hours: "15:28",
		});
		// The morning is the night's leaving, not an arrival on the 15th.
		expect(on(e1, "2026-12-15").inAt).toBe("");
		// Somebody else's dated shift moves nobody else's punches.
		expect(on(e2, "2026-12-15").inAt).toBe("2026-12-15 08:32:00");
	});

	it("uses each person's own calendar", () => {
		const reg = monthRegister({
			...base,
			holidaysOf: (e) => (e.name === "E2" ? [{ holiday_date: "2026-08-06", description: "Onam" }] : []),
		});
		const on6 = reg.map((r) => r.rows.find((d) => d.iso === "2026-08-06").display);
		expect(on6).toEqual(["absent", "holiday"]);
	});
});

describe("the page with nobody picked", () => {
	const draw = () => render(<Provider store={store}><Regularization /></Provider>);

	beforeEach(() => {
		resetStore();
		set(loadedState());
		const ym = new Date().toISOString().slice(0, 7);
		set({
			reg: { ...getState().reg, cycle: ym },
			regGrid: { key: ym, state: "ok", err: "", punches: [], leave: [], ar: [] },
		});
	});

	it("draws the register instead of an empty page", () => {
		const view = draw();
		const table = view.container.querySelector("table.rgrid");
		expect(table).toBeTruthy();
		expect(view.container.textContent).not.toContain("No Employee Selected");
	});

	it("opens on one row per active employee, leaving out anybody who has left", () => {
		const view = draw();
		const rows = view.container.querySelectorAll("table.rgrid tbody tr");
		expect(rows.length).toBe(getState().employees.filter((e) => e.status === "Active").length);
	});

	it("opens a person's month when their name is clicked", async () => {
		const view = draw();
		const first = view.container.querySelector("table.rgrid .rgwho");
		await act(async () => { first.click(); });
		expect(getState().reg.emp).toBeTruthy();
	});
});

describe("late coming and early going on the register", () => {
	const W = { start_time: "09:00:00", end_time: "17:30:00" };

	it("counts a punch-out before the shift's end as early going, and adds up the minutes", () => {
		const { rows, counts } = monthRoster({ ym: "2026-08", today: "2026-08-10", window: W, punches: [
			IN("E1", "2026-08-03 09:10:00"), OUT("E1", "2026-08-03 17:00:00"),
			IN("E1", "2026-08-04 08:55:00"), OUT("E1", "2026-08-04 17:15:00"),
			IN("E1", "2026-08-05 08:50:00"), OUT("E1", "2026-08-05 17:40:00"),
		] });
		expect(rows[2]).toMatchObject({ lateMin: 10, earlyMin: 30 });
		expect(counts).toMatchObject({ lateDays: 1, lateMin: 10, earlyDays: 2, earlyMin: 45 });
	});

	it("does not call a day with only a punch-in early — that is ½, not early", () => {
		const { rows, counts } = monthRoster({ ym: "2026-08", today: "2026-08-10", window: W,
			punches: [IN("E1", "2026-08-03 09:00:00")] });
		expect(rows[2]).toMatchObject({ display: "partial", status: "absent", earlyMin: 0 });
		expect(counts.earlyDays).toBe(0);
	});

	it("draws an Early column beside Late, and flags the day in both corners", () => {
		resetStore();
		set(loadedState());
		const ym = new Date().toISOString().slice(0, 7);
		const emp = getState().employees.find((e) => e.status === "Active" && e.default_shift === "General");
		set({
			shiftWindows: { General: { name: "General", ...W } },
			shiftWindowState: "ok",
			reg: { ...getState().reg, cycle: ym },
			regGrid: { key: ym, state: "ok", err: "", leave: [], ar: [], punches: [
				IN(emp.name, `${ym}-01 09:20:00`), OUT(emp.name, `${ym}-01 17:05:00`),
			] },
		});
		const view = render(<Provider store={store}><Regularization /></Provider>);

		const heads = [...view.container.querySelectorAll("table.rgrid thead th.tot")].map((th) => th.textContent);
		expect(heads.slice(-2)).toEqual(["Late", "Early"]);

		const row = [...view.container.querySelectorAll("table.rgrid tbody tr")]
			.find((tr) => tr.textContent.includes(emp.employee_name));
		const day1 = row.querySelectorAll("td.rgc")[0];
		expect(day1.classList.contains("late")).toBe(true);
		expect(day1.classList.contains("early")).toBe(true);
		expect(day1.getAttribute("title")).toContain("Late 20m");
		expect(day1.getAttribute("title")).toContain("Early out 25m");

		const tots = row.querySelectorAll("td.tot");
		const early = tots[tots.length - 1];
		expect(early.textContent).toBe("1");
		expect(early.getAttribute("title")).toBe("25m early in all");

		/* And the key says what the two corners mean. */
		const key = view.container.querySelector(".rgkey").textContent;
		expect(key).toContain("late coming");
		expect(key).toContain("early going");
	});
});

describe("Late By and Early Out on one person's month", () => {
	it("colours a late day red and an early day blue, and leaves an on-time day blank", async () => {
		resetStore();
		set(loadedState());
		const ym = new Date().toISOString().slice(0, 7);
		const emp = getState().employees.find((e) => e.status === "Active" && e.default_shift === "General");
		set({
			shiftWindows: { General: { name: "General", start_time: "09:00:00", end_time: "17:30:00" } },
			shiftWindowState: "ok",
			reg: { ...getState().reg, cycle: ym, emp: emp.name },
			regMonth: { key: `${emp.name}|${ym}`, state: "ok", err: "", leave: [], ar: [], overtime: [], assignments: [], punches: [
				IN(emp.name, `${ym}-01 09:20:00`), OUT(emp.name, `${ym}-01 17:05:00`),
				IN(emp.name, `${ym}-02 08:55:00`), OUT(emp.name, `${ym}-02 17:40:00`),
			] },
		});
		let view;
		await act(async () => { view = render(<Provider store={store}><Regularization /></Provider>); });

		const late = view.container.querySelectorAll(".rtflag.late");
		const early = view.container.querySelectorAll(".rtflag.early");
		expect([...late].map((x) => x.textContent)).toEqual(["20m"]);
		expect([...early].map((x) => x.textContent)).toEqual(["25m"]);
		expect(late[0].getAttribute("title")).toBe("Late by 20m");
		expect(early[0].getAttribute("title")).toBe("Left 25m early");
	});

	it("says hours and minutes in words, so 4h 30m and 18m cannot be read the same way", async () => {
		const { minutesText } = await import("@/lib/roster");
		expect([270, 18, 120, 61, 0, -5].map(minutesText)).toEqual(["4h 30m", "18m", "2h", "1h 1m", "", ""]);
	});
});
