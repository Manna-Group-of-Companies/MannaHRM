import { describe, expect, it } from "vitest";

import {
	ROSTER_STATES, registerCode, stateOf, dayAfter, dayMinutes, dayPunches, daysOf, placeLateOuts, placeTypedOuts, monthRoster, spanHours, workDateOf, workDayPunches,
} from "../src/lib/roster.js";

/* ---------------------------------------------------------------------------
   One person's month.

   These rows are read to decide whether somebody was paid for a day, so every
   rule that decides one gets a test named after the rule. The order the day's
   status is settled in belongs to `rules.js` and is tested there; what is
   tested here is everything that sits around it — the times, the hours, the
   weekly-off half of "holiday", and the correction against the day.

   Relative import and no React: this runs the same functions the page does, in
   Node. CLAUDE.md §3.
   --------------------------------------------------------------------------- */

const IN = (t) => ({ log_type: "IN", time: t });
const OUT = (t) => ({ log_type: "OUT", time: t });

/** A month with nothing in it, so each test adds only what it is about. */
const base = {
	ym: "2026-08",
	punches: [],
	leave: [],
	holidays: [],
	corrections: [],
	shift: "Office Shift",
	today: "2026-09-01",
};

const dayOn = (out, iso) => out.rows.find((r) => r.iso === iso);

describe("daysOf", () => {
	it("gives every day of the month and stops at the last one", () => {
		expect(daysOf("2026-08")).toHaveLength(31);
		expect(daysOf("2026-09")).toHaveLength(30);
	});

	it("knows February in a leap year from February in an ordinary one", () => {
		expect(daysOf("2024-02")).toHaveLength(29);
		expect(daysOf("2026-02")).toHaveLength(28);
	});

	it("hands back nothing for a cycle that is not one", () => {
		expect(daysOf("")).toEqual([]);
		expect(daysOf("nonsense")).toEqual([]);
	});
});

describe("dayPunches", () => {
	it("takes the earliest in and the latest out, not the first two rows", () => {
		/* A gate that double-reads puts four rows on a day. Taken in arrival
		   order the second read is the punch-out, and a nine-hour day is
		   reported as four minutes. */
		const { inAt, outAt } = dayPunches([
			IN("2026-08-03 08:22:00"),
			IN("2026-08-03 08:26:00"),
			OUT("2026-08-03 17:25:00"),
			OUT("2026-08-03 17:29:00"),
		]);
		expect(inAt).toBe("2026-08-03 08:22:00");
		expect(outAt).toBe("2026-08-03 17:29:00");
	});

	it("treats a log type it does not recognise as an arrival", () => {
		/* The bridge writes IN and OUT; a device configured by somebody else can
		   write neither. Counting an unknown type as an arrival is the safe
		   rounding — it makes somebody present rather than absent. */
		expect(dayPunches([{ log_type: "", time: "2026-08-03 08:00:00" }]).inAt)
			.toBe("2026-08-03 08:00:00");
	});

	it("says nothing for a day with no punches", () => {
		expect(dayPunches([])).toEqual({ inAt: "", outAt: "" });
	});

	it("a gate day with no direction on any punch is its first punch in and its last out", () => {
		/* Most gates report every punch as 0 and the bridge sends no log type.
		   Read as all arrivals, a whole day at the gate was "in, never out". */
		const gate = (t) => ({ log_type: "", time: t });
		expect(dayPunches([gate("2026-08-03 17:31:00"), gate("2026-08-03 08:29:00"), gate("2026-08-03 12:02:00")]))
			.toEqual({ inAt: "2026-08-03 08:29:00", outAt: "2026-08-03 17:31:00" });
	});

	it("a finger read twice at the gate is one arrival, not a day that ended four minutes in", () => {
		const gate = (t) => ({ time: t });
		expect(dayPunches([gate("2026-08-03 08:29:00"), gate("2026-08-03 08:33:00")]))
			.toEqual({ inAt: "2026-08-03 08:29:00", outAt: "" });
	});

	it("a leaving punched with the IN key is still the day's out", () => {
		/* Hi-Tech's gate, HRI-053, 3 November 2026: 08:25 IN and 18:02 IN. Read
		   by the key it was "in, never out"; Factor HR paid it as a full day. */
		expect(dayPunches([IN("2026-11-03 08:25:39"), IN("2026-11-03 18:02:21")]))
			.toEqual({ inAt: "2026-11-03 08:25:39", outAt: "2026-11-03 18:02:21" });
	});

	it("an arrival punched with the OUT key is still the day's in", () => {
		expect(dayPunches([OUT("2026-11-03 08:25:00"), OUT("2026-11-03 18:02:00")]))
			.toEqual({ inAt: "2026-11-03 08:25:00", outAt: "2026-11-03 18:02:00" });
	});

	it("an IN pressed just before the OUT at the end of the day does not move the out earlier", () => {
		/* HRI-053, 10 November 2026: IN at 18:03, then OUT at 18:04. */
		expect(dayPunches([IN("2026-11-10 08:25:18"), IN("2026-11-10 18:03:33"), OUT("2026-11-10 18:04:07")]))
			.toEqual({ inAt: "2026-11-10 08:25:18", outAt: "2026-11-10 18:04:07" });
	});

	it("an IN and an OUT a few minutes apart are one finger read twice, not a four-minute day", () => {
		expect(dayPunches([IN("2026-11-03 08:25:00"), OUT("2026-11-03 08:28:00")]))
			.toEqual({ inAt: "2026-11-03 08:25:00", outAt: "" });
	});

	it("total hours count a part-minute as a whole one, as Factor HR does", () => {
		/* HRI-053's week: Factor HR shows 09:35, 09:38 and 09:36. */
		expect(spanHours("2026-11-04 08:26:23", "2026-11-04 18:00:44")).toBe("09:35");
		expect(spanHours("2026-11-05 08:26:22", "2026-11-05 18:03:48")).toBe("09:38");
		expect(spanHours("2026-11-06 08:26:21", "2026-11-06 18:01:49")).toBe("09:36");
		expect(spanHours("2026-11-03 08:25:00", "2026-11-03 18:02:00")).toBe("09:37");
		expect(dayMinutes("2026-11-04 08:26:23", "2026-11-04 18:00:44", null).workMin).toBe(575);
	});

	it("a punch after midnight by somebody who worked the day before is that day's Time Out", () => {
		/* HPT-015, 3–4 November 2026: Factor HR shows 3 Nov as 05:15–01:12. */
		const P = (t) => ({ employee: "E", time: t });
		const out = monthRoster({ ...base, ym: "2026-11", today: "2026-11-17",
			punches: [P("2026-11-03 05:15:00"), P("2026-11-03 16:58:00"), P("2026-11-04 01:12:00"), P("2026-11-05 08:29:00"), P("2026-11-05 20:30:00")] });
		const day = (iso) => out.rows.find((r) => r.iso === iso);
		expect([day("2026-11-03").inAt, day("2026-11-03").outAt]).toEqual(["2026-11-03 05:15:00", "2026-11-04 01:12:00"]);
		expect(day("2026-11-04").inAt).toBe("");
		expect([day("2026-11-05").inAt, day("2026-11-05").outAt]).toEqual(["2026-11-05 08:29:00", "2026-11-05 20:30:00"]);
	});

	it("an early punch with nothing the day before stays an arrival on its own day", () => {
		const P = (t) => ({ employee: "E", time: t });
		expect(placeLateOuts([P("2026-11-04 03:30:00")])[0].work_day).toBeUndefined();
		expect(placeLateOuts([P("2026-11-03 09:00:00"), P("2026-11-04 04:10:00")])[1].work_day).toBeUndefined();
		expect(placeLateOuts([P("2026-11-03 09:00:00"), P("2026-11-04 03:59:00")])[1].work_day).toBe("2026-11-03");
	});

	it("a lone OUT stays a leaving with its arrival missing", () => {
		/* With one punch the key is all there is to go on. */
		expect(dayPunches([OUT("2026-11-04 08:29:00")])).toEqual({ inAt: "", outAt: "2026-11-04 08:29:00" });
	});
});

describe("the shift HR gave decides which day a punch is for (10 December 2026)", () => {
	const P = (t, more) => ({ employee: "E", time: t, device_id: "BIO-GATE", ...more });

	it("a day shift HR assigned keeps its own morning: MRP-044, 6–9 December 2026", () => {
		/* Nights to the 6th, then put on 08:30–20:30 from the 7th. HR typed the
		   Sunday night in (20:30 IN, 08:26 OUT); the gate took 08:26 on Monday
		   as he stayed for the day. Each evening used to take the next morning,
		   so the 7th read 20:38→08:25 and the 8th 20:52→08:21. */
		const DAY = "Production12hrshift1";
		const NIGHT = "Production8hrshift2";
		const out = monthRoster({ ...base, ym: "2026-12", today: "2026-12-09",
			shift: NIGHT, window: { start_time: "20:30:00", end_time: "4:30:00" },
			windows: { [DAY]: { start_time: "8:30:00", end_time: "20:30:00" } },
			assignments: [{ shift_type: DAY, start_date: "2026-12-07", end_date: "2026-12-12" }],
			punches: [
				{ employee: "E", time: "2026-12-06 20:30:00", log_type: "IN", device_id: "REG-hr" },
				{ employee: "E", time: "2026-12-07 08:26:00", log_type: "OUT", device_id: "REG-hr" },
				P("2026-12-07 08:26:03"), P("2026-12-07 20:38:56"),
				P("2026-12-08 08:25:21"), P("2026-12-08 20:52:53"),
				P("2026-12-09 08:21:51"),
			] });
		const day = (iso) => { const r = out.rows.find((x) => x.iso === iso); return [r.inAt.slice(5, 16), r.outAt.slice(5, 16)]; };
		expect(day("2026-12-06")).toEqual(["12-06 20:30", "12-07 08:26"]);
		expect(day("2026-12-07")).toEqual(["12-07 08:26", "12-07 20:38"]);
		expect(day("2026-12-08")).toEqual(["12-08 08:25", "12-08 20:52"]);
		expect(day("2026-12-09")).toEqual(["12-09 08:21", ""]);
	});

	it("a day worker with no dated shift is never read as nights", () => {
		/* SANKAR BARUAH (HPT-069), 1–4 December 2026: in about 08:27, out
		   about 20:32, every day, on Production shift1. The guess from the
		   punches chained these into 20:32→08:28 nights. */
		const out = monthRoster({ ...base, ym: "2026-12", today: "2026-12-09",
			shift: "S1", window: { start_time: "8:30:00", end_time: "17:00:00" },
			punches: [P("2026-11-30 20:31:00"), P("2026-12-01 08:27:50"), P("2026-12-01 20:32:26"),
				P("2026-12-02 08:28:44"), P("2026-12-02 20:32:06")] });
		const day = (iso) => { const r = out.rows.find((x) => x.iso === iso); return [r.inAt.slice(5, 16), r.outAt.slice(5, 16)]; };
		expect(day("2026-12-01")).toEqual(["12-01 08:27", "12-01 20:32"]);
		expect(day("2026-12-02")).toEqual(["12-02 08:28", "12-02 20:32"]);
	});

	it("a night shift HR gave still ends the next morning", () => {
		const out = monthRoster({ ...base, ym: "2026-12", today: "2026-12-09",
			shift: "N", window: { start_time: "20:30:00", end_time: "8:30:00" },
			punches: [P("2026-12-01 20:21:00"), P("2026-12-02 08:33:00")] });
		const d = out.rows.find((r) => r.iso === "2026-12-01");
		expect([d.inAt, d.outAt]).toEqual(["2026-12-01 20:21:00", "2026-12-02 08:33:00"]);
	});
});

describe("a typed In and Out are one stretch of work (16 December 2026)", () => {
	/* ELDHO KURIAKOSE (HPT-077), a driver, on Manna Fleet, as the site holds
	   them: In 08:19 on the 7th, Out 07:09 on the 8th, then the 8th's own
	   presses. Fleet draws the 7th as 08:19–07:09; the grid read it ½. */
	const F = (t, key, trip) => ({ employee: "HR-EMP-00027", time: t, log_type: key, device_id: trip });
	const ELDHO = [
		F("2026-12-07 08:19:24", "IN", "FLEET-DATT-2026-00957"),
		F("2026-12-08 07:09:25", "OUT", "FLEET-DATT-2026-00957"),
		F("2026-12-08 07:09:37", "IN", "FLEET-DATT-2026-00988"),
		F("2026-12-08 07:09:46", "OUT", "FLEET-DATT-2026-00988"),
		F("2026-12-08 07:09:52", "IN", "FLEET-DATT-2026-00988"),
		F("2026-12-08 17:39:33", "OUT", "FLEET-DATT-2026-00988"),
		F("2026-12-09 08:52:15", "IN", "FLEET-DATT-2026-01012"),
		F("2026-12-09 18:03:37", "OUT", "FLEET-DATT-2026-01012"),
	];
	const S1 = { shift: "Hi-Tech Pretreads-Production shift1", window: { start_time: "8:30:00", end_time: "17:00:00" } };

	it("the next morning's Out ends the day its In began, as Fleet draws it", () => {
		const out = monthRoster({ ...base, ...S1, ym: "2026-12", today: "2026-12-16", punches: ELDHO });
		const day = (iso) => { const r = out.rows.find((x) => x.iso === iso); return [r.inAt.slice(5, 16), r.outAt.slice(5, 16)]; };
		expect(day("2026-12-07")).toEqual(["12-07 08:19", "12-08 07:09"]);
		expect(day("2026-12-08")).toEqual(["12-08 07:09", "12-08 17:39"]);
		expect(day("2026-12-09")).toEqual(["12-09 08:52", "12-09 18:03"]);
	});

	it("moves only that one Out", () => {
		const moved = placeTypedOuts(ELDHO).filter((r) => r.work_day);
		expect(moved.map((r) => [r.time, r.work_day])).toEqual([["2026-12-08 07:09:25", "2026-12-07"]]);
	});

	it("never moves a fingerprint machine's punch, whatever key it carries", () => {
		const gate = [F("2026-12-07 08:19:24", "IN", "BIO-NYU7262002047"), F("2026-12-08 07:09:25", "OUT", "BIO-NYU7262002047")];
		expect(placeTypedOuts(gate).every((r) => !r.work_day)).toBe(true);
	});

	it("leaves an Out whose punch before it is not a typed In", () => {
		expect(placeTypedOuts([F("2026-12-07 08:19:24", "IN", "BIO-GATE"), F("2026-12-08 07:09:25", "OUT", "FLEET-1")])
			.every((r) => !r.work_day)).toBe(true);
		expect(placeTypedOuts([F("2026-12-07 08:19:24", "OUT", "FLEET-1"), F("2026-12-08 07:09:25", "OUT", "FLEET-1")])
			.every((r) => !r.work_day)).toBe(true);
	});

	it("leaves an Out more than a day after its In on its own day", () => {
		/* In on the 7th, the Out forgotten, Out on the 8th at 17:39: two days, not one trip. */
		expect(placeTypedOuts([F("2026-12-07 08:19:24", "IN", "FLEET-1"), F("2026-12-08 17:39:33", "OUT", "FLEET-1")])
			.every((r) => !r.work_day)).toBe(true);
	});

	it("never joins two people's punches", () => {
		const other = { ...F("2026-12-08 07:09:25", "OUT", "FLEET-2"), employee: "HR-EMP-99999" };
		expect(placeTypedOuts([F("2026-12-07 08:19:24", "IN", "FLEET-1"), other]).every((r) => !r.work_day)).toBe(true);
	});

	it("leaves a set-aside punch where it is", () => {
		const aside = { ...F("2026-12-08 07:09:25", "OUT", "FLEET-1"), skip_auto_attendance: 1 };
		expect(placeTypedOuts([F("2026-12-07 08:19:24", "IN", "FLEET-1"), aside])[1].work_day).toBeUndefined();
	});
});

describe("the day a punch is worked for", () => {
	const NIGHT = { start_time: "20:30:00", end_time: "8:30:00" };
	const DAY = { start_time: "8:30:00", end_time: "20:30:00" };

	it("a gate punch the morning after a night shift began belongs to that night", () => {
		expect(workDateOf({ time: "2026-08-04 08:31:00" }, () => NIGHT)).toBe("2026-08-03");
		expect(workDateOf(OUT("2026-08-04 08:31:00"), () => NIGHT)).toBe("2026-08-03");
	});

	it("an evening punch on a night shift is the night that begins then", () => {
		expect(workDateOf({ time: "2026-08-04 20:27:00" }, () => NIGHT)).toBe("2026-08-04");
	});

	it("a typed IN in the morning is an arrival and stays on its own day", () => {
		expect(workDateOf(IN("2026-08-04 07:55:00"), () => NIGHT)).toBe("2026-08-04");
	});

	it("a morning punch after a day shift, or with no shift known, stays on its own day", () => {
		expect(workDateOf({ time: "2026-08-04 08:31:00" }, () => DAY)).toBe("2026-08-04");
		expect(workDateOf({ time: "2026-08-04 08:31:00" }, () => null)).toBe("2026-08-04");
		expect(workDateOf({ time: "2026-08-04 08:31:00" })).toBe("2026-08-04");
	});

	it("the shift that decides is the one of the day before, not of the morning itself", () => {
		const shiftOn = (iso) => (iso === "2026-08-03" ? NIGHT : DAY);
		expect(workDateOf({ time: "2026-08-04 08:31:00" }, shiftOn)).toBe("2026-08-03");
		expect(workDateOf({ time: "2026-08-05 08:31:00" }, shiftOn)).toBe("2026-08-05");
	});

	it("the morning after the last day of a month is read into that month's last night", () => {
		expect(dayAfter("2026-08-31")).toBe("2026-09-01");
		expect(workDateOf({ time: "2026-09-01 08:31:00" }, () => NIGHT)).toBe("2026-08-31");
	});

	it("a day holding only a night's morning leaving is an out with its arrival missing", () => {
		expect(workDayPunches([{ time: "2026-08-04 08:31:00" }], "2026-08-03"))
			.toEqual({ inAt: "", outAt: "2026-08-04 08:31:00" });
		expect(workDayPunches([{ time: "2026-08-03 20:29:00" }, { time: "2026-08-04 08:31:00" }], "2026-08-03"))
			.toEqual({ inAt: "2026-08-03 20:29:00", outAt: "2026-08-04 08:31:00" });
	});

	it("a night worker at a gate with no direction is present every night, not half a day twice", () => {
		const gate = (t) => ({ log_type: "", time: t });
		const out = monthRoster({ ...base, window: NIGHT, punches: [
			gate("2026-08-03 20:29:00"), gate("2026-08-04 08:31:00"),
			gate("2026-08-04 20:31:00"), gate("2026-08-05 08:34:00"),
		] });
		expect(dayOn(out, "2026-08-03")).toMatchObject({ inAt: "2026-08-03 20:29:00", outAt: "2026-08-04 08:31:00", display: "full" });
		expect(dayOn(out, "2026-08-04")).toMatchObject({ inAt: "2026-08-04 20:31:00", outAt: "2026-08-05 08:34:00", display: "full" });
	});
});

describe("spanHours", () => {
	it("counts hours and minutes, not a clock time", () => {
		expect(spanHours("2026-08-03 08:22:00", "2026-08-03 17:25:00")).toBe("09:03");
	});

	it("says nothing when a punch is missing, rather than counting from zero", () => {
		expect(spanHours("", "2026-08-03 17:25:00")).toBe("");
		expect(spanHours("2026-08-03 08:22:00", "")).toBe("");
	});

	it("says nothing when the out is before the in", () => {
		/* A shift crossing midnight lands here, and a negative span drawn as
		   `-1:00` reads as a rule nobody wrote. Night shifts belong to the day
		   they started (CLAUDE.md §5) and this screen does not yet resolve them,
		   so it declines rather than guessing. */
		expect(spanHours("2026-08-03 22:00:00", "2026-08-03 06:00:00")).toBe("");
	});
});

describe("the month", () => {
	it("draws a row for every day, whether anything happened on it or not", () => {
		expect(monthRoster(base).rows).toHaveLength(31);
	});

	it("counts a day with both punches as a full day, with its hours", () => {
		const out = monthRoster({
			...base,
			punches: [IN("2026-08-03 08:22:00"), OUT("2026-08-03 17:25:00")],
		});
		const d = dayOn(out, "2026-08-03");
		expect(d.display).toBe("full");
		expect(d.hours).toBe("09:03");
		expect(out.counts.full).toBe(1);
	});

	it("draws a past day with only a punch-in as ½, while the rule still calls it absent", () => {
		/* A day counts as worked only with a punch in *and* out. HR, 17 November
		   2026: a past day with an arrival and no leaving is Absent, as on Factor
		   HR, which payroll follows — `status` still says so. HR, 9 December
		   2026: the register draws it ½ and counts it there. */
		const out = monthRoster({ ...base, punches: [IN("2026-08-03 08:22:00")] });
		expect(dayOn(out, "2026-08-03").status).toBe("absent");
		expect(dayOn(out, "2026-08-03").display).toBe("partial");
		expect(dayOn(out, "2026-08-03").hours).toBe("");
		expect(dayOn(out, "2026-08-03").inAt).toBe("2026-08-03 08:22:00");
	});

	it("counts today with only a punch-in as partial — they have not left yet", () => {
		const out = monthRoster({ ...base, today: "2026-08-03", punches: [IN("2026-08-03 08:22:00")] });
		expect(dayOn(out, "2026-08-03").display).toBe("partial");
	});

	it("separates a weekly off from a named holiday, which the rule does not", () => {
		/* Both are "nobody's absence" to `resolveDayStatus`, and the same answer
		   to that question. They are different colours on the key and different
		   things to a person reading a month. */
		const out = monthRoster({
			...base,
			holidays: [
				{ holiday_date: "2026-08-02", description: "Sunday", weekly_off: 1 },
				{ holiday_date: "2026-08-15", description: "Independence Day", weekly_off: 0 },
			],
		});
		expect(dayOn(out, "2026-08-02").display).toBe("weekoff");
		expect(dayOn(out, "2026-08-15").display).toBe("holiday");
		expect(dayOn(out, "2026-08-15").holiday).toBe("Independence Day");
	});

	it("reads a worked Sunday as OT, and still counts it as the week off it is", () => {
		/* HR, 8 December 2026: a word for everybody, not a rule. The day adds
		   no OT hours and stays the week off it has been since 26 November. */
		const out = monthRoster({
			...base,
			holidays: [{ holiday_date: "2026-08-02", description: "Sunday", weekly_off: 1 }],
			punches: [IN("2026-08-02 08:22:00"), OUT("2026-08-02 17:25:00"),
				IN("2026-08-03 08:22:00"), OUT("2026-08-03 17:25:00")],
		});
		const sun = dayOn(out, "2026-08-02");
		expect(sun.offWorked).toBe(true);
		expect(registerCode(sun)).toBe("OT");
		expect(stateOf(sun).label).toBe("Sunday OT");
		expect(sun.display).toBe("weekoff");
		expect(sun.otMin).toBe(0);
		expect(out.counts.full).toBe(1);
		expect(out.counts.offWorked).toBe(1);
		expect(registerCode(dayOn(out, "2026-08-03"))).toBe("P");
	});

	it("reads a worked Sunday as OT for somebody with no holiday list", () => {
		const out = monthRoster({ ...base, punches: [IN("2026-08-02 08:22:00"), OUT("2026-08-02 17:25:00")] });
		expect(registerCode(dayOn(out, "2026-08-02"))).toBe("OT");
	});

	it("does not call a Sunday with one punch, or nobody on it, OT", () => {
		const hol = [{ holiday_date: "2026-08-02", description: "Sunday", weekly_off: 1 },
			{ holiday_date: "2026-08-09", description: "Sunday", weekly_off: 1 }];
		const out = monthRoster({ ...base, holidays: hol, punches: [IN("2026-08-02 08:22:00")] });
		expect(dayOn(out, "2026-08-02").offWorked).toBe(false);
		expect(registerCode(dayOn(out, "2026-08-09"))).toBe("WO");
		expect(out.counts.offWorked).toBe(0);
	});

	it("lets a punch beat an approved leave record", () => {
		/* Somebody who cancelled their leave and came in must not be marked as on
		   leave because the request was never withdrawn. The rule's first clause,
		   seen through this screen. */
		const out = monthRoster({
			...base,
			punches: [IN("2026-08-10 08:00:00"), OUT("2026-08-10 17:00:00")],
			leave: [{ from_date: "2026-08-10", to_date: "2026-08-10", status: "Approved", leave_type: "Casual Leave" }],
		});
		expect(dayOn(out, "2026-08-10").display).toBe("full");
	});

	it("keeps a request nobody has decided out of the leave column", () => {
		const out = monthRoster({
			...base,
			leave: [{ from_date: "2026-08-11", to_date: "2026-08-11", status: "Open", leave_type: "Sick Leave" }],
		});
		expect(dayOn(out, "2026-08-11").display).toBe("unappr");
	});

	it("covers every day a leave spans, including one that began the month before", () => {
		/* The read asks for overlapping applications rather than contained ones,
		   and this is what that is for: a leave from 30 July to 3 August covers
		   three days of this month. */
		const out = monthRoster({
			...base,
			leave: [{ from_date: "2026-07-30", to_date: "2026-08-03", status: "Approved", leave_type: "Earned Leave" }],
		});
		expect(dayOn(out, "2026-08-01").display).toBe("leave");
		expect(dayOn(out, "2026-08-03").display).toBe("leave");
		expect(dayOn(out, "2026-08-04").display).not.toBe("leave");
	});

	it("does not call a day absent before it has happened", () => {
		/* Treating a missing record as an absence would mark the whole group
		   absent at nine in the morning. */
		const out = monthRoster({ ...base, today: "2026-08-10" });
		expect(dayOn(out, "2026-08-08").display).toBe("absent");
		// 9 Aug 2026 is a Sunday: the week off, never an absence (26 Nov 2026).
		expect(dayOn(out, "2026-08-09").display).toBe("weekoff");
		expect(dayOn(out, "2026-08-10").display).toBe("unmarked");
		expect(dayOn(out, "2026-08-20").display).toBe("unmarked");
	});

	it("hangs a correction on the day it is about", () => {
		const out = monthRoster({
			...base,
			corrections: [{
				name: "AR-1", attendance_date: "2026-08-19", status: "Pending Approval",
				requested_in: "2026-08-19 09:05:00", requested_out: "2026-08-19 18:10:00",
			}],
		});
		expect(dayOn(out, "2026-08-19").ar.name).toBe("AR-1");
		expect(dayOn(out, "2026-08-18").ar).toBeNull();
	});

	it("counts every day into exactly one state", () => {
		/* The strip along the top has to add up to the month, or it is a set of
		   numbers nobody can check. */
		const out = monthRoster({
			...base,
			today: "2026-09-01",
			punches: [IN("2026-08-03 08:00:00"), OUT("2026-08-03 17:00:00"), IN("2026-08-04 08:00:00")],
			holidays: [{ holiday_date: "2026-08-02", description: "Sunday", weekly_off: 1 }],
			leave: [{ from_date: "2026-08-05", to_date: "2026-08-05", status: "Approved" }],
		});
		const total = ROSTER_STATES.reduce((t, st) => t + (out.counts[st.key] || 0), 0);
		expect(total).toBe(31);
	});

	it("survives a month the site answered nothing for", () => {
		const out = monthRoster({ ...base, punches: null, leave: null, holidays: null, corrections: null });
		expect(out.rows).toHaveLength(31);
		// August 2026 has five Sundays, each the week off even with no list.
		expect(out.counts.absent).toBe(26);
		expect(out.rows.filter((r) => r.display === "weekoff")).toHaveLength(5);
	});

	it("shows a Sunday somebody worked as the week off, with their punches on it", () => {
		const out = monthRoster({ ...base, punches: [
			{ employee: "HR-EMP-1", time: "2026-08-16 09:00:00", log_type: "IN" },
			{ employee: "HR-EMP-1", time: "2026-08-16 17:00:00", log_type: "OUT" },
		] });
		const sun = dayOn(out, "2026-08-16");
		expect(sun.display).toBe("weekoff");
		expect([String(sun.inAt).slice(11, 16), String(sun.outAt).slice(11, 16)]).toEqual(["09:00", "17:00"]);
	});
});

describe("a day carrying more than one leave application", () => {
	it("takes the granted one, whatever order the site listed them in", () => {
		/* Somebody applies, is refused, applies again and is granted. The site
		   lists the older one first, and taking the first would read a granted
		   day as absent — on a screen somebody is paid from. */
		const out = monthRoster({
			...base,
			leave: [
				{ from_date: "2026-08-12", to_date: "2026-08-12", status: "Rejected", leave_type: "Casual Leave" },
				{ from_date: "2026-08-12", to_date: "2026-08-12", status: "Approved", leave_type: "Sick Leave" },
			],
		});
		const d = dayOn(out, "2026-08-12");
		expect(d.display).toBe("leave");
		expect(d.leave.leave_type).toBe("Sick Leave");
	});

	it("prefers one still waiting over one already refused", () => {
		const out = monthRoster({
			...base,
			leave: [
				{ from_date: "2026-08-12", to_date: "2026-08-12", status: "Rejected" },
				{ from_date: "2026-08-12", to_date: "2026-08-12", status: "Open" },
			],
		});
		expect(dayOn(out, "2026-08-12").display).toBe("unappr");
	});

	it("carries a refusal alongside the day rather than dropping it", () => {
		/* "Asked, was refused, did not come in" is exactly the context HR wants
		   when they open the day — so the row keeps the application even though
		   the status is absent. */
		const out = monthRoster({
			...base,
			leave: [{ from_date: "2026-08-13", to_date: "2026-08-13", status: "Rejected", leave_type: "Casual Leave" }],
		});
		const d = dayOn(out, "2026-08-13");
		expect(d.display).toBe("absent");
		expect(d.leave.status).toBe("Rejected");
	});
});
