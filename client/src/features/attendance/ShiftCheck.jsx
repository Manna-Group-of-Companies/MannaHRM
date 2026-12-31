/* ---------------------------------------------------------------------------
   Shift Check: whose punches do not match the shift on record (HR, 30 December
   2026). The rule and why it exists are in lib/shiftcheck.js and
   manna_hr/shiftcheck.py.

   It changes nothing by itself. Assign shift opens Manage Shift's own dialog on
   that person and the days listed, and HR chooses the shift there.
   --------------------------------------------------------------------------- */

import { useEffect, useState } from "react";

import { DeptInline, useDept } from "@/components/DeptPick";
import { useApp } from "@/store";
import { hhmm, shiftLabel } from "@/api/attendance";
import { checkRange, loadShiftCheck, peopleIn, shiftCheckRows } from "@/api/shiftcheck";
import AssignShift from "@/features/attendance/AssignShift";
import { Csv, Legend, WHO } from "@/features/attendance/RangeReports";
import { dmy, fmt } from "@/lib/format";
import { scoped } from "@/lib/scope";
import { Empty, Scroll } from "@/components/ui";

const time = (v) => hhmm(String(v).slice(11));

/** The columns, for the page and its files alike. */
export const checkCols = (windows) => WHO.concat([
	["Company", (r) => r.emp.company || ""],
	["Date", (r) => dmy(r.date), "mono"],
	["Shift", (r) => shiftLabel(r.shift, windows)],
	["Worked", (r) => (r.worked === "night" ? "Night" : "Day")],
	["In", (r) => time(r.in), "mono"],
	["Out", (r) => time(r.out), "mono"],
]);

export default function ShiftCheck() {
	const s = useApp();
	const [{ from, to }, setRange] = useState(checkRange);
	const [fixing, setFixing] = useState(null);
	/* Read again each time it is opened: HR comes back here from giving a shift. */
	useEffect(() => { void loadShiftCheck(from, to, true); }, [from, to]);

	const { ready, err, rows: all } = shiftCheckRows(s, from, to);
	const dept = useDept(scoped(s));
	const rows = all.filter((r) => dept.has(r.emp));
	const cols = checkCols(s.shiftWindows);
	const bad = !from || !to || to < from;
	const daysOf = (name) => rows.filter((r) => r.emp.name === name).map((r) => r.date);
	const n = peopleIn(rows);

	return (
		<>
			<Legend ico="⚠" title="Shift Check" n={rows.length} extra={ready ? `${fmt(n)} ${n === 1 ? "person" : "people"}` : ""} />
			<div className="embar">
				<label className="inline"><span>From</span><input type="date" value={from} onChange={(e) => setRange({ from: e.target.value, to })} /></label>
				<label className="inline"><span>To</span><input type="date" value={to} onChange={(e) => setRange({ from, to: e.target.value })} /></label>
				<DeptInline {...dept.box} />
				<span className="grow" />
				<Csv name="shift-check" cols={cols} rows={rows} title="Shift Check" sub={dept.said(`${dmy(from)} to ${dmy(to)}`)} />
			</div>
			{err ? <div className="deerr" role="alert"><b>{err}</b></div> : null}
			{bad ? <Empty title="Pick a From date on or before the To date" />
				: err ? null
					: !ready ? <div className="regload">Reading {dmy(from)} – {dmy(to)}…</div>
						: !rows.length ? <Empty title="Every shift matches the punches" />
							: (
								<Scroll>
									<table>
										<thead><tr>{cols.map((c) => <th key={c[0]}>{c[0]}</th>)}<th aria-label="Assign shift" /></tr></thead>
										<tbody>
											{rows.map((r, i) => (
												<tr key={r.emp.name + r.date}>
													{cols.map((c) => <td key={c[0]} className={c[2]}>{c[1](r) || <span className="text-ink-3">—</span>}</td>)}
													<td>
														{rows[i - 1]?.emp.name === r.emp.name ? null : (
															<button type="button" className="embtn" aria-label={`Assign shift to ${r.emp.employee_name}`}
																onClick={() => { const d = daysOf(r.emp.name); setFixing({ picked: [r.emp.name], q: r.emp.employee_number || r.emp.name, from: d[0], to: d[d.length - 1] }); }}>
																Assign shift
															</button>
														)}
													</td>
												</tr>
											))}
										</tbody>
									</table>
								</Scroll>
							)}
			{fixing ? <AssignShift start={fixing} onClose={() => { setFixing(null); void loadShiftCheck(from, to, true); }} /> : null}
		</>
	);
}
