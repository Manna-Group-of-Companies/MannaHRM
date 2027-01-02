/* ---------------------------------------------------------------------------
   Attendance reports laid out as Factor HR lays its Excel files out
   (asked for 17 November 2026: "all attendance reports should be similar to
   the Factor HR attendance report in Excel sheets").

   Read off Factor HR's own Employee Shift Report, downloaded the same day:
   four bold lines — the company, the report's title, its filter, and
   "Date From: 01-Nov-2026 - Date Till: 30-Nov-2026" — two empty rows, then
   one bold, centred heading row starting with S/No, frozen under it. Calibri
   11, no fills and no borders; a column per day headed by the date itself,
   shown as `ddd dd-mmm-yy`.

   A sheet built here carries `factohr: true`, and lib/export.js writes it in
   that shape instead of its own. Pure: no store, no site.
   --------------------------------------------------------------------------- */

import { dayTotals } from "./dailydetail.js";
import { lateEarlyOn } from "./lateearly.js";
import { assignmentOn } from "./roster.js";
import { coordOf, coordText, mapLink, placeText } from "./punchplace.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** `2026-11-01` → `01-Nov-2026`, as Factor HR writes a date in its headings. */
export const fhDate = (iso) => {
	const [y, m, d] = String(iso || "").slice(0, 10).split("-");
	return y && m && d ? `${d}-${MON[Number(m) - 1]}-${y}` : "";
};

/** Every `YYYY-MM-DD` from `from` to `to`, both included. */
export function daysBetween(from, to) {
	const out = [];
	const d = new Date(from + "T00:00:00");
	const end = new Date(to + "T00:00:00");
	while (d <= end && out.length < 400) {
		out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
		d.setDate(d.getDate() + 1);
	}
	return out;
}

/** A day as the Date Excel shows under `ddd dd-mmm-yy` — local midnight, so
    no time zone moves it to the day before. */
export const dayDate = (iso) => new Date(iso + "T00:00:00");

/** The four lines over every Factor HR report. Their second line ends with a
    space; kept, so a sheet compared cell for cell does not differ by it. */
export function fhLines({ company, title, filters = [], from, to }) {
	return [
		String(company || "Manna Group").toUpperCase(),
		`${title} `,
		...filters,
		...(from && to ? [`Date From: ${fhDate(from)} - Date Till: ${fhDate(to)}`] : []),
	];
}

/** The holiday list a person is measured against: their own, else their company's. */
const listOf = (e, companies) => {
	const co = (companies || []).find((c) => c.name === e.company);
	return e.holiday_list || (co && co.default_holiday_list) || "";
};

/**
 * Employee Shift Report, as Factor HR's: a row per person, their shift, and a
 * column per day saying which shift they are rostered on — a dated Shift
 * Assignment where one covers the day, else their working time — or `W/Off`.
 *
 * Gratuity Applicable, LWF Applicable, Effective Date and Attendance Policy
 * Name are Factor HR's own fields with nothing behind them here, so they are
 * drawn empty rather than guessed.
 *
 * @param {{emps: object[], companies: object[], holidays: Object<string, object[]>,
 *          assignments: object[], from: string, to: string, company: string}} a
 */
export function shiftReportSheet({ emps, companies, holidays, assignments, from, to, company }) {
	const days = daysBetween(from, to);
	const byEmp = new Map();
	for (const x of assignments || []) {
		if (!byEmp.has(x.employee)) byEmp.set(x.employee, []);
		byEmp.get(x.employee).push(x);
	}
	const people = (emps || []).filter((e) => e.status === "Active")
		.slice().sort((a, b) => String(a.employee_number || a.name).localeCompare(String(b.employee_number || b.name)));
	const rows = people.map((e, i) => {
		const hol = new Map((holidays[listOf(e, companies)] || []).map((h) => [String(h.holiday_date).slice(0, 10), h]));
		const offDays = new Set();
		const cells = days.map((iso) => {
			const h = hol.get(iso);
			if (h && Number(h.weekly_off)) {
				offDays.add(WEEKDAY[dayDate(iso).getDay()]);
				return "W/Off";
			}
			if (h) return "Holiday";
			const a = assignmentOn(iso, byEmp.get(e.name));
			return (a && a.shift_type) || e.default_shift || "";
		});
		return [
			i + 1,
			e.employee_number || e.name,
			e.employee_name || "",
			e.date_of_joining ? dayDate(String(e.date_of_joining).slice(0, 10)) : "",
			[...offDays].join(", "),
			String(e.company || "").toUpperCase(),
			"", "",
			e.default_shift || "",
			"",
			e.default_shift || "",
			"", "",
			...cells,
		];
	});
	const lines = fhLines({ company, title: "Employee Shift Report", filters: ["Employee Status: Active"], from, to });
	return {
		factohr: true,
		title: "Employee Shift Report",
		lines,
		/* The PDF has a title and one line under it. */
		sub: lines.slice(2).join(" · "),
		head: ["S/No", "Employee Code", "Employee Name", "Date Of Joining", "WeekOff", "Company Name",
			"Gratuity Applicable", "LWF Applicable", "Shift Pattern", "Effective Date", "Work Schedule Name",
			"Attendance Policy Name", "Remarks", ...days.map(dayDate)],
		rows,
		/* Factor HR's own formats: the joining date, and the day headings. */
		formats: { 3: "dd-mmm-yyyy" },
		headFormat: "ddd dd-mmm-yy",
	};
}

/* A stamp as a local Date, so Excel shows it without moving it a time zone. */
const stampDate = (t) => {
	const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(t || ""));
	return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : "";
};
const hms = (sec) => [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60].map((n) => String(n).padStart(2, "0")).join(":");

/**
 * In / Out Activities Report, as Factor HR's (their file of 17 November 2026):
 * the company in bold, the title, an empty row, the date range, then the
 * heading at row 6 and one bordered row per punch — by person, then time.
 *
 * Selfie Image is drawn empty: Factor HR puts the phone's photo there, and
 * this sheet carries text only. Generation Time / Upload Time is when the
 * punch reached the site, where the read carried it.
 *
 * @param {{punches: object[], byName: Object<string, object>, places: object[],
 *          from: string, to: string, company: string}} a
 */
export function inOutSheet({ punches, byName, places, from, to, company }) {
	const who = (r) => byName[r.employee] || {};
	const list = (punches || []).slice().sort((a, b) =>
		String(who(a).employee_number || a.employee).localeCompare(String(who(b).employee_number || b.employee))
		|| String(a.time).localeCompare(String(b.time)));
	const rows = list.map((r, i) => {
		const e = who(r);
		const prev = list[i - 1];
		const sameDay = prev && prev.employee === r.employee && String(prev.time).slice(0, 10) === String(r.time).slice(0, 10);
		const gap = sameDay ? Math.round((stampDate(r.time) - stampDate(prev.time)) / 1000) : 0;
		const c = coordOf(r);
		return [
			i + 1,
			e.employee_number || r.employee,
			e.employee_name || r.employee_name || "",
			r.device_id || "",
			placeText(r, places) || coordText(r),
			r.creation ? stampDate(r.creation) : "",
			stampDate(r.time),
			stampDate(r.time),
			gap > 0 ? hms(gap) : "",
			"",
			r.log_type || "",
			c ? `Lat: ${c.lat}\nLong: ${c.lng}` : "",
			c ? { text: "View Map", hyperlink: mapLink(c.lat, c.lng) } : "",
		];
	});
	const lines = [
		{ text: String(company || "Manna Group").toUpperCase(), bold: true },
		{ text: "In / Out Activities Report" },
		{ text: "" },
		{ text: `Date From: ${fhDate(from)} - Date Till: ${fhDate(to)}` },
	];
	return {
		factohr: true,
		title: "In Out Activities Report",
		lines,
		lineCol: 3,
		gap: 1,
		borders: true,
		sub: lines[3].text,
		head: ["S#", "Emp Code", "Emp Name", "Terminal", "Location", "Generation Time / Upload Time", "Punch Date",
			"Punch Time", "Duration From Previous Punch", "Selfie Image", "Remarks", "Punch Info", "Location Link"],
		rows,
		formats: { 5: "dd-mm-yyyy hh:mm:ss", 6: "ddd dd-mmm-yy", 7: "hh:mm:ss AM/PM" },
	};
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const two = (n) => String(n).padStart(2, "0");

/** `2026-12-01` → `01-Dec-26`, and with its weekday `Tue 01-Dec-26`. Text, not
    an Excel date, so the day cannot be moved by the time zone of whoever
    writes or opens the file. */
const shortDate = (iso) => {
	const [y, m, d] = String(iso || "").slice(0, 10).split("-");
	return y && m && d ? `${d}-${MON[Number(m) - 1]}-${y.slice(2)}` : "";
};
const weekDate = (iso) => (shortDate(iso) ? `${WD[dayDate(String(iso).slice(0, 10)).getDay()]} ${shortDate(iso)}` : "");

/** `08:28`, `8:30:00` or a whole stamp → `08:28 AM`, as Factor HR writes a time. */
export const fhClock = (t) => {
	/* The first clock in the text, not one that ends it: a phone punch is
	   stamped by the site to the microsecond, `08:28:11.482913`, and read
	   from the end it had no time at all — the day kept its hours and lost
	   its Time In and Out Time. */
	const m = /(?:^|[ T])(\d{1,2}):(\d{2})/.exec(String(t || "").trim());
	if (!m) return "";
	const h = Number(m[1]);
	return `${two(h % 12 || 12)}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
};

/** Minutes → `12:12`, or "" for none. */
const fhSpan = (mins) => (mins > 0 ? `${two(Math.floor(mins / 60))}:${two(Math.round(mins % 60))}` : "");

/** Minutes between the two clocks as the sheet prints them (HR, 31 December
    2026). The site's own hours count the seconds, which the sheet does not
    show, so 07:58 to 05:01 read 09:04. The dates in the stamps carry a night
    over midnight; two bare clocks wrap round it. The day's hours as they are
    where either clock is missing. */
const clockMinutes = (r) => {
	const at = (stamp, clock) => {
		const t = String(stamp || clock || "").trim();
		const m = /(?:^|[ T])(\d{1,2}):(\d{2})/.exec(t);
		if (!m) return null;
		const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
		return { day: d ? Date.UTC(d[1], d[2] - 1, d[3]) / 60000 : null, min: Number(m[1]) * 60 + Number(m[2]) };
	};
	const a = at(r.inStamp, r.in);
	const b = at(r.outStamp, r.out);
	if (!a || !b) return Math.round((r.ms || 0) / 60000);
	return a.day != null && b.day != null ? b.day + b.min - a.day - a.min : (b.min - a.min + 1440) % 1440;
};

/* Factor HR's word for a day worked in full. Every other status keeps the
   word the screen prints, a Sunday worked reading OT among them. */
const FH_STATUS = { Present: "Full Day", "Work From Home": "Full Day" };

/** Minutes as Factor HR's Calculated Days: `9 Days 8 Hrs 5 Mins`, a day being
    24 hours. A part that is nought is left out, and only the minute has a
    singular, as in their file. */
const calculatedDays = (mins) => [[Math.floor(mins / 1440), "Days"], [Math.floor((mins % 1440) / 60), "Hrs"],
	[mins % 60, mins % 60 === 1 ? "Min" : "Mins"]].filter(([n]) => n).map((p) => p.join(" ")).join(" ");

/** The line under one person's days, in Factor HR's own words and order (asked
    for 2 January 2027, off their own report). Total Duration and OverTime
    are the sums of the two columns over it. */
function totalsLine(rows, otRead) {
	const mins = rows.reduce((n, r) => n + Math.max(0, clockMinutes(r)), 0);
	const t = dayTotals(rows);
	return [
		`Total Duration: ${fhSpan(mins) || "00:00"} hours`,
		`(Calculated Days: ${calculatedDays(mins)})`,
		`PresentDays = ${t.present.toFixed(2)}`,
		`HalfDays = ${t.half.toFixed(2)}`,
		`Leaves = ${t.leave.toFixed(2)}`,
		`Week Off = ${t.off.toFixed(1)}`,
		`Holiday = ${t.holiday.toFixed(1)}`,
		`Absent + MSP (Deductible) = ${t.absent.toFixed(2)}`,
		`MSP = ${t.msp}`,
		`Total OverTime Duration : ${otRead ? `${fhSpan(t.otMin) || "00:00"} hours` : "—"}`,
	].join(", ");
}

/**
 * Daily Attendance Detail Report: one line a day, a person's days together,
 * in the columns HR asked for on 8 December 2026 — Date, Emp Code, Name,
 * Shift, Shift Begin Time, Shift End Time, Time In, Time Out, Total Duration,
 * Over Time, Day Status. (That morning it was Factor HR's own layout: a
 * two-row heading, a line of their own over each person, an Out Date and
 * Remarks. HR had those taken out.)
 *
 * **Personal Break Duration, Late Coming By and Early Going By** went that same
 * day and came back on 2 January 2027, with the 5-tab Excel's. Late and early
 * are judged as they are there and on the Late Coming and Early Going Report
 * (`lateEarlyOn`), so a person's days here add up to their month there: a Sunday
 * worked or a day of approved leave has neither, where the screen's own table
 * still measures it against the shift. Personal Break is always empty —
 * nothing here records a break.
 *
 * **Regularized** is last (HR, 2 January 2027): In, Out or In & Out, for the
 * times on the row a correction put there; empty on a day nobody corrected.
 *
 * `rows` are lib/dailydetail.js `dailyRows`, so every figure is the screen's:
 * the site's Attendance where it wrote the day, the punches where it did not,
 * approved overtime only; Total Duration alone is Time Out minus Time In to
 * the minute (`clockMinutes`). OT Pending is a column of its own (asked
 * for 31 December 2026: a 12-hour day read as no OT at all): time past the shift
 * nobody has decided yet, never in Over Time, which is what is paid. `otRead`
 * false leaves it empty — with the decisions unread, approved days would all
 * look pending.
 * A night's Time Out is the next morning's clock, and
 * with no Out Date the sheet does not say so.
 *
 * Under each person's days is their total (`totalsLine`), where Factor HR has
 * it. The line over them stays out: the name is on every row.
 *
 * @param {{rows: object[], from: string, to: string, company: string, punchType?: string, otRead?: boolean,
 *          leave?: object[], now: string}} a  `leave` and `now` as `lateEarlyOn` takes them
 */
export function dailyDetailSheet({ rows, from, to, company, punchType, otRead = true, leave = [], now }) {
	const measure = lateEarlyOn({ leave, now });
	const code = (r) => String(r.emp.employee_number || r.emp.name || "");
	/* By the record too, so two people on one code are two blocks and two totals. */
	const list = (rows || []).slice().sort((a, b) => code(a).localeCompare(code(b))
		|| String(a.emp.name || "").localeCompare(String(b.emp.name || "")) || String(a.date).localeCompare(String(b.date)));
	const dayRow = (r) => {
		const [begin, end] = String(r.shiftWindow || "").split("-");
		const status = r.statusText || r.status || "";
		const gap = measure(r) || {};
		return [
			weekDate(r.date),
			code(r),
			r.emp.employee_name || "",
			r.shift || "",
			fhClock(begin),
			fhClock(end),
			fhClock(r.inStamp || r.in),
			fhClock(r.outStamp || r.out),
			fhSpan(clockMinutes(r)),
			"",
			fhSpan(gap.lateBy),
			fhSpan(gap.earlyBy),
			fhSpan(r.otMin),
			otRead ? fhSpan(r.otPendingMin) : "",
			status === "—" ? "" : FH_STATUS[status] || status,
			r.regularized || "",
		];
	};
	const out = [];
	for (let i = 0; i < list.length;) {
		let end = i;
		while (end < list.length && list[end].emp.name === list[i].emp.name) end++;
		const theirs = list.slice(i, end);
		out.push(...theirs.map(dayRow), { band: [[1, totalsLine(theirs, otRead)]], across: true });
		i = end;
	}
	const lines = [
		{ text: String(company || "Manna Group").toUpperCase(), bold: true },
		{ text: "Daily Attendance Detail Report" },
		{ text: `Date From: ${fhDate(from)} - Date Till: ${fhDate(to)}` },
		{ text: "" },
		{ text: `Punch Type: ${punchType || "All"}` },
	];
	const head = ["Date", "Emp Code", "Name", "Shift", "Shift Begin Time", "Shift End Time", "Time In", "Time Out",
		"Total Duration", "Personal Break Duration", "Late Coming By", "Early Going By", "Over Time", "OT Pending", "Day Status", "Regularized"];
	return {
		factohr: true,
		title: "Daily Attendance Detail",
		lines,
		borders: true,
		sub: `${lines[2].text} · ${lines[4].text}`,
		head,
		/* A word a line, or fifteen headings take the page and every day's own
		   times fold onto a second line. */
		pdfHead: head.map((h) => h.replace(/ /g, "\n")),
		rows: out,
	};
}
