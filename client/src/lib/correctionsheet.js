import { SCHEMA } from "@/data/schema";
import { tidyDept } from "@/lib/format";
import { inDept } from "@/lib/oncename";

/* ---------------------------------------------------------------------------
   Attendance Regularization's filters and its Excel file (HR, 22 December
   2026): narrowed by date, company and employee, and downloaded as one
   workbook that reads three ways — every correction, a line per company, a
   line per employee.

   Pure: no React, no network. `byName` is the directory, for the Emp Code and
   for the company of an older correction whose own `company` is empty — the
   same fallback the site's permission rule makes.
   --------------------------------------------------------------------------- */

export const CORRECTION = "Employee Attendance Regularization";

/** Read beside the list's own columns, because the file carries them. */
export const CORRECTION_MORE = ["company", "requested_in", "requested_out", "reason", "decided_by", "decided_on", "decision_note"];

const STATUSES = SCHEMA[CORRECTION].fields.find((f) => f.name === "status").choices;

const day = (v) => String(v || "").slice(0, 10);

/** `2026-09-10` → `10-09-2026`, and blank for blank: a dash in a cell is a
    value somebody's filter has to learn to skip. */
const dmy = (v) => day(v).split("-").reverse().join("-");
const dmyTime = (v) => (v ? `${dmy(v)} ${String(v).slice(11, 16)}`.trim() : "");

export const companyOf = (r, byName) => r.company || byName?.[r.employee]?.company || "";

/** All, Pending and Completed over the list (HR, 31 December 2026). */
export const STATUS_TABS = [["", "All"], ["pending", "Pending"], ["completed", "Completed"]];

/* Completed is every correction somebody has decided, a rejected one too. The
   site's own `Completed` status is narrower — an approved day since rebuilt —
   and alone would leave Approved under neither. Anything not known to be
   decided is Pending, so that nothing waiting is out of sight. */
const DECIDED = ["Approved", "Rejected", "Completed"];
export const statusTab = (r) => (DECIDED.includes(r.status) ? "completed" : "pending");

/** The day corrected, latest first: an old list opened on its first page would
    show September and keep this week's on the last. */
export const newestFirst = (a, b) => day(b.attendance_date).localeCompare(day(a.attendance_date))
	|| b.name.localeCompare(a.name);

/** Whether one correction is inside the filters. An empty filter lets
    everything through; both dates are inclusive. */
export function inFilter(r, { from = "", to = "", company = "", dept = "", employee = "", status = "" }, byName) {
	const d = day(r.attendance_date);
	return (!status || statusTab(r) === status) && (!from || d >= from) && (!to || d <= to)
		&& (!company || companyOf(r, byName) === company)
		&& inDept(byName?.[r.employee], dept)
		&& (!employee || r.employee === employee);
}

const count = (rows) => [rows.length, ...STATUSES.map((st) => rows.filter((r) => r.status === st).length)];

function groups(rows, keyOf) {
	const m = new Map();
	for (const r of rows) {
		const k = keyOf(r);
		if (!m.has(k)) m.set(k, []);
		m.get(k).push(r);
	}
	return [...m.values()];
}

/** The workbook's sheets, for lib/export.js `sheetsXlsx`. */
export function correctionSheets(rows, filter, byName) {
	const code = (r) => byName?.[r.employee]?.employee_number || r.employee;
	const name = (r) => r.employee_name || byName?.[r.employee]?.employee_name || "";
	const co = (r) => companyOf(r, byName) || "(no company)";
	const sorted = [...rows].sort((a, b) => co(a).localeCompare(co(b))
		|| name(a).localeCompare(name(b)) || a.employee.localeCompare(b.employee)
		|| day(a.attendance_date).localeCompare(day(b.attendance_date)));

	const dates = filter.from || filter.to
		? [filter.from && `from ${dmy(filter.from)}`, filter.to && `to ${dmy(filter.to)}`].filter(Boolean).join(" ")
		: "all dates";
	const who = filter.employee && byName?.[filter.employee]?.employee_name;
	const sub = [filter.company || "All companies", filter.dept && tidyDept(filter.dept), who,
		filter.status && STATUS_TABS.find((t) => t[0] === filter.status)[1], dates].filter(Boolean).join(" · ");
	const sheet = (title, head, body) => ({ title, sub, head, rows: body, zebra: "FFF3F6FB" });

	const total = (blank) => (sorted.length ? [["Total", ...blank, ...count(sorted)]] : []);
	return [
		sheet("All Corrections",
			["Company", "Emp Code", "Name", "Date", "Punch In", "Punch Out", "Status", "Reason", "Decided By", "Decided On", "Note", "ID"],
			sorted.map((r) => [co(r), code(r), name(r), dmy(r.attendance_date), dmyTime(r.requested_in), dmyTime(r.requested_out),
				r.status || "", r.reason || "", r.decided_by || "", dmyTime(r.decided_on), r.decision_note || "", r.name])),
		sheet("Company Wise", ["Company", "Employees", "Corrections", ...STATUSES],
			groups(sorted, co).map((g) => [co(g[0]), new Set(g.map((r) => r.employee)).size, ...count(g)])
				.concat(total([new Set(sorted.map((r) => r.employee)).size]))),
		sheet("Employee Wise", ["Company", "Emp Code", "Name", "Corrections", ...STATUSES],
			groups(sorted, (r) => r.employee).map((g) => [co(g[0]), code(g[0]), name(g[0]), ...count(g)])
				.concat(total(["", ""]))),
	];
}

/** `attendance-regularization-2026-12-01-to-2026-12-22.xlsx`; today's date
    when no dates were picked. */
export const correctionFile = ({ from, to, status }, today) =>
	`attendance-regularization-${status ? `${status}-` : ""}${[from, to].filter(Boolean).join("-to-") || today}.xlsx`;
