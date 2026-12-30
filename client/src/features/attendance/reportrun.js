/* ---------------------------------------------------------------------------
   The eleven attendance reports, as downloads (21 October 2026).

   Asked for: the HRDashboard reference has no report pages under Attendance,
   so ours become files — Excel or PDF — from one Download report dialog. Each
   is built exactly as its own page built it: the same read, the same rows, the
   same columns and fills. The pages are still there at their addresses; they
   are off the menu.

   The muster (Monthly Basic) and App Punches stay pages: the first is a grid
   somebody reads across, the second a map and photographs.

   Every one of them reads the dates it is asked about (23 December 2026).
   Employee Shift Report reads nobody's punches.
   --------------------------------------------------------------------------- */

import { getState } from "@/store";
import { listAll } from "@/api/client";
import { loadHolidayDates } from "@/api/load";
import { shiftReportSheet } from "@/lib/fhreport";
import { loadDatedShifts, loadDda, loadShiftWindows } from "@/api/attendance";
import { sheetsPdf, sheetsXlsx } from "@/lib/export";
import { askText, reportFor, reportInput, specSheet } from "@/data/reports";
import { dmy, fmt, monthStart, todayIso } from "@/lib/format";
import { lateRowsFrom, lateSheets } from "@/features/attendance/LateEarly";
import { absentRowsFrom, absentSheet, mspSheet, otSheet, presentRowsFrom, presentSheet, rangeRowsFrom, weekDays, weeklySheet } from "@/features/attendance/RangeReports";
import { readDayInput } from "@/features/attendance/dayinput";
import { ddaDownload } from "@/features/attendance/DailyDetail";
import { ioDownloadFor } from "@/features/attendance/InOut";
import { msDownload } from "@/features/attendance/MonthlySummary";

/** `[key, title, what it asks for]`. `day` is one day, `none`
    asks nothing, `week` is any day in the week wanted. */
export const ATT_REPORTS = [
	["inout", "In Out Activities Report", "range"],
	["daily", "Daily Detail Attendance Report", "range"],
	["summary", "Monthly Summary Attendance", "range"],
	["present", "Present Report", "range"],
	["absent", "Absent Report", "range"],
	["late", "Late Coming and Early Going Report", "range"],
	["msp", "MSP Report", "range"],
	["iocount", "In / Out Count Report", "day"],
	/* A range since 17 November 2026: Factor HR's has a column per day. */
	["shiftrep", "Employee Shift Report", "range"],
	["headcount", "Head Count And Attendance", "day"],
	["ot", "OT Report", "range"],
	["weekly", "Weekly Report", "week"],
];

/** The dates a report starts on when the dialog opens it. */
export const askFor = () => ({ day: todayIso(), from: monthStart(), to: todayIso() });

const file = (title, kind) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${todayIso()}.${kind === "PDF" ? "pdf" : "xlsx"}`;
const write = (sheets, name, kind) => (kind === "PDF" ? sheetsPdf : sheetsXlsx)(sheets, name);

/** Read what the range needs, then build the rows the range reports draw. */
async function rangeRows(from, to) {
	void loadShiftWindows();
	await loadDda(from, to, "");
	const r = rangeRowsFrom(getState(), from, to);
	if (r.err) throw new Error(r.err);
	return r;
}

/** Employee Shift Report in Factor HR's layout (lib/fhreport.js): everybody in
    scope, and the dated shifts and holiday calendars the range needs. */
async function shiftSheet(s, from, to) {
	if (s.holidayLists.some((h) => !s.holidays[h.name])) await loadHolidayDates();
	const asg = await listAll("Shift Assignment", ["employee", "shift_type", "start_date", "end_date"],
		[["docstatus", "=", 1], ["status", "=", "Active"], ["start_date", "<=", to]]);
	const st = getState();
	return shiftReportSheet({
		emps: reportInput(st, "attendance").rows,
		companies: st.companies,
		holidays: st.holidays,
		assignments: asg.filter((a) => !a.end_date || String(a.end_date) >= from),
		from, to,
		company: st.company,
	});
}

/**
 * Build one report and hand it to the browser.
 *
 * @param {string} key   one of ATT_REPORTS
 * @param {"Excel"|"PDF"} kind
 * @param {{day: string, from: string, to: string}} ask
 * @returns {Promise<string>} what to tell the person
 */
export async function runReport(key, kind, ask) {
	const s = getState();
	const row = ATT_REPORTS.find((r) => r[0] === key);
	if (!row) throw new Error("No such report.");
	const [, title, asks] = row;
	if (asks === "range" && (!ask.from || !ask.to || ask.to < ask.from)) throw new Error("Pick a From date on or before the To date.");

	if (key === "daily") return ddaDownload(ask.from, ask.to, kind);
	if (key === "inout") return ioDownloadFor(ask.from, ask.to, kind);
	if (key === "summary") return msDownload(ask.from, ask.to, kind);

	let sheet;
	/* The report's other tabs, where it has more than one. */
	let more = [];
	if (key === "shiftrep") {
		sheet = await shiftSheet(s, ask.from, ask.to);
	} else if (key === "present" || key === "absent") {
		const [rowsFrom, sheetFor] = key === "present" ? [presentRowsFrom, presentSheet] : [absentRowsFrom, absentSheet];
		await Promise.all([loadShiftWindows(), loadDda(ask.from, ask.to, "")]);
		const r = rowsFrom(getState(), ask.from, ask.to);
		if (r.err) throw new Error(r.err);
		if (!r.ready) throw new Error("These dates are still being read. Try again.");
		sheet = sheetFor(r.rows, ask.from, ask.to);
	} else if (key === "late") {
		await Promise.all([loadShiftWindows(), loadDda(ask.from, ask.to, ""), loadDatedShifts(ask.from, ask.to)]);
		const r = lateRowsFrom(getState(), ask.from, ask.to);
		if (r.err) throw new Error(r.err);
		if (!r.ready) throw new Error("These dates are still being read. Try again.");
		[sheet, ...more] = lateSheets(r, ask.from, ask.to);
	} else if (key === "msp") {
		const { rows } = await rangeRows(ask.from, ask.to);
		sheet = mspSheet(rows, ask.from, ask.to);
	} else if (key === "ot") {
		const { rows } = await rangeRows(ask.from, ask.to);
		sheet = otSheet(rows, ask.from, ask.to);
	} else if (key === "weekly") {
		const days = weekDays(ask.day);
		const { rows, people } = await rangeRows(days[0], days[6]);
		sheet = weeklySheet(rows, people, days);
	} else {
		const spec = reportFor("attendance", key);
		sheet = specSheet(spec, spec.build(await readDayInput(ask.day), ask), askText(spec, ask, s.company));
	}
	if (!sheet.rows.length) return `Nothing to put in the ${title} for ${asks === "range" ? `${dmy(ask.from)} to ${dmy(ask.to)}` : dmy(ask.day)}.`;
	const name = file(title, kind);
	await write([sheet, ...more], name, kind);
	return `Downloaded ${name} · ${fmt(sheet.rows.length)} row${sheet.rows.length === 1 ? "" : "s"}.`;
}
