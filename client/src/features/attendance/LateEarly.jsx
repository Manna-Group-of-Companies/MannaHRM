/* ---------------------------------------------------------------------------
   Late Coming and Early Going Report (HR, 30 December 2026): a line per person
   for the month, or a line for each day with its punches. Which days count is
   lib/lateearly.js.
   --------------------------------------------------------------------------- */

import { useEffect, useState } from "react";

import { DeptInline, useDept } from "@/components/DeptPick";
import { useApp } from "@/store";
import { loadDatedShifts, loadDda, loadShiftWindows } from "@/api/attendance";
import { durationWords, hm } from "@/lib/dailydetail";
import { lateEarlyDays, lateEarlyPeople } from "@/lib/lateearly";
import { onBooksDuring, scoped } from "@/lib/scope";
import { dmy, fmt, lastOfMonth, monthStart, nowStamp, todayIso } from "@/lib/format";
import { Csv, Legend, Table, WHO, holidaysIn, rangeTitle, sheetOf, wholeMonth } from "@/features/attendance/RangeReports";
import { Empty } from "@/components/ui";

const WHOM = WHO.slice(0, 2).concat([["Company", (r) => r.emp.company || ""]]);
const LATE = "late";
const EARLY = "early";

const TITLES = { "": "Late Coming and Early Going Report", [LATE]: "Late Coming Report", [EARLY]: "Early Going Report" };
const NOBODY = { "": "Nobody late or early in these dates", [LATE]: "Nobody late in these dates", [EARLY]: "Nobody early in these dates" };

/** The columns, by person or by day, for what was picked. */
const colsFor = (by, kind) => (by === "day"
	? [["Date", (r) => dmy(r.date), "mono"], ...WHOM, ["Shift", (r) => r.shiftWindow || r.shift], ["In", (r) => r.in, "mono"], ["Out", (r) => r.out, "mono"],
		kind !== EARLY && ["Late By", (r) => hm(r.lateBy), "mono"],
		kind !== LATE && ["Early By", (r) => hm(r.earlyBy), "mono"]]
	: [...WHOM,
		kind !== EARLY && ["Late Days", (r) => r.lateDays, "num"],
		kind !== EARLY && ["Late Time", (r) => hm(r.lateBy), "mono"],
		kind !== LATE && ["Early Days", (r) => r.earlyDays, "num"],
		kind !== LATE && ["Early Time", (r) => hm(r.earlyBy), "mono"]]).filter(Boolean);

/* On the screen a time is in words, as HR asked of Daily Detail; the files keep
   `H:MM`, which a spreadsheet adds up. */
const inWords = (cols) => cols.map((c) => (/ (Time|By)$/.test(c[0])
	? [c[0], (r) => durationWords(c[1](r)), c[2]] : c));

const byName = (a, b) => (a.emp.employee_name || "").localeCompare(b.emp.employee_name || "");

/** The report off the store: `days` newest first, `people` by name. Not ready
    until the shift hours are in too — without them nobody is late. */
export function lateRowsFrom(s, from, to, kind = "") {
	const d = s.ddaData;
	const g = s.datedShifts;
	const mine = d.key === `${from}|${to}|` && d.state === "ok" && g.key === `${from}|${to}` && g.state === "ok";
	const err = !mine ? "" : d.err || g.err || (s.shiftWindowState === "none" ? "The site would not answer for shift hours." : "");
	if (!mine || err || s.shiftWindowState !== "ok") return { ready: false, err, days: [], people: [], noShift: 0 };
	const { days, noShift } = lateEarlyDays({
		people: scoped(s).filter((e) => onBooksDuring(e, from, to)), from, to,
		attendance: d.attendance, punches: d.punches, leave: d.leave, overtime: d.overtime, assignments: g.rows,
		holidaysOf: holidaysIn(s), windows: s.shiftWindows, today: todayIso(), now: nowStamp(),
	});
	const kept = days.filter((r) => (kind === LATE ? r.lateBy : kind === EARLY ? r.earlyBy : true));
	return { ready: true, err: "", noShift,
		days: kept.sort((a, b) => b.date.localeCompare(a.date) || byName(a, b)),
		people: lateEarlyPeople(kept).sort(byName) };
}

/** Somebody with no shift hours is never late, so the count is said. */
const unmeasured = (n) => (n ? `${fmt(n)} ${n === 1 ? "person has" : "people have"} no shift time` : "");

/** The report's file from the Download report dialog: by person, then by day.
    Short titles, because each is also its tab's name and Excel stops at 31. */
export const lateSheets = (r, from, to) => [["month", r.people, "Month wise"], ["day", r.days, "Day wise"]].map(([by, rows, name]) => ({
	...sheetOf(`Late and Early - ${name}`, rangeTitle(from, to), colsFor(by, ""), rows), note: unmeasured(r.noShift) }));

export default function LateEarlyReport() {
	const s = useApp();
	const [by, setBy] = useState("month");
	const [kind, setKind] = useState("");
	const [from, setFrom] = useState(monthStart());
	const [to, setTo] = useState(lastOfMonth(todayIso().slice(0, 7)));
	const bad = !from || !to || to < from;
	useEffect(() => {
		void loadShiftWindows();
		if (!bad) { void loadDda(from, to, ""); void loadDatedShifts(from, to); }
	}, [from, to]);

	const { ready, err, days, people, noShift } = lateRowsFrom(s, from, to, kind);
	const dept = useDept(scoped(s));
	const rows = (by === "day" ? days : people).filter((r) => dept.has(r.emp));
	const cols = colsFor(by, kind);
	const title = TITLES[kind];
	const dates = bad ? "" : rangeTitle(from, to);
	const month = (ym) => { if (ym) { setFrom(ym + "-01"); setTo(lastOfMonth(ym)); } };

	return (
		<>
			<Legend ico="⏰" title={title} n={rows.length} extra={[dates, unmeasured(noShift)].filter(Boolean).join(" · ")} />
			<div className="embar">
				<label className="inline"><span>Show</span>
					<select value={by} onChange={(e) => setBy(e.target.value)}>
						<option value="month">Month wise</option>
						<option value="day">Day wise</option>
					</select>
				</label>
				<label className="inline"><span>Type</span>
					<select value={kind} onChange={(e) => setKind(e.target.value)}>
						<option value="">Late and early</option>
						<option value={LATE}>Late coming</option>
						<option value={EARLY}>Early going</option>
					</select>
				</label>
				<label className="inline"><span>Month</span><input type="month" value={wholeMonth(from, to)} onChange={(e) => month(e.target.value)} /></label>
				<label className="inline"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
				<label className="inline"><span>To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
				<DeptInline {...dept.box} />
				<span className="grow" />
				<Csv name={title.toLowerCase().replace(/ /g, "-")} cols={cols} rows={rows} title={title} sub={dept.said(dates)} note={unmeasured(noShift)} />
			</div>
			{err ? <div className="deerr" role="alert"><b>{err}</b></div>
				: bad ? <Empty title="Pick a From date on or before the To date" />
					: !ready ? <div className="regload">Reading {dates}…</div>
						: !rows.length ? <Empty title={NOBODY[kind]} />
							: <Table cols={inWords(cols)} rows={rows} keyOf={(r) => r.emp.name + (r.date || "")} />}
		</>
	);
}
