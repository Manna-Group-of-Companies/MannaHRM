import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Provider } from "react-redux";

import Regularization from "@/features/attendance/Regularization";
import { REGISTER_CODE, halfDayOn, monthRoster, registerCode, stateOf } from "@/lib/roster";
import { store, set, resetStore, getState } from "@/store";
import { loadedState } from "./fixture";

/* ---------------------------------------------------------------------------
   An approved half-day leave on Attendance → Employee Attendance.

   HR, 14 December 2026: once a half-day leave is approved, the day reads FD.
   Before, the register ignored `half_day` — JIJU KRISHNAN's 8 December (in
   08:19, out 13:09, half-day Casual Leave approved) read P, and his 12th (the
   same, with the punches set aside by hrms) read L.
   --------------------------------------------------------------------------- */

const PUNCH = (time, extra = {}) => ({ time, log_type: "", ...extra });
const HALF = (iso, status = "Approved", extra = {}) => ({
	from_date: iso, to_date: iso, half_day: 1, half_day_date: iso,
	status, leave_type: "Casual Leave", ...extra,
});

const base = { ym: "2026-12", today: "2026-12-14", punches: [], leave: [], holidays: [], corrections: [] };
const day = (out, iso) => out.rows.find((r) => r.iso === iso);

describe("an approved half-day leave reads FD", () => {
	it("an approved half-day leave reads FD on a day with an in and an out", () => {
		const out = monthRoster({ ...base,
			punches: [PUNCH("2026-12-08 08:19:36"), PUNCH("2026-12-08 13:09:08")],
			leave: [HALF("2026-12-08")] });
		expect(day(out, "2026-12-08").display).toBe("halfleave");
		expect(registerCode(day(out, "2026-12-08"))).toBe("FD");
		/* The times and hours stay on the day. */
		expect(day(out, "2026-12-08").workMin).toBeGreaterThan(0);
	});

	it("an approved half-day leave reads FD when hrms set the day's punches aside", () => {
		const out = monthRoster({ ...base,
			punches: [
				PUNCH("2026-12-12 08:01:28", { skip_auto_attendance: 1 }),
				PUNCH("2026-12-12 13:08:54", { skip_auto_attendance: 1 }),
			],
			leave: [HALF("2026-12-12")] });
		expect(day(out, "2026-12-12").display).toBe("halfleave");
	});

	it("an approved half-day leave reads FD today, while the person is still in", () => {
		const out = monthRoster({ ...base,
			punches: [PUNCH("2026-12-14 07:48:06")],
			leave: [HALF("2026-12-14")] });
		expect(day(out, "2026-12-14").display).toBe("halfleave");
	});

	it("an approved half-day leave reads FD on a day still to come", () => {
		const out = monthRoster({ ...base, leave: [HALF("2026-12-18")] });
		expect(day(out, "2026-12-18").display).toBe("halfleave");
	});

	it("an approved half-day leave reads FD on a past day with only one punch, not ½", () => {
		const out = monthRoster({ ...base,
			punches: [PUNCH("2026-12-08 08:19:36")],
			leave: [HALF("2026-12-08")] });
		expect(day(out, "2026-12-08").display).toBe("halfleave");
	});

	it("a one-day half-day leave with no half_day_date is still that day", () => {
		const out = monthRoster({ ...base, leave: [HALF("2026-12-08", "Approved", { half_day_date: "" })] });
		expect(day(out, "2026-12-08").display).toBe("halfleave");
	});
});

describe("what is not FD", () => {
	it("a half-day leave nobody has approved yet is not FD", () => {
		const out = monthRoster({ ...base,
			punches: [PUNCH("2026-12-08 08:19:36"), PUNCH("2026-12-08 13:09:08")],
			leave: [HALF("2026-12-08", "Open"), HALF("2026-12-09", "Open")] });
		expect(day(out, "2026-12-08").display).toBe("full");
		expect(day(out, "2026-12-09").display).toBe("unappr");
	});

	it("a rejected half-day leave is not FD", () => {
		const out = monthRoster({ ...base, leave: [HALF("2026-12-09", "Rejected")] });
		expect(day(out, "2026-12-09").display).toBe("absent");
	});

	it("an approved leave for the whole day still reads L", () => {
		const out = monthRoster({ ...base,
			leave: [{ from_date: "2026-12-09", to_date: "2026-12-09", half_day: 0, status: "Approved" }] });
		expect(day(out, "2026-12-09").display).toBe("leave");
	});

	it("only the half_day_date of a longer leave reads FD; its other days are leave", () => {
		const out = monthRoster({ ...base, leave: [{
			from_date: "2026-12-09", to_date: "2026-12-11", half_day: 1, half_day_date: "2026-12-11", status: "Approved",
		}] });
		expect(day(out, "2026-12-09").display).toBe("leave");
		expect(day(out, "2026-12-10").display).toBe("leave");
		expect(day(out, "2026-12-11").display).toBe("halfleave");
	});

	it("a Sunday under a half-day leave is still the week off", () => {
		const out = monthRoster({ ...base, leave: [HALF("2026-12-13")] });
		expect(day(out, "2026-12-13").display).toBe("weekoff");
	});

	it("halfDayOn says no to a leave that is not there", () => {
		expect(halfDayOn(null, "2026-12-08")).toBe(false);
		expect(halfDayOn({ status: "Approved", half_day: 1, half_day_date: "2026-12-09" }, "2026-12-08")).toBe(false);
	});
});

describe("FD in the month's totals and on the page", () => {
	it("counts FD apart from P, so the month's days still add up", () => {
		const out = monthRoster({ ...base,
			punches: [
				PUNCH("2026-12-07 07:47:18"), PUNCH("2026-12-07 18:40:21"),
				PUNCH("2026-12-08 08:19:36"), PUNCH("2026-12-08 13:09:08"),
			],
			leave: [HALF("2026-12-08")] });
		expect(out.counts.full).toBe(1);
		expect(out.counts.halfleave).toBe(1);
		const states = Object.entries(out.counts)
			.filter(([k]) => Object.prototype.hasOwnProperty.call(REGISTER_CODE, k))
			.reduce((a, [, n]) => a + n, 0);
		expect(states).toBe(31);
		expect(stateOf(day(out, "2026-12-08")).label).toBe("Half-day leave approved");
	});

	it("the register prints FD on the day, totals it, and spells it out in the key", () => {
		resetStore();
		set(loadedState());
		const ym = new Date().toISOString().slice(0, 7);
		const emp = getState().employees.find((e) => e.status === "Active");
		/* The 1st, or the 2nd when the 1st is a Sunday — a Sunday is the week off. */
		const dd = new Date(`${ym}-01T00:00:00`).getDay() === 0 ? "02" : "01";
		set({
			reg: { ...getState().reg, cycle: ym },
			regGrid: { key: ym, state: "ok", err: "", ar: [],
				punches: [
					{ employee: emp.name, time: `${ym}-${dd} 08:19:00`, log_type: "IN" },
					{ employee: emp.name, time: `${ym}-${dd} 13:09:00`, log_type: "OUT" },
				],
				leave: [{ employee: emp.name, ...HALF(`${ym}-${dd}`) }],
			},
		});
		const view = render(<Provider store={store}><Regularization /></Provider>);

		const row = [...view.container.querySelectorAll("table.rgrid tbody tr")]
			.find((tr) => tr.textContent.includes(emp.employee_name));
		const day1 = row.querySelectorAll("td.rgc")[Number(dd) - 1];
		expect(day1.textContent).toContain("FD");
		expect(day1.classList.contains("halfleave")).toBe(true);
		expect(day1.getAttribute("title")).toContain("Half-day leave approved");

		const heads = [...view.container.querySelectorAll("table.rgrid thead th.tot")].map((th) => th.textContent);
		const at = heads.indexOf("FD");
		expect(at).toBe(heads.indexOf("P") + 1);
		expect(row.querySelectorAll("td.tot")[at].textContent).toBe("1");

		const key = view.container.querySelector(".rgkey").textContent;
		expect(key).toContain("FDHalf-day leave approved");
	});
});
