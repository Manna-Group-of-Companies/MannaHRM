import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as client from "@/api/client";
import * as exporter from "@/lib/export";
import { DDA_COLS } from "@/data/attendance";
import { runReport } from "@/features/attendance/reportrun";
import { set } from "@/store";
import { loadedState } from "./fixture";

/* Daily Detail says which days were regularized (HR, 2 January 2027). Here: what
   it asks the site for, and that the answer reaches the file. */

const DT = "Employee Attendance Regularization";
const [FROM, TO] = ["2026-09-01", "2026-09-03"];
const WHO = "HR-EMP-00001";
const at = (d, t) => `2026-09-0${d} ${t}:00`;

/** A small site: three days at the gate, the 1st's leaving put there by a correction. */
const answer = (corrections) => vi.spyOn(client, "listAll").mockImplementation(async (dt, fields, filters) => {
	if (dt === "Shift Type") return [{ name: "General", start_time: "8:30:00", end_time: "17:00:00" }];
	if (dt === "Attendance") {
		return [1, 2, 3].map((d) => ({ employee: WHO, attendance_date: `2026-09-0${d}`, docstatus: 1, status: "Present", shift: "General", in_time: at(d, "08:50"), out_time: at(d, "17:00") }));
	}
	if (dt === "Employee Checkin") {
		return [1, 2, 3].flatMap((d) => [{ employee: WHO, time: at(d, "08:50"), device_id: "BIO-1" }, { employee: WHO, time: at(d, "17:00"), device_id: d === 1 ? "REG-hr@example.invalid" : "BIO-1" }]);
	}
	if (dt !== DT) return [];
	const [, , states] = filters.find((f) => f[0] === "status");
	return (await corrections()).filter((r) => states.includes(r.status));
});
const daily = async () => {
	const file = vi.spyOn(exporter, "sheetsXlsx").mockResolvedValue();
	await runReport("daily", "Excel", { from: FROM, to: TO });
	const [[sh]] = file.mock.calls.at(-1);
	const col = sh.head.indexOf("Regularized");
	return sh.rows.filter((r) => !r.band && r[1] === "MR001").map((r) => r[col]);
};

describe("Regularized on Daily Detail", () => {
	beforeEach(() => set({ ...loadedState(), company: "", shiftWindows: {}, shiftWindowState: "",
		ddaData: { key: "", state: "", err: "", attendance: [], punches: [], leave: [], overtime: [], corrections: [] } }));
	afterEach(() => vi.restoreAllMocks());

	it("marks the days with an approved correction, and not one still waiting or refused", async () => {
		const on = (d, status) => ({ name: `R${d}`, employee: WHO, attendance_date: `2026-09-0${d}`, status });
		answer(async () => [on(1, "Completed"), on(2, "Pending Approval"), on(3, "Rejected")]);
		expect(await daily()).toEqual(["Out", "", ""]);
		answer(async () => [on(1, "Completed"), on(2, "Approved"), on(3, "Draft")]);
		set({ ddaData: { key: "", state: "", err: "", attendance: [], punches: [], leave: [], overtime: [], corrections: [] } });
		expect(await daily()).toEqual(["Out", "Yes", ""]);
	});

	it("still makes the report, off the corrections' own punches, when the site will not answer for them", async () => {
		answer(() => Promise.reject(new Error("403")));
		expect(await daily()).toEqual(["Out", "", ""]);
		expect(await runReport("late", "Excel", { from: FROM, to: TO })).toContain("row");
	});

	it("is on the screen's own table too", () => {
		const col = DDA_COLS.find((c) => c[0] === "Regularized");
		expect([{ regularized: "In & Out" }, { regularized: "" }].map(col[1])).toEqual(["In & Out", "—"]);
	});
});
