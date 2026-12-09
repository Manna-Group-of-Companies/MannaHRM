import { describe, expect, it } from "vitest";
import { RATIO_FULL, RATIO_HALF, getAttendanceRatio, isAutoPunch, ratioFromTimes } from "@/lib/attendanceratio";
import { monthRoster } from "@/lib/roster";

/* A day's attendance ratio (HR, 9 December 2026): "1/2" for an incomplete
   punch record, "1" for a complete one, shown beside the status only. */

const D = "2026-12-03";
const p = (hm, log_type = "IN", extra = {}) => ({ time: `${D} ${hm}:00`, log_type, ...extra });
const auto = (hm, log_type = "OUT") => p(hm, log_type, { device_id: "AUTO-OUT" });

describe("the four cases", () => {
	it("1. a punch-in with no punch-out, and no auto punch-out, is 1/2", () => {
		expect(getAttendanceRatio([p("08:27")])).toBe(RATIO_HALF);
	});

	it("2. only an auto-generated punch, with no real one, is 1/2", () => {
		expect(getAttendanceRatio([auto("17:30")])).toBe(RATIO_HALF);
		expect(getAttendanceRatio([auto("08:30", "IN"), auto("17:30")])).toBe(RATIO_HALF);
	});

	it("3. a punch-out with no punch-in, and no auto punch, is 1/2", () => {
		expect(getAttendanceRatio([p("17:40", "OUT")])).toBe(RATIO_HALF);
	});

	it("4. a punch-in and a punch-out is 1, a real out or an auto one", () => {
		expect(getAttendanceRatio([p("08:27"), p("17:40", "OUT")])).toBe(RATIO_FULL);
		expect(getAttendanceRatio([p("08:27"), auto("17:30")])).toBe(RATIO_FULL);
	});
});

describe("edge cases", () => {
	it("no punch at all is no ratio — an absence, not half a day", () => {
		expect(getAttendanceRatio([])).toBe("");
		expect(getAttendanceRatio(null)).toBe("");
		expect(getAttendanceRatio(undefined)).toBe("");
	});

	it("many punches: the first in and the last out, whatever key was pressed", () => {
		const day = [p("13:30"), p("08:05"), p("13:00", "OUT"), p("17:40", "IN")];
		expect(getAttendanceRatio(day)).toBe(RATIO_FULL);
	});

	it("the same finger read twice is still one punch", () => {
		expect(getAttendanceRatio([p("08:27"), p("08:29")])).toBe(RATIO_HALF);
	});

	it("an auto out before the in does not close the day", () => {
		expect(getAttendanceRatio([auto("04:30"), p("20:36")])).toBe(RATIO_HALF);
	});

	it("a night crossing midnight: the next morning's out closes the evening's in", () => {
		const night = [p("20:36"), { time: "2026-12-04 04:30:00", log_type: "OUT" }];
		expect(getAttendanceRatio(night)).toBe(RATIO_FULL);
		expect(getAttendanceRatio([p("20:36")])).toBe(RATIO_HALF);
	});

	it("missing or null fields are skipped, and a set-aside punch does not count", () => {
		expect(getAttendanceRatio([null, {}, { time: "" }, p("08:27")])).toBe(RATIO_HALF);
		expect(getAttendanceRatio([p("08:27"), p("17:40", "OUT", { skip_auto_attendance: 1 })])).toBe(RATIO_HALF);
	});

	it("knows an auto punch by its flag or its device", () => {
		expect(isAutoPunch({ auto: 1 })).toBe(true);
		expect(isAutoPunch({ is_auto: true })).toBe(true);
		expect(isAutoPunch({ device_id: "auto-close" })).toBe(true);
		expect(isAutoPunch({ device_id: "REG-hr@example.invalid" })).toBe(false);
		expect(isAutoPunch(null)).toBe(false);
	});

	it("from the day's first-in and last-out alone", () => {
		expect(ratioFromTimes("2026-12-03 08:27:00", "2026-12-03 17:40:00")).toBe(RATIO_FULL);
		expect(ratioFromTimes("2026-12-03 20:36:00", "")).toBe(RATIO_HALF);
		expect(ratioFromTimes(null, "2026-12-03 17:40:00")).toBe(RATIO_HALF);
		expect(ratioFromTimes("", null)).toBe("");
	});
});

describe("on the month table", () => {
	it("a night worker's 3 Dec with only its 20:36 in is 1/2, and its status is not changed", () => {
		const rows = monthRoster({
			ym: "2026-12", today: "2026-12-09", shift: "N2",
			window: { start_time: "20:30:00", end_time: "04:30:00" },
			punches: [
				{ name: "a", time: "2026-12-02 20:31:00", log_type: "IN" },
				{ name: "b", time: "2026-12-03 04:31:00", log_type: "OUT" },
				{ name: "c", time: "2026-12-03 20:36:00", log_type: "IN" },
			],
			leave: [], holidays: [], corrections: [],
		});
		const day = (iso) => rows.rows ? rows.rows.find((r) => r.iso === iso) : rows.find((r) => r.iso === iso);
		expect(day("2026-12-02").ratio).toBe(RATIO_FULL);
		expect(day("2026-12-03").ratio).toBe(RATIO_HALF);
		// Drawn ½ on the register and counted there (HR, 9 Dec 2026); still Absent underneath.
		expect(day("2026-12-03").display).toBe("partial");
		expect(day("2026-12-03").status).toBe("absent");
		expect(day("2026-12-05").ratio).toBe("");
	});
});

describe("on the register", () => {
	it("a past day with only a punch-in or only a punch-out is ½ and counted under ½, not A", () => {
		const { rows, counts } = monthRoster({
			ym: "2026-12", today: "2026-12-09", shift: "Office",
			window: { start_time: "09:30:00", end_time: "18:30:00" },
			punches: [
				{ name: "a", time: "2026-12-01 09:24:00", log_type: "IN" },
				{ name: "b", time: "2026-12-02 18:30:00", log_type: "OUT" },
				{ name: "c", time: "2026-12-03 09:20:00", log_type: "IN" },
				{ name: "d", time: "2026-12-03 18:40:00", log_type: "OUT" },
			],
			leave: [], holidays: [], corrections: [],
		});
		const on = (iso) => rows.find((r) => r.iso === iso);
		expect(on("2026-12-01").display).toBe("partial");
		expect(on("2026-12-02").display).toBe("partial");
		expect(on("2026-12-03").display).toBe("full");
		expect(on("2026-12-04").display).toBe("absent");
		expect(counts.partial).toBe(2);
		expect(counts.full).toBe(1);
	});
});
