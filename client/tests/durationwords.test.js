import { describe, expect, it } from "vitest";

import { DURATION_HEADS, durationWords, hm } from "@/lib/dailydetail";
import { DDA_COLS, DDA_MONTH_COLS } from "@/data/attendance";

/* 30 November 2026, asked for by HR: on Daily Detail, as on Regularization, a
   duration says hours and minutes in words. The export keeps Factor HR's H:MM. */

describe("Daily Detail durations on screen", () => {
	it("says 4h 30m, 18m and 2h where the row holds 4:30, 0:18 and 2:00", () => {
		expect(["4:30", "0:18", "2:00", "1:20 (3 days)", "—", "check"].map(durationWords))
			.toEqual(["4h 30m", "18m", "2h", "1h 20m (3 days)", "—", "check"]);
	});

	it("applies to the four duration columns and never to In or Out, which are times of day", () => {
		expect([...DURATION_HEADS].sort()).toEqual(["Early Going By", "Late Coming By", "Overtime", "Work Duration"]);
		for (const head of ["In", "Out", "Date", "Shift"]) expect(DURATION_HEADS.has(head), head).toBe(false);
		const heads = new Set([...DDA_COLS, ...DDA_MONTH_COLS].map((c) => c[0]));
		for (const head of DURATION_HEADS) expect(heads.has(head), head).toBe(true);
	});

	it("leaves the rows, which the Excel and PDF export read, in H:MM", () => {
		expect(hm(270)).toBe("4:30");
	});
});
