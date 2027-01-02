import { describe, expect, it, vi } from "vitest";

/* The .xlsx a Factor HR style sheet becomes, read back the way Excel reads it. */
const saved = [];
vi.mock("../src/lib/csv.js", async (orig) => ({ ...(await orig()), save: (name, buf) => saved.push({ name, buf }) }));

import ExcelJS from "exceljs";
import { sheetsPdf, sheetsXlsx } from "../src/lib/export.js";
import { dailyDetailSheet as detailSheet, fhClock, inOutSheet, shiftReportSheet } from "../src/lib/fhreport.js";
import { lateEarlyDays, lateEarlyPeople } from "../src/lib/lateearly.js";
import { dailyRows } from "../src/lib/dailydetail.js";
import { monthlySummaryRows } from "../src/lib/monthlysummary.js";

/* Every shift in these ranges is over unless a case says otherwise. */
const dailyDetailSheet = (a) => detailSheet({ now: "2027-01-02 12:00", ...a });
/* The day rows, and the total under each person's. */
const daysOf = (sh) => sh.rows.filter((r) => !r.band);
const totalsOf = (sh) => sh.rows.filter((r) => r.band).map((r) => r.band[0][1]);

/* Two people over Saturday 5 to Monday 7 December 2026, as the site would hand
   them over: HPT-001 on a day shift, HPT-002 on nights. */
const DETAIL = () => dailyRows({
	people: [
		{ name: "E2", employee_number: "HPT-002", employee_name: "NIGHT WORKER", default_shift: "Night", company: "Hi-Tech Pretreads" },
		{ name: "E1", employee_number: "HPT-001", employee_name: "CHARLEYS JOSEPH", default_shift: "Day", company: "Hi-Tech Pretreads" },
	],
	from: "2026-12-05", to: "2026-12-07", today: "2026-12-08",
	windows: { Day: { start_time: "8:30:00", end_time: "16:30:00" }, Night: { start_time: "20:00:00", end_time: "8:00:00" } },
	attendance: [
		{ employee: "E1", attendance_date: "2026-12-05", docstatus: 1, status: "Present", shift: "Day",
			in_time: "2026-12-05 08:27:00", out_time: "2026-12-05 19:40:00", working_hours: 11.22 },
		{ employee: "E2", attendance_date: "2026-12-05", docstatus: 1, status: "Present", shift: "Night",
			in_time: "2026-12-05 20:05:00", out_time: "2026-12-06 08:02:00", working_hours: 11.95 },
	],
	punches: [
		{ employee: "E1", time: "2026-12-06 08:40:00", log_type: "IN" },
		{ employee: "E1", time: "2026-12-06 16:35:00", log_type: "OUT" },
	],
	overtime: [{ employee: "E1", ot_date: "2026-12-05", hours: 3, status: "Approved" }],
	leave: [], holidaysOf: () => [],
}).rows;

describe("a Factor HR style sheet in Excel", () => {
	it("is four bold lines, two empty rows, a bold centred heading at row 7 frozen under it, and no fills", async () => {
		const sh = shiftReportSheet({
			emps: [{ name: "E", employee_number: "HRI-053", employee_name: "SACHIN THITHIO", status: "Active",
				company: "Hi-Tech Rubber Industries", date_of_joining: "2024-03-01", default_shift: "Day" }],
			companies: [], holidays: {}, assignments: [], from: "2026-11-01", to: "2026-11-02", company: "Hi-Tech Pretreads",
		});
		await sheetsXlsx([sh], "t.xlsx");
		const wb = new ExcelJS.Workbook();
		await wb.xlsx.load(saved.at(-1).buf);
		const ws = wb.worksheets[0];

		expect([1, 2, 3, 4].map((r) => ws.getCell(r, 1).value)).toEqual([
			"HI-TECH PRETREADS", "Employee Shift Report ", "Employee Status: Active", "Date From: 01-Nov-2026 - Date Till: 02-Nov-2026"]);
		expect(ws.getCell(1, 1).font.bold).toBe(true);
		expect(ws.getCell(6, 1).value).toBeNull();
		expect(ws.getCell(7, 1).value).toBe("S/No");
		expect(ws.getCell(7, 1).font.bold).toBe(true);
		expect(ws.getCell(7, 1).alignment.horizontal).toBe("center");
		expect(ws.getCell(7, 14).numFmt).toBe("ddd dd-mmm-yy");
		expect(ws.views[0].ySplit).toBe(7);
		expect(ws.getCell(8, 2).value).toBe("HRI-053");
		expect(ws.getCell(8, 4).numFmt).toBe("dd-mmm-yyyy");
		/* Excel shows a date's UTC clock, so the file holds the day itself:
		   written in India, local midnight was the evening before. */
		expect(ws.getCell(7, 14).value.toISOString()).toBe("2026-11-01T00:00:00.000Z");
		expect(ws.getCell(8, 4).value.toISOString()).toBe("2024-03-01T00:00:00.000Z");
		expect(ws.getCell(8, 2).fill?.fgColor).toBeUndefined();
		expect(ws.getCell(8, 2).border?.left).toBeUndefined();
	});

	it("In / Out Activities: lines in column C, heading at row 6, a bordered row per punch, by person then time", async () => {
		const byName = { E1: { employee_number: "HRI-053", employee_name: "SACHIN THITHIO" }, E2: { employee_number: "HPT-001", employee_name: "CHARLEYS JOSEPH" } };
		const sh = inOutSheet({
			punches: [
				{ employee: "E1", time: "2026-11-03 18:02:21", log_type: "IN", device_id: "BIO-CGKK211162173" },
				{ employee: "E1", time: "2026-11-03 08:25:39", log_type: "IN", device_id: "BIO-CGKK211162173" },
				{ employee: "E2", time: "2026-11-03 08:29:29", log_type: "IN", device_id: "Keezhillam_NEW", latitude: 9.5, longitude: 76.5 },
			],
			byName, places: [], from: "2026-11-03", to: "2026-11-03", company: "Hi-Tech Pretreads",
		});
		expect(sh.rows.map((r) => [r[0], r[1], r[8]])).toEqual([[1, "HPT-001", ""], [2, "HRI-053", ""], [3, "HRI-053", "09:36:42"]]);

		await sheetsXlsx([sh], "io.xlsx");
		const wb = new ExcelJS.Workbook();
		await wb.xlsx.load(saved.at(-1).buf);
		const ws = wb.worksheets[0];
		expect(ws.getCell(1, 3).value).toBe("HI-TECH PRETREADS");
		expect(ws.getCell(1, 3).font.bold).toBe(true);
		expect(ws.getCell(2, 3).value).toBe("In / Out Activities Report");
		expect(ws.getCell(4, 3).value).toBe("Date From: 03-Nov-2026 - Date Till: 03-Nov-2026");
		expect(ws.getCell(6, 1).value).toBe("S#");
		expect(ws.getCell(6, 13).value).toBe("Location Link");
		expect(ws.views[0].ySplit).toBe(6);
		expect(ws.getCell(7, 7).numFmt).toBe("ddd dd-mmm-yy");
		expect(ws.getCell(7, 8).numFmt).toBe("hh:mm:ss AM/PM");
		/* The punch's own clock, not five and a half hours before it. */
		expect(ws.getCell(7, 8).value.toISOString()).toBe("2026-11-03T08:29:29.000Z");
		expect(ws.getCell(7, 1).border.left.style).toBe("thin");
		expect(ws.getCell(7, 13).value.text).toBe("View Map");
	});

	it("writes a time as Factor HR does, 08:28 AM and 08:40 PM", () => {
		expect(["08:28", "8:30:00", "2026-12-01 20:40:11", "00:05", "12:00", ""].map(fhClock))
			.toEqual(["08:28 AM", "08:30 AM", "08:40 PM", "12:05 AM", "12:00 PM", ""]);
	});

	it("reads the time of a phone punch, which the site stamps to the microsecond", () => {
		/* 36 days of 1–8 December 2026 came out with their hours and no Time
		   In or Out Time: every one a phone punch. */
		expect(["2026-12-01 09:15:23.482913", "2026-12-01T18:30:05.000001"].map(fhClock)).toEqual(["09:15 AM", "06:30 PM"]);
	});

	it("Daily Attendance Detail: the shift HR gave decides the night, not the punches (10 December 2026)", () => {
		const punches = [{ employee: "E1", time: "2026-12-01 20:21:00", device_id: "BIO-1" }, { employee: "E1", time: "2026-12-02 08:33:00", device_id: "BIO-1" }];
		const run = (shift) => dailyRows({
			people: [{ name: "E1", employee_number: "HRI-047", employee_name: "N", default_shift: shift, company: "C" }],
			from: "2026-12-01", to: "2026-12-02", today: "2026-12-08",
			windows: { DAY: { start_time: "8:30:00", end_time: "20:30:00" }, NIGHT: { start_time: "20:30:00", end_time: "8:30:00" } },
			attendance: [], punches, overtime: [], leave: [], holidaysOf: () => [],
		}).rows.map((d) => [d.inStamp.slice(11, 16), d.outStamp.slice(5, 16)]);
		/* On a night shift the morning is that night's leaving. */
		expect(run("NIGHT")[0]).toEqual(["20:21", "12-02 08:33"]);
		/* On a day shift nothing is guessed: two days, each with what it has. */
		expect(run("DAY")[0][1]).not.toBe("12-02 08:33");
	});

	it("Daily Attendance Detail: a past day with one punch has that punch and no duration", () => {
		const at = (date, status, i, o) => ({ emp: { name: "E1", employee_number: "HPT-001" }, date, status, in: i, out: o,
			inStamp: i ? `${date} ${i}:00` : "", outStamp: o ? `${date} ${o}:00` : "", ms: 0 });
		const rows = daysOf(dailyDetailSheet({ from: "2026-12-05", to: "2026-12-06", company: "C", rows: [
			at("2026-12-05", "Present", "08:44", ""), at("2026-12-06", "Weekly Off", "", "08:26")] }));
		expect(rows.map((r) => [r[6], r[7], r[8]])).toEqual([["08:44 AM", "", ""], ["", "08:26 AM", ""]]);
	});

	it("Daily Attendance Detail: one line a day in the columns HR asked for, a person's days together, by Emp Code", () => {
		const sh = dailyDetailSheet({ rows: DETAIL(), from: "2026-12-05", to: "2026-12-07", company: "Hi-Tech Pretreads" });
		expect(sh.head).toEqual(["Date", "Emp Code", "Name", "Shift", "Shift Begin Time", "Shift End Time", "Time In", "Time Out",
			"Total Duration", "Personal Break Duration", "Late Coming By", "Early Going By", "Over Time", "OT Pending", "Day Status", "Regularized"]);
		expect(sh.headTop).toBeUndefined();
		/* Nothing over a person's days; their total is the one line under them. */
		expect(sh.rows.map((r) => (r.band ? "total" : r[1]))).toEqual(
			["HPT-001", "HPT-001", "HPT-001", "total", "HPT-002", "HPT-002", "HPT-002", "total"]);
		/* A processed day: the site's times and hours, the shift's own window,
		   approved overtime, Factor HR's Full Day. */
		expect(sh.rows[0]).toEqual(["Sat 05-Dec-26", "HPT-001", "CHARLEYS JOSEPH", "Day", "08:30 AM", "04:30 PM",
			"08:27 AM", "07:40 PM", "11:13", "", "", "", "03:00", "", "Full Day", ""]);
	});

	it("Daily Attendance Detail: a night's leaving is the next morning's clock, a Sunday worked reads OT, an absence has no times", () => {
		const rows = daysOf(dailyDetailSheet({ rows: DETAIL(), from: "2026-12-05", to: "2026-12-07", company: "Hi-Tech Pretreads" }));
		expect(rows[3].slice(6, 8)).toEqual(["08:05 PM", "08:02 AM"]);
		expect([rows[1][0], rows[1][6], rows[1][7], rows[1][14]]).toEqual(["Sun 06-Dec-26", "08:40 AM", "04:35 PM", "OT"]);
		expect([rows[2][6], rows[2][7], rows[2][14]]).toEqual(["", "", "Absent"]);
	});

	it("Daily Attendance Detail: Total Duration is Time Out minus Time In as printed, seconds left out, over midnight too", () => {
		const day = (i, o, ms, more) => ({ emp: { name: "E1", employee_number: "HPT-001" }, date: "2026-12-02", status: "Present", inStamp: i, outStamp: o, ms, ...more });
		const spans = (rows) => daysOf(dailyDetailSheet({ from: "2026-12-02", to: "2026-12-02", company: "C", rows })).map((r) => r[8]);
		expect(spans([
			day("2026-12-02 07:58:02", "2026-12-02 17:01:55", 544 * 60000),
			day("2026-12-02 07:58:50", "2026-12-02 18:01:05.482913", 602 * 60000),
			day("2026-12-02 20:05:40", "2026-12-03 08:02:10", 716 * 60000),
			day("", "", 0, { in: "20:05", out: "08:02" }),
			day("2026-12-02 08:44:10", "", 0),
			day("2026-12-02 08:44:10", "2026-12-02 08:44:40", 0),
		])).toEqual(["09:03", "10:03", "11:57", "11:57", "", ""]);
	});

	it("Daily Attendance Detail: OT waiting for approval is in OT Pending and never in Over Time", () => {
		const at = (r) => [r[8], r[12], r[13]];
		const one = (overtime, otRead) => at(dailyDetailSheet({ from: "2026-12-01", to: "2026-12-01", company: "C", otRead, rows: dailyRows({
			people: [{ name: "E1", employee_number: "HPT-001", employee_name: "CHARLEYS JOSEPH", default_shift: "Day" }],
			from: "2026-12-01", to: "2026-12-01", today: "2026-12-08",
			windows: { Day: { start_time: "8:30:00", end_time: "17:00:00" } },
			attendance: [{ employee: "E1", attendance_date: "2026-12-01", docstatus: 1, status: "Present", shift: "Day",
				in_time: "2026-12-01 08:28:00", out_time: "2026-12-01 20:40:00", working_hours: 12.2 }],
			punches: [], leave: [], holidaysOf: () => [], overtime,
		}).rows }).rows[0]);
		const row = (status) => [{ employee: "E1", ot_date: "2026-12-01", hours: 3, status }];
		expect(one([])).toEqual(["12:12", "", "03:30"]);
		expect(one(row("Approved"))).toEqual(["12:12", "03:00", ""]);
		expect(one(row("Rejected"))).toEqual(["12:12", "", ""]);
		expect(one([], false)).toEqual(["12:12", "", ""]);
	});

	/* Late coming and early going (HR, 2 January 2027), 1 to 8 December 2026:
	   late, early, both, on time, a day of leave, a Sunday worked, an in with no
	   out, and today with the shift still on. */
	const gaps = () => {
		const on = (d, i, o, more) => ({ employee: "E1", attendance_date: `2026-12-0${d}`, docstatus: 1, status: "Present", shift: "Day",
			in_time: `2026-12-0${d} ${i}:00`, out_time: o ? `2026-12-0${d} ${o}:00` : null, ...more });
		return {
			people: [{ name: "E1", employee_number: "HPT-001", employee_name: "CHARLEYS JOSEPH", default_shift: "Day" }],
			from: "2026-12-01", to: "2026-12-08", today: "2026-12-08",
			windows: { Day: { start_time: "8:30:00", end_time: "17:00:00" } },
			attendance: [on(1, "08:50", "17:00"), on(2, "08:20", "15:45"), on(3, "09:30", "16:30"), on(4, "08:30", "17:10"),
				on(5, "10:00", "14:00", { status: "Half Day" }), on(6, "10:00", "14:00"), on(7, "08:31", ""), on(8, "08:35", "13:00")],
			punches: [], overtime: [], holidaysOf: () => [],
			leave: [{ employee: "E1", leave_type: "Casual Leave", status: "Approved", from_date: "2026-12-05", to_date: "2026-12-05", half_day: 1, half_day_date: "2026-12-05" }],
		};
	};
	const NOW = "2026-12-08 13:30";
	const gapCols = (a) => daysOf(dailyDetailSheet({ from: a.from, to: a.to, company: "C", leave: a.leave, now: NOW, rows: dailyRows(a).rows })).map((r) => r.slice(9, 12));

	it("Daily Attendance Detail: late coming and early going on the days somebody was, and Personal Break always empty", () => {
		expect(gapCols(gaps())).toEqual([
			["", "00:20", ""], ["", "", "01:15"], ["", "01:00", "00:30"], ["", "", ""],
			["", "", ""], ["", "", ""], ["", "00:01", ""], ["", "00:05", ""],
		]);
	});

	it("Daily Attendance Detail: a person's late and early days add up to the Late and Early report's, which the 5-tab Excel has", () => {
		const a = gaps();
		const mins = (t) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : 0);
		const sum = gapCols(a).reduce((n, r) => [n[0] + mins(r[1]), n[1] + mins(r[2])], [0, 0]);
		const [p] = lateEarlyPeople(lateEarlyDays({ ...a, assignments: [], now: NOW }).days);
		expect(sum).toEqual([p.lateBy, p.earlyBy]);
		expect(sum).toEqual([86, 105]);
	});

	it("Daily Attendance Detail: Regularized says which of the day's times a correction put there (HR, 2 January 2027)", () => {
		const on = (d, more) => ({ employee: "E1", attendance_date: `2026-12-0${d}`, docstatus: 1, status: "Present", shift: "Day",
			in_time: `2026-12-0${d} 08:30:00`, out_time: `2026-12-0${d} 17:00:00`, ...more });
		const reg = (t, more) => ({ employee: "E1", time: `2026-12-0${t}`, device_id: "REG-hr@example.invalid", ...more });
		const gate = (t) => ({ employee: "E1", time: `2026-12-0${t}`, device_id: "BIO-1" });
		const a = {
			people: [{ name: "E1", employee_number: "HPT-001", employee_name: "N", default_shift: "Day" }],
			from: "2026-12-01", to: "2026-12-09", today: "2026-12-20", windows: { Day: { start_time: "8:30:00", end_time: "17:00:00" }, Night: { start_time: "20:00:00", end_time: "8:00:00" } },
			attendance: [on(1), on(2), on(3), on(4), on(5), on(7), on(8, { shift: "Night", in_time: "2026-12-08 20:00:00", out_time: "2026-12-09 08:00:00" })],
			punches: [
				reg("1 08:30:00"), gate("1 17:00:00"),
				gate("2 08:30:00"), reg("2 17:00:00.000000", { log_type: "OUT" }),
				reg("3 08:30:00"), reg("3 17:00:00"),
				gate("4 08:30:00"), gate("4 17:00:00"),
				/* Replaced by a later correction, so it is not the time shown. */
				reg("5 08:30:00", { skip_auto_attendance: 1 }), gate("5 08:30:00"), gate("5 17:00:00"),
				gate("7 08:30:00"), gate("7 17:00:00"),
				gate("8 20:00:00"), reg("9 08:00:00", { log_type: "OUT" }),
			],
			leave: [], overtime: [], holidaysOf: () => [],
			/* The 7th was corrected and its day not made again yet. */
			corrections: [{ employee: "E1", attendance_date: "2026-12-03", status: "Completed" }, { employee: "E1", attendance_date: "2026-12-07", status: "Approved" },
				{ employee: "E2", attendance_date: "2026-12-04", status: "Approved" }],
		};
		const said = (x) => daysOf(dailyDetailSheet({ from: a.from, to: a.to, company: "C", rows: dailyRows(x).rows })).map((r) => r[15]);
		expect(said(a)).toEqual(["In", "Out", "In & Out", "", "", "", "Yes", "Out", ""]);
		/* A site that will not answer for the corrections still has their punches. */
		expect(said({ ...a, corrections: undefined })).toEqual(["In", "Out", "In & Out", "", "", "", "", "Out", ""]);
	});

	it("Daily Attendance Detail in PDF: a month is a line a day on one page, the longest shift name here and every column on it", async () => {
		const day = (d) => `2026-12-${String(d).padStart(2, "0")}`;
		const Shift = "Hi-Tech Rubber Industries-Production shift1";
		const { rows } = dailyRows({
			people: [{ name: "E1", employee_number: "HRI-003", employee_name: "SACHIN THITHIO", default_shift: Shift }],
			from: day(1), to: day(31), today: "2027-01-02", windows: { [Shift]: { start_time: "8:30:00", end_time: "17:00:00" } },
			attendance: Array.from({ length: 31 }, (_, i) => ({ employee: "E1", attendance_date: day(i + 1), docstatus: 1, status: "Present",
				shift: Shift, in_time: `${day(i + 1)} 08:50:00`, out_time: `${day(i + 1)} 16:40:00` })),
			punches: Array.from({ length: 31 }, (_, i) => ["08:50", "16:40"].map((t) => ({ employee: "E1", time: `${day(i + 1)} ${t}:00`, device_id: "REG-hr@x" }))).flat(), leave: [], overtime: [], holidaysOf: () => [],
		});
		await sheetsPdf([dailyDetailSheet({ rows, from: day(1), to: day(31), company: "C" })], "dd.pdf");
		const pages = new TextDecoder("latin1").decode(saved.at(-1).buf).match(/\/Type \/Page\b/g);
		expect(pages).toHaveLength(1);
	});

	/* One person, a day each of everything a day can be: 1–9 December 2026, read
	   on the 9th while they are still in. */
	const mixed = () => ({
		people: [{ name: "E1", employee_number: "HPT-001", employee_name: "CHARLEYS JOSEPH", default_shift: "Day" }],
		from: "2026-12-01", to: "2026-12-10", today: "2026-12-09",
		windows: { Day: { start_time: "8:30:00", end_time: "17:00:00" } },
		attendance: [
			{ employee: "E1", attendance_date: "2026-12-01", docstatus: 1, status: "Present", shift: "Day",
				in_time: "2026-12-01 08:28:47", out_time: "2026-12-01 20:40:21", working_hours: 12.2 },
			{ employee: "E1", attendance_date: "2026-12-02", docstatus: 1, status: "Half Day", shift: "Day",
				in_time: "2026-12-02 08:30:00", out_time: "2026-12-02 12:31:00", working_hours: 4.02 },
			{ employee: "E1", attendance_date: "2026-12-03", docstatus: 1, status: "Half Day", shift: "Day",
				in_time: "2026-12-03 08:30:00", out_time: "2026-12-03 12:30:00", working_hours: 4 },
			{ employee: "E1", attendance_date: "2026-12-04", docstatus: 1, status: "Absent" },
			{ employee: "E1", attendance_date: "2026-12-05", docstatus: 1, status: "On Leave" },
		],
		/* Monday the 7th came in and never punched out; the 9th is today. */
		punches: [{ employee: "E1", time: "2026-12-07 08:30:00" }, { employee: "E1", time: "2026-12-09 08:30:00" }],
		leave: [
			{ employee: "E1", leave_type: "Casual Leave", status: "Approved", from_date: "2026-12-03", to_date: "2026-12-03", half_day: 1, half_day_date: "2026-12-03" },
			{ employee: "E1", leave_type: "Casual Leave", status: "Approved", from_date: "2026-12-05", to_date: "2026-12-05" },
		],
		holidaysOf: () => [{ holiday_date: "2026-12-08", description: "Feast" }],
		overtime: [{ employee: "E1", ot_date: "2026-12-01", hours: 3, status: "Approved" }],
	});
	const totalOf = (a, more) => totalsOf(dailyDetailSheet({ from: a.from, to: a.to, company: "C", rows: dailyRows(a).rows, ...more }));
	const figure = (line, name) => Number(new RegExp(`${name.replace(/[()+]/g, "\\$&")} = ([\\d.]+)`).exec(line)[1]);

	it("Daily Attendance Detail: under each person is their total, in Factor HR's own words", () => {
		expect(totalOf(mixed())).toEqual(["Total Duration: 20:13 hours, (Calculated Days: 20 Hrs 13 Mins), PresentDays = 1.00, "
			+ "HalfDays = 1.00, Leaves = 1.50, Week Off = 1.0, Holiday = 1.0, Absent + MSP (Deductible) = 2.50, MSP = 1, "
			+ "Total OverTime Duration : 03:00 hours"]);
	});

	it("Daily Attendance Detail: every finished day is in the total once, and today's and tomorrow's in none of it", () => {
		const [line] = totalOf(mixed());
		const sum = ["PresentDays", "HalfDays", "Leaves", "Week Off", "Holiday", "Absent + MSP (Deductible)"]
			.reduce((n, k) => n + figure(line, k), 0);
		expect(sum).toBe(8);
	});

	it("Daily Attendance Detail: the total counts the days as Monthly Summary does", () => {
		const sunday = { employee: "E1", attendance_date: "2026-12-06", docstatus: 1, status: "Present", shift: "Day",
			in_time: "2026-12-06 08:30:00", out_time: "2026-12-06 17:00:00", working_hours: 8.5 };
		for (const a of [mixed(), { ...mixed(), attendance: mixed().attendance.concat([sunday]) }]) {
			const [line] = totalOf(a);
			const [m] = monthlySummaryRows(a);
			expect([figure(line, "PresentDays"), figure(line, "HalfDays") * 2, figure(line, "Week Off"), figure(line, "Holiday"), figure(line, "Leaves")])
				.toEqual([m.P, m.HD, m.WH, m.HO, m.CL]);
		}
	});

	it("Daily Attendance Detail: Calculated Days leaves out a nought and says 1 Min, and a person with no hours has none", () => {
		const day = (o, date = "2026-12-02") => ({ emp: { name: "E1", employee_number: "HPT-001" }, date: "2026-12-02", status: "Present",
			inStamp: "2026-12-02 00:00:00", outStamp: o && `${date} ${o}:00`, ms: 0 });
		const said = (...rows) => /^Total Duration: (.*?) hours, \(Calculated Days: (.*?)\)/.exec(
			totalsOf(dailyDetailSheet({ from: "2026-12-02", to: "2026-12-02", company: "C", rows }))[0]).slice(1);
		expect(said(day("00:34", "2026-12-05"))).toEqual(["72:34", "3 Days 34 Mins"]);
		expect(said(day("00:01", "2026-12-05"))).toEqual(["72:01", "3 Days 1 Min"]);
		expect(said(day("22:07"), day("00:00", "2026-12-03"))).toEqual(["46:07", "1 Days 22 Hrs 7 Mins"]);
		expect(said(day("02:31"))).toEqual(["02:31", "2 Hrs 31 Mins"]);
		expect(said(day("08:05", "2026-12-11"))).toEqual(["224:05", "9 Days 8 Hrs 5 Mins"]);
		expect(said(day(""))).toEqual(["00:00", ""]);
	});

	it("Daily Attendance Detail: overtime that could not be read is not a total of 00:00", () => {
		expect(totalOf(mixed(), { otRead: false })[0]).toMatch(/Total OverTime Duration : —$/);
	});

	it("Daily Attendance Detail in Excel: the total is one cell across the table, wrapped and tall enough to read", async () => {
		const sh = dailyDetailSheet({ rows: DETAIL(), from: "2026-12-05", to: "2026-12-07", company: "Hi-Tech Pretreads" });
		await sheetsXlsx([sh], "tot.xlsx");
		const wb = new ExcelJS.Workbook();
		await wb.xlsx.load(saved.at(-1).buf);
		const ws = wb.worksheets[0];
		const at = ws.views[0].ySplit + 4;
		const c = ws.getCell(at, 1);
		expect(c.value).toMatch(/^Total Duration: 19:08 hours/);
		expect(ws.getCell(at, 16).master.address).toBe(c.address);
		expect(c.alignment.wrapText).toBe(true);
		expect(ws.getRow(at).height).toBeGreaterThanOrEqual(30);
		expect(ws.getCell(at + 1, 2).value).toBe("HPT-002");
	});

	it("Daily Attendance Detail in Excel: one heading row frozen over bordered rows, sixteen columns", async () => {
		const sh = dailyDetailSheet({ rows: DETAIL(), from: "2026-12-05", to: "2026-12-07", company: "Hi-Tech Pretreads" });
		await sheetsXlsx([sh], "dd.xlsx");
		const wb = new ExcelJS.Workbook();
		await wb.xlsx.load(saved.at(-1).buf);
		const ws = wb.worksheets[0];
		expect(ws.getCell(1, 1).value).toBe("HI-TECH PRETREADS");
		const top = ws.views[0].ySplit;
		expect([1, 2, 3, 8, 14, 15, 16, 17].map((c) => ws.getCell(top, c).value)).toEqual(["Date", "Emp Code", "Name", "Time Out", "OT Pending", "Day Status", "Regularized", null]);
		expect(ws.getCell(top, 1).isMerged).toBe(false);
		expect([1, 2, 3, 15].map((c) => ws.getCell(top + 1, c).value)).toEqual(["Sat 05-Dec-26", "HPT-001", "CHARLEYS JOSEPH", "Full Day"]);
		expect(ws.getCell(top + 1, 16).border.left.style).toBe("thin");
	});
});
