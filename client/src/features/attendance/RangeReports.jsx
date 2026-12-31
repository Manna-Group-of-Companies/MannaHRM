/* ---------------------------------------------------------------------------
   OT, Weekly, Present, Absent and MSP Report — read off the range they are
   about, not off today's punches.

   Asked for on 16 September 2026 for the Manna Rubber Products login, whose
   Attendance menu is In Out, Monthly, OT, Daily, Absent and Weekly and nothing
   else (data/menus.js). All three stand on the same read and the same
   arithmetic as Daily Detail — api/attendance.js `loadDda` and
   lib/dailydetail.js — so a day reads the same on every one of them: hrms's
   Attendance where the day has been processed, its punches where it has not.

   The Absent Report this replaces read `s.checkins`, which holds today's
   punches only, so any other date named everybody absent.
   --------------------------------------------------------------------------- */

import { useEffect, useState } from "react";

import { DeptInline, useDept } from "@/components/DeptPick";
import { useApp } from "@/store";
import { loadDda, loadShiftWindows } from "@/api/attendance";
import { active, onBooksDuring, scoped } from "@/lib/scope";
import { dailyRows, hm } from "@/lib/dailydetail";
import { monthlySummaryRows } from "@/lib/monthlysummary";
import { DAY, dmy, fmt, isoAgo, lastOfMonth, monthStart, tidyDept, todayIso, ymd } from "@/lib/format";
import { download, toCsv } from "@/lib/csv";
import { Empty, NoteBelow, Scroll } from "@/components/ui";
import ExportButtons from "@/components/ExportButtons";
import Report from "@/features/reports/Report";

/** The holiday rows that apply to a person: their list, else their company's. */
export const holidaysIn = (s) => (e) => {
	const co = s.companies.find((c) => c.name === e.company);
	return s.holidays[e.holiday_list || (co && co.default_holiday_list) || ""] || [];
};

/** The rows for a range off the store, once the read for exactly that range
    — and that one person, when `emp` is given — is in. Pure over `s`, so the
    Download report dialog and Team and Employee Attendance build the same rows
    these pages draw. */
export function rangeRowsFrom(s, from, to, emp = "") {
	const d = s.ddaData;
	const ready = d.key === `${from}|${to}|${emp}` && d.state === "ok";
	const people = emp ? [s.byName[emp]].filter(Boolean) : active(s);
	const { rows } = ready
		? dailyRows({
			people, from, to, attendance: d.attendance, punches: d.punches, leave: d.leave, overtime: d.overtime,
			holidaysOf: holidaysIn(s),
			windows: s.shiftWindows, today: todayIso(), limit: 20000,
		})
		: { rows: [] };
	return { ready, rows, people, err: d.key === `${from}|${to}|${emp}` ? d.err : "", company: s.company };
}

/** The rows for a range, read when the range changes. */
function useRange(from, to) {
	const s = useApp();
	useEffect(() => {
		void loadShiftWindows();
		if (from && to && to >= from) void loadDda(from, to, "");
	}, [from, to]);
	return rangeRowsFrom(s, from, to);
}

/** One table as `lib/export.js` takes it, off the columns the page draws. */
export const sheetOf = (title, sub, cols, rows) => ({
	title, sub,
	head: cols.map((c) => c[0]),
	rows: rows.map((r) => cols.map((c) => { const v = c[1](r); return v == null ? "" : v; })),
});

/** CSV, Excel and PDF of one table, off the one column list the table draws. */
export function Csv({ name, cols, rows, title, sub, note }) {
	const cellsOf = (r) => cols.map((c) => { const v = c[1](r); return v == null ? "" : v; });
	return (
		<>
			<button type="button" className="embtn" disabled={!rows.length}
				onClick={() => download(`${name}-${todayIso()}.csv`, toCsv(cols.map((c) => c[0]), rows.map(cellsOf)))}>
				Export CSV
			</button>
			<ExportButtons name={name} disabled={!rows.length}
				sheets={() => [{ title, sub, note, head: cols.map((c) => c[0]), rows: rows.map(cellsOf) }]} />
		</>
	);
}

export function Table({ cols, rows, keyOf }) {
	return (
		<Scroll>
			<table>
				<thead><tr>{cols.map((c) => <th key={c[0]} className={c[2] === "num" ? "num" : undefined}>{c[0]}</th>)}</tr></thead>
				<tbody>
					{rows.map((r, i) => (
						<tr key={keyOf ? keyOf(r) : i}>
							{cols.map((c) => {
								const v = c[1](r);
								return <td key={c[0]} className={c[2] || undefined}>{v === "" || v == null ? <span className="text-ink-3">—</span> : v}</td>;
							})}
						</tr>
					))}
				</tbody>
			</table>
		</Scroll>
	);
}

export const WHO = [
	["Emp Code", (r) => r.emp.employee_number || r.emp.name, "mono"],
	["Name", (r) => r.emp.employee_name || ""],
	["Department", (r) => tidyDept(r.emp.department)],
];

export function Legend({ ico, title, n, extra }) {
	return (
		<div className="legend">
			<b className="font-display">{ico} {title}</b>
			<span>{fmt(n)} {n === 1 ? "row" : "rows"}</span>
			{extra ? <span>{extra}</span> : null}
		</div>
	);
}

/* ------------------------------------------------------------ OT Report --- */

const OT_COLS = WHO.concat([
	["Date", (r) => dmy(r.date), "mono"],
	["Shift", (r) => (r.shift || "") + (r.shiftWindow ? ` (${r.shiftWindow})` : "")],
	["In", (r) => r.in, "mono"],
	["Out", (r) => r.out, "mono"],
	["Work", (r) => r.work, "mono"],
	["Overtime", (r) => r.ot, "mono"],
]);
const OT_SUM = WHO.concat([
	["Days with OT", (r) => r.days, "num"],
	["Total OT", (r) => hm(r.min), "mono"],
]);

/** The OT Report's file: every day with overtime in the range. */
export const otSheet = (rows, from, to) =>
	sheetOf("OT Report", `${dmy(from)} to ${dmy(to)}`, OT_COLS, rows.filter((r) => r.otMin > 0));

export function OtReport() {
	const [from, setFrom] = useState(monthStart());
	const [to, setTo] = useState(todayIso());
	const { ready, rows, people, err } = useRange(from, to);
	const dept = useDept(people);
	const ot = rows.filter((r) => r.otMin > 0 && dept.has(r.emp));
	const byEmp = new Map();
	for (const r of ot) {
		const g = byEmp.get(r.emp.name) || { emp: r.emp, days: 0, min: 0 };
		g.days++;
		g.min += r.otMin;
		byEmp.set(r.emp.name, g);
	}
	const sum = [...byEmp.values()].sort((a, b) => b.min - a.min);

	return (
		<>
			<Legend ico="⏱" title="OT Report" n={ot.length} extra={ready ? `${fmt(sum.length)} people · ${hm(sum.reduce((a, g) => a + g.min, 0)) || "0:00"} in all` : ""} />
			<div className="embar">
				<label className="inline"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
				<label className="inline"><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
				<DeptInline {...dept.box} />
				<span className="grow" />
				<Csv name="ot-report" cols={OT_COLS} rows={ot} title="OT Report" sub={dept.said(`${dmy(from)} to ${dmy(to)}`)} />
			</div>
			{err ? <div className="deerr" role="alert"><b>{err}</b></div> : null}
			{!ready ? <div className="regload">Reading {dmy(from)} – {dmy(to)}…</div>
				: !ot.length ? <Empty title="No overtime entered in this range" />
					: (
						<>
							<h4 className="ddasection">By employee</h4>
							<Table cols={OT_SUM} rows={sum} keyOf={(g) => g.emp.name} />
							<h4 className="ddasection">By day</h4>
							<Table cols={OT_COLS} rows={ot} keyOf={(r) => r.emp.name + r.date} />
						</>
					)}
		</>
	);
}

/* -------------------------------------------------------- Weekly Report --- */

const LETTER = { Present: "P", Absent: "A", "Half Day": "HD", "On Leave": "L", "Work From Home": "WFH",
	"Weekly Off": "WO", "In Only": "½", "Out Only": "½", "Leave Applied": "LA", "—": "" };

/** The Sunday that starts the week holding `iso` — Factor HR's weeks start on Sunday. */
function weekStart(iso) {
	const d = new Date(iso + "T00:00:00");
	d.setDate(d.getDate() - d.getDay());
	return ymd(d);
}

/** The seven days, Sunday first, of the week holding `pick`. */
export function weekDays(pick) {
	const start = weekStart(pick);
	return Array.from({ length: 7 }, (_, i) => {
		const d = new Date(start + "T00:00:00");
		d.setDate(d.getDate() + i);
		return ymd(d);
	});
}

/** One line per person for the week: each day's row and the week's counts. */
function weeklyList(rows, people) {
	const byEmp = new Map(people.map((e) => [e.name, { emp: e, days: {}, p: 0, a: 0, l: 0, min: 0, ot: 0 }]));
	for (const r of rows) {
		const g = byEmp.get(r.emp.name);
		if (!g) continue;
		g.days[r.date] = r;
		if (r.status === "Present" || r.status === "Work From Home") g.p++;
		if (r.status === "Half Day") g.p += 0.5;
		if (r.status === "Absent") g.a++;
		if (r.status === "On Leave") g.l++;
		g.min += r.ms / 60000;
		g.ot += r.otMin;
	}
	return [...byEmp.values()].sort((a, b) => (a.emp.employee_name || "").localeCompare(b.emp.employee_name || ""));
}

/** The Weekly Report's columns: who, the seven days, and the week's totals. */
function weeklyCols(days) {
	return [["Emp Code", (g) => g.emp.employee_number || g.emp.name], ["Name", (g) => g.emp.employee_name || ""]]
		.concat(days.map((iso) => [`${DAY[new Date(iso + "T00:00:00").getDay()].slice(0, 3)} ${dmy(iso)}`,
			(g) => { const r = g.days[iso]; return r ? `${r.statusText || r.status}${r.in ? ` ${r.in}-${r.out || ""}` : ""}` : ""; }]))
		.concat([["Present", (g) => g.p], ["Absent", (g) => g.a], ["Leave", (g) => g.l],
			["Hours", (g) => hm(Math.round(g.min))], ["OT", (g) => hm(g.ot)]]);
}

/** The Weekly Report's file. */
export const weeklySheet = (rows, people, days) =>
	sheetOf("Weekly Report", `${dmy(days[0])} to ${dmy(days[6])}`, weeklyCols(days), weeklyList(rows, people));

export function WeeklyReport() {
	/* The date typed is kept as typed; the week is worked out from it, so the
	   box never changes under somebody's fingers. */
	const [pick, setPick] = useState(todayIso());
	const start = weekStart(pick);
	const days = weekDays(pick);
	const { ready, rows, people, err } = useRange(days[0], days[6]);
	const dept = useDept(people);
	const move = (n) => {
		const d = new Date(start + "T00:00:00");
		d.setDate(d.getDate() + n * 7);
		setPick(ymd(d));
	};
	const list = weeklyList(rows, people.filter(dept.has));
	const csvCols = weeklyCols(days);

	return (
		<>
			<Legend ico="🗓" title="Weekly Report" n={list.length} extra={`${dmy(days[0])} – ${dmy(days[6])}`} />
			<div className="embar">
				<button type="button" className="embtn" onClick={() => move(-1)} aria-label="Previous week">‹</button>
				<label className="inline"><span>Week of</span>
					<input type="date" value={pick} onChange={(e) => setPick(e.target.value || todayIso())} />
				</label>
				<button type="button" className="embtn" onClick={() => move(1)} aria-label="Next week">›</button>
				<DeptInline {...dept.box} />
				<span className="grow" />
				<Csv name="weekly-report" cols={csvCols} rows={ready ? list : []} title="Weekly Report" sub={dept.said(`${dmy(days[0])} to ${dmy(days[6])}`)} />
			</div>
			{err ? <div className="deerr" role="alert"><b>{err}</b></div> : null}
			{!ready ? <div className="regload">Reading the week…</div> : (
				<Scroll>
					<table className="muster">
						<thead>
							<tr>
								<th>Employee</th>
								{days.map((iso) => (
									<th key={iso} className="d">{+iso.slice(8)}<small>{DAY[new Date(iso + "T00:00:00").getDay()].slice(0, 2)}</small></th>
								))}
								<th className="d">P</th><th className="d">A</th><th className="d">L</th><th className="d">Hours</th><th className="d">OT</th>
							</tr>
						</thead>
						<tbody>
							{list.map((g) => (
								<tr key={g.emp.name}>
									<td><b>{g.emp.employee_name}</b> <span className="mono text-ink-3">{g.emp.employee_number || g.emp.name}</span></td>
									{days.map((iso) => {
										const r = g.days[iso];
										const letter = !r ? "" : r.offWorked ? "OT" : (LETTER[r.status] ?? (r.dayType ? "H" : r.status.slice(0, 1)));
										return (
											<td key={iso} className={"d" + (r && r.offWorked ? " ot" : r && r.dayType ? " wo" : "")}
												title={r ? `${r.statusText || r.status}${r.in ? ` · In ${r.in}` : ""}${r.out ? ` · Out ${r.out}` : ""}${r.work ? ` · ${r.work} hrs` : ""}` : ""}>
												{letter}
												{r && (r.in || r.out) ? <small className="block text-micro text-ink-3">{r.in || "—"}–{r.out || "—"}</small> : null}
											</td>
										);
									})}
									<td className="d">{g.p}</td><td className="d">{g.a}</td><td className="d">{g.l}</td>
									<td className="d">{hm(Math.round(g.min)) || "—"}</td><td className="d">{hm(g.ot) || "—"}</td>
								</tr>
							))}
						</tbody>
					</table>
				</Scroll>
			)}
			<NoteBelow>
				Sunday to Saturday. P Present · HD Half Day · A Absent · L On Leave · WO Weekly Off · H Holiday · OT Sunday worked · ½ one punch only.
			</NoteBelow>
		</>
	);
}

/* -------------------------------------------- Present and Absent Reports --- */

/** The month a range is the whole of, as `2026-12`, or "". */
export const wholeMonth = (from, to) => {
	const ym = String(from).slice(0, 7);
	return /^\d{4}-\d{2}$/.test(ym) && from === ym + "-01" && to === lastOfMonth(ym) ? ym : "";
};

/** `December 2026` for a whole month, else its two dates. */
export const rangeTitle = (from, to) => {
	const ym = wholeMonth(from, to);
	return ym ? new Date(from + "T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" })
		: `${dmy(from)} to ${dmy(to)}`;
};

/** A line for each person the dates have a day for, off the store. `keep` says
    which people. Counted by Monthly Summary Attendance's own rows, so no two
    reports can give one person two figures for the same dates. Everybody who
    was on the books in them, so the days of somebody who has since left are
    there. */
function countsFrom(s, from, to, keep) {
	const d = s.ddaData;
	if (d.key !== `${from}|${to}|` || d.state !== "ok") return { ready: false, rows: [], err: "" };
	const rows = monthlySummaryRows({
		people: scoped(s).filter((e) => onBooksDuring(e, from, to)), from, to,
		attendance: d.attendance, punches: d.punches, leave: d.leave, overtime: d.overtime,
		holidaysOf: holidaysIn(s),
		windows: s.shiftWindows, today: todayIso(),
	});
	return { ready: true, err: d.err, rows: rows.filter(keep)
		.sort((a, b) => (a.emp.employee_name || "").localeCompare(b.emp.employee_name || "")) };
}

const PRESENT_COLS = WHO.concat([
	["Company", (r) => r.emp.company || ""],
	["Present Days", (r) => r.P, "num"],
	["Half Days", (r) => r.HD, "num"],
	["Actual Time", (r) => r.actualHours, "mono"],
]);
/* Who, and their company: HR had the department, designation and machine code
   taken off the Absent Report (30 December 2026). */
const ABSENT_WHO = WHO.slice(0, 2).concat([["Company", (r) => r.emp.company || ""]]);
const ABSENT_COLS = ABSENT_WHO.concat([
	["Absent Days", (r) => r.AB, "num"],
]);

/** Everybody with a day or a half day present in the dates. */
export const presentRowsFrom = (s, from, to) => countsFrom(s, from, to, (r) => r.P || r.HD);
/** Everybody with a day the site or the rule calls Absent. A day nobody has
    decided yet is not one. */
export const absentRowsFrom = (s, from, to) => countsFrom(s, from, to, (r) => r.AB);

/** The two reports' files. */
export const presentSheet = (rows, from, to) => sheetOf("Present Report", rangeTitle(from, to), PRESENT_COLS, rows);
export const absentSheet = (rows, from, to) => sheetOf("Absent Report", rangeTitle(from, to), ABSENT_COLS, rows);

/** Each person's days over a month, or any From and To. */
function DaysByPerson({ ico, title, cols, rowsFrom, nobody }) {
	const s = useApp();
	const [from, setFrom] = useState(monthStart());
	const [to, setTo] = useState(lastOfMonth(todayIso().slice(0, 7)));
	const bad = !from || !to || to < from;
	useEffect(() => {
		void loadShiftWindows();
		if (!bad) void loadDda(from, to, "");
	}, [from, to]);
	const { ready, rows: all, err } = bad ? { ready: false, rows: [], err: "" } : rowsFrom(s, from, to);
	const dept = useDept(scoped(s));
	const rows = all.filter((r) => dept.has(r.emp));
	const dates = bad ? "" : rangeTitle(from, to);
	/* The month fills both dates; either date then narrows it. */
	const month = (ym) => { if (ym) { setFrom(ym + "-01"); setTo(lastOfMonth(ym)); } };

	return (
		<>
			<Legend ico={ico} title={title} n={rows.length} extra={dates} />
			<div className="embar">
				<label className="inline"><span>Month</span><input type="month" value={wholeMonth(from, to)} onChange={(e) => month(e.target.value)} /></label>
				<label className="inline"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
				<label className="inline"><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
				<DeptInline {...dept.box} />
				<span className="grow" />
				<Csv name={title.toLowerCase().replace(" ", "-")} cols={cols} rows={err ? [] : rows} title={title} sub={dept.said(dates)} />
			</div>
			{err ? <div className="deerr" role="alert"><b>{err}</b></div>
				: bad ? <Empty title="Pick a From date on or before the To date" />
					: !ready ? <div className="regload">Reading {dates}…</div>
						: !rows.length ? <Empty title={nobody} />
							: <Table cols={cols} rows={rows} keyOf={(r) => r.emp.name} />}
		</>
	);
}

/** Month wise or Day wise, for the two reports that have both. */
function MonthOrDay({ month, day }) {
	const [by, setBy] = useState("month");
	return (
		<>
			<div className="embar">
				<label className="inline"><span>Show</span>
					<select value={by} onChange={(e) => setBy(e.target.value)}>
						<option value="month">Month wise</option>
						<option value="day">Day wise</option>
					</select>
				</label>
			</div>
			{by === "day" ? day : month}
		</>
	);
}

/** Month wise since 30 December 2026, and by any two dates, asked for by HR. The
    one day it showed until then, with each punch-in's place, is Day wise. */
export function PresentReport() {
	return (
		<MonthOrDay day={<Report section="attendance" id="present" />}
			month={<DaysByPerson ico="✅" title="Present Report" cols={PRESENT_COLS} rowsFrom={presentRowsFrom} nobody="Nobody present in these dates" />} />
	);
}

const ABSENT_DAY_COLS = ABSENT_WHO.concat([
	["Shift", (r) => r.shift],
	["Status", (r) => r.status],
]);

function AbsentDay() {
	const [day, setDay] = useState(isoAgo(0));
	const { ready, rows, people, err } = useRange(day, day);
	const dept = useDept(people);
	/* A day nobody has decided yet is not an absence: today before the shift
	   job runs, somebody with no punch yet is "—", not Absent. Only what the
	   site or the rule calls Absent is listed. */
	const list = rows.filter((r) => r.status === "Absent" && dept.has(r.emp));

	return (
		<>
			<Legend ico="⭕" title="Absent Report" n={list.length} extra={dmy(day)} />
			<div className="embar">
				<label className="inline"><span>Date</span><input type="date" value={day} onChange={(e) => setDay(e.target.value || todayIso())} /></label>
				<DeptInline {...dept.box} />
				<span className="grow" />
				<Csv name="absent-report" cols={ABSENT_DAY_COLS} rows={list} title="Absent Report" sub={dept.said(dmy(day))} />
			</div>
			{err ? <div className="deerr" role="alert"><b>{err}</b></div> : null}
			{err ? null : !ready ? <div className="regload">Reading {dmy(day)}…</div>
				: !list.length ? <Empty title="Nobody absent" />
					: <Table cols={ABSENT_DAY_COLS} rows={list} keyOf={(r) => r.emp.name} />}
		</>
	);
}

/** The same two views as Present, asked for by HR the same day. */
export function AbsentReport() {
	return (
		<MonthOrDay day={<AbsentDay />}
			month={<DaysByPerson ico="⭕" title="Absent Report" cols={ABSENT_COLS} rowsFrom={absentRowsFrom} nobody="Nobody absent in these dates" />} />
	);
}

/* ----------------------------------------------------------- MSP Report --- */

const MSP_COLS = [["Date", (r) => dmy(r.date), "mono"]].concat(WHO, [
	["Company", (r) => r.emp.company || ""],
	["Shift", (r) => (r.shift || "") + (r.shiftWindow ? ` (${r.shiftWindow})` : "")],
	["In", (r) => r.in, "mono"],
	["Out", (r) => r.out, "mono"],
	["Missing", (r) => (r.in ? "OUT" : "IN")],
	["Status", (r) => r.statusText || r.status],
]);

/** The days with one side of a pair only, newest first. Somebody in today and
    not out yet is still at work, not missing a punch. */
export const missedDays = (rows, today = todayIso()) => rows
	.filter((r) => Boolean(r.in) !== Boolean(r.out) && !(r.date === today && r.in))
	.sort((a, b) => b.date.localeCompare(a.date) || (a.emp.employee_name || "").localeCompare(b.emp.employee_name || ""));

/** The MSP Report's file. */
export const mspSheet = (rows, from, to) =>
	sheetOf("MSP Report", `${dmy(from)} to ${dmy(to)}`, MSP_COLS, missedDays(rows));

/** Missed punches over a range. Until 22 December 2026 this was the one-page
    report over `s.checkins`, today's punches only, so every past date said
    that every punch paired up. */
export function MspReport() {
	const [from, setFrom] = useState(monthStart());
	const [to, setTo] = useState(todayIso());
	const { ready, rows, people, err } = useRange(from, to);
	const dept = useDept(people);
	const list = missedDays(rows.filter((r) => dept.has(r.emp)));
	const bad = !from || !to || to < from;

	return (
		<>
			<Legend ico="⚠" title="MSP Report" n={list.length} extra={ready ? `${fmt(new Set(list.map((r) => r.emp.name)).size)} people` : ""} />
			<div className="embar">
				<label className="inline"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
				<label className="inline"><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
				<DeptInline {...dept.box} />
				<span className="grow" />
				<Csv name="msp-report" cols={MSP_COLS} rows={list} title="MSP Report" sub={dept.said(`${dmy(from)} to ${dmy(to)}`)} />
			</div>
			{err ? <div className="deerr" role="alert"><b>{err}</b></div> : null}
			{bad ? <Empty title="Pick a From date on or before the To date" />
				: err ? null
					: !ready ? <div className="regload">Reading {dmy(from)} – {dmy(to)}…</div>
						: !list.length ? <Empty title="No missed punches in this range" />
							: <Table cols={MSP_COLS} rows={list} keyOf={(r) => r.emp.name + r.date} />}
		</>
	);
}
