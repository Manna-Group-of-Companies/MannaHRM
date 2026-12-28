import { describe, expect, it } from "vitest";
import { autoOtMinutes, otCounts, otDay, otLimitMinutes, parseOtInput, shiftMinutes, OT_APPROVED, OT_PENDING, OT_REJECTED } from "@/lib/overtime";
import { dailyRows, monthRollup } from "@/lib/dailydetail";
import { overtimeByDay } from "@/lib/roster";
import { DDA_COLS, DDA_MONTH_COLS } from "@/data/attendance";

/* ---------------------------------------------------------------------------
   Overtime worked out from the punches, paid only once approved (18 Nov 2026).
   --------------------------------------------------------------------------- */

describe("the OT rule: beyond the shift, from 30 minutes, in half hours", () => {
	it("counts nothing under 30 minutes beyond the shift", () => {
		expect(autoOtMinutes(540 + 29, 540)).toBe(0);
		expect(autoOtMinutes(540, 540)).toBe(0);
		expect(autoOtMinutes(500, 540)).toBe(0);
	});

	it("rounds down to the half hour from 30 minutes", () => {
		expect(autoOtMinutes(540 + 30, 540)).toBe(30);
		expect(autoOtMinutes(540 + 59, 540)).toBe(30);
		expect(autoOtMinutes(540 + 70, 540)).toBe(60);
		expect(autoOtMinutes(540 + 119, 540)).toBe(90);
	});

	it("gives an 8-hour worker on a 12-hour slot four hours", () => {
		expect(autoOtMinutes(12 * 60, 8 * 60)).toBe(240);
	});

	it("earns nothing without a known shift or known hours", () => {
		expect(autoOtMinutes(700, null)).toBe(0);
		expect(autoOtMinutes(0, 540)).toBe(0);
	});

	it("measures a night shift across midnight", () => {
		expect(shiftMinutes({ start_time: "20:30:00", end_time: "8:30:00" })).toBe(720);
		expect(shiftMinutes({ start_time: "8:30:00", end_time: "17:30:00" })).toBe(540);
		expect(shiftMinutes({})).toBe(null);
	});
});

describe("only approved OT is paid", () => {
	it("counts an approved row, and a row from before approval existed", () => {
		expect(otCounts({ hours: 2, status: OT_APPROVED })).toBe(true);
		expect(otCounts({ hours: 2 })).toBe(true);
		expect(otCounts({ hours: 2, status: OT_PENDING })).toBe(false);
		expect(otCounts({ hours: 2, status: OT_REJECTED })).toBe(false);
	});

	it("shows the punches' OT as pending until a row decides the day", () => {
		expect(otDay(null, 90)).toMatchObject({ state: "pending", paidMin: 0, pendingMin: 90 });
		expect(otDay({ hours: 1, status: OT_APPROVED }, 90)).toMatchObject({ state: "approved", paidMin: 60, pendingMin: 0 });
		expect(otDay({ hours: 0, status: OT_REJECTED }, 90)).toMatchObject({ state: "rejected", paidMin: 0, pendingMin: 0 });
		expect(otDay(null, 0)).toMatchObject({ state: "", paidMin: 0, pendingMin: 0 });
	});

	it("leaves pending and rejected rows out of the month's OT by day", () => {
		const m = overtimeByDay([
			{ ot_date: "2026-11-01", hours: 2, status: OT_APPROVED },
			{ ot_date: "2026-11-02", hours: 2, status: OT_REJECTED },
			{ ot_date: "2026-11-03", hours: 2, status: OT_PENDING },
			{ ot_date: "2026-11-04", hours: 1 },
		]);
		expect([...m.keys()]).toEqual(["2026-11-01", "2026-11-04"]);
	});
});

describe("Daily Detail: Overtime is approved, OT Pending is waiting", () => {
	const E = { name: "E1", employee_name: "A", default_shift: "Office", company: "C" };
	const W = { Office: { start_time: "8:30:00", end_time: "17:30:00" } };
	const base = { people: [E], from: "2026-11-02", to: "2026-11-02", windows: W, today: "2026-11-03",
		attendance: [], leave: [], holidaysOf: () => [],
		/* 08:20 to 19:00 is 10:40 against a 9-hour shift: 1:40 over, so 1:30 of OT. */
		punches: [
			{ employee: "E1", time: "2026-11-02 08:20:00", log_type: "IN" },
			{ employee: "E1", time: "2026-11-02 19:00:00", log_type: "OUT" }] };

	it("shows the punches' OT as pending and pays none of it", () => {
		const [r] = dailyRows(base).rows;
		expect(r).toMatchObject({ ot: "", otMin: 0, otPending: "1:30", otPendingMin: 90, otState: "pending", otAutoMin: 90 });
	});

	it("pays the approved hours, even when they differ from the punches", () => {
		const [r] = dailyRows({ ...base, overtime: [{ employee: "E1", ot_date: "2026-11-02", hours: 1, status: OT_APPROVED }] }).rows;
		expect(r).toMatchObject({ ot: "1:00", otMin: 60, otPending: "", otState: "approved", otAutoMin: 90 });
	});

	it("pays nothing and asks nothing for a rejected day", () => {
		const [r] = dailyRows({ ...base, overtime: [{ employee: "E1", ot_date: "2026-11-02", hours: 0, status: OT_REJECTED }] }).rows;
		expect(r).toMatchObject({ ot: "", otMin: 0, otPending: "", otState: "rejected" });
	});

	it("shows approved overtime only: no OT Pending column, day or month (21 Nov 2026)", () => {
		const [g] = monthRollup(dailyRows(base).rows);
		expect(g).toMatchObject({ ot: "" });
		for (const cols of [DDA_COLS, DDA_MONTH_COLS]) {
			expect(cols.map((c) => c[0])).toContain("Overtime");
			expect(cols.map((c) => c[0])).not.toContain("OT Pending");
		}
	});
});

describe("a Sunday worked is all overtime, once approved (28 Dec 2026)", () => {
	const E = { name: "E1", employee_name: "A", default_shift: "Office", company: "C" };
	const W = { Office: { start_time: "8:30:00", end_time: "17:30:00" } };
	/* 27 December 2026 is a Sunday; 08:26 to 18:00 is 9:34. */
	const base = { people: [E], from: "2026-12-27", to: "2026-12-27", windows: W, today: "2026-12-29",
		attendance: [], leave: [], holidaysOf: () => [],
		punches: [
			{ employee: "E1", time: "2026-12-27 08:26:00", log_type: "IN" },
			{ employee: "E1", time: "2026-12-27 18:00:00", log_type: "OUT" }] };
	const site = { employee: "E1", attendance_date: "2026-12-27", docstatus: 1, status: "Present",
		in_time: "2026-12-27 08:26:00", out_time: "2026-12-27 18:00:00", working_hours: 9.07 };

	it("waits for approval, Time In to Time Out, and pays none of it before", () => {
		const [r] = dailyRows(base).rows;
		expect(r).toMatchObject({ statusText: "OT", otState: "pending", otPendingMin: 574, otMin: 0, ot: "" });
	});

	it("is paid once approved, and never once rejected", () => {
		const row = { employee: "E1", ot_date: "2026-12-27" };
		const paid = dailyRows({ ...base, overtime: [{ ...row, hours: 574 / 60, status: OT_APPROVED }] }).rows[0];
		expect(paid).toMatchObject({ otState: "approved", otMin: 574, ot: "9:34", otPendingMin: 0 });
		const no = dailyRows({ ...base, overtime: [{ ...row, hours: 0, status: OT_REJECTED }] }).rows[0];
		expect(no).toMatchObject({ otState: "rejected", otMin: 0, otPendingMin: 0 });
	});

	it("is the whole stretch where hrms counted fewer hours, or the policy said nought", () => {
		expect(dailyRows({ ...base, attendance: [site] }).rows[0].otPendingMin).toBe(574);
		const judged = { ...site, custom_attendance_policy: "P", custom_punch_count: 2, custom_net_hours: 9.07, custom_ot_minutes: 0 };
		expect(dailyRows({ ...base, attendance: [judged] }).rows[0].otPendingMin).toBe(574);
	});

	it("is not held down by a pending row the site made from the old rule", () => {
		const overtime = [{ employee: "E1", ot_date: "2026-12-27", hours: 0.5, status: OT_PENDING }];
		expect(dailyRows({ ...base, overtime }).rows[0].otPendingMin).toBe(574);
		expect(otDay(overtime[0], 90)).toMatchObject({ pendingMin: 30 }); // a working day: the row's own
	});

	it("counts the person's own weekly off the same, and a festival on a working day as before", () => {
		const tue = { ...base, from: "2026-12-29", to: "2026-12-29", today: "2026-12-31",
			punches: base.punches.map((p) => ({ ...p, time: p.time.replace("12-27", "12-29") })) };
		const on = (weekly_off) => dailyRows({ ...tue, holidaysOf: () => [{ holiday_date: "2026-12-29", weekly_off }] }).rows[0];
		expect(on(1).otPendingMin).toBe(574);
		expect(on(0).otPendingMin).toBe(30); // 0:34 past a nine-hour shift
	});

	it("may be a whole day, where a working day's overtime stops at sixteen hours", () => {
		expect(otLimitMinutes(true)).toBe(24 * 60);
		expect(otLimitMinutes(false)).toBe(16 * 60);
	});
});

describe("what somebody types as OT", () => {
	it("reads H:MM and decimal hours, and refuses anything else", () => {
		expect(parseOtInput("2:30")).toBe(150);
		expect(parseOtInput("2.5")).toBe(150);
		expect(parseOtInput("3")).toBe(180);
		expect(parseOtInput("")).toBe(0);
		expect(parseOtInput("2:75")).toBe(null);
		expect(parseOtInput("abc")).toBe(null);
	});
});
