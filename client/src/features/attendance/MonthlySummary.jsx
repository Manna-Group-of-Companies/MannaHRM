import { getState, patch, useApp } from "@/store";
import DeptPick, { withDept } from "@/components/DeptPick";
import { inDept } from "@/lib/oncename";
import EmpPick from "@/components/EmpPick";
import { loadDda, loadShiftWindows } from "@/api/attendance";
import { monthlySummaryRows } from "@/lib/monthlysummary";
import { useEffect } from "react";
import { scoped } from "@/lib/scope";
import { fmt, nowStamp, todayIso, ymd } from "@/lib/format";
import { MS_COLS, MS_KEY, monthlySummaryXlsx, msCells } from "@/lib/xlsx";
import { sheetsPdf } from "@/lib/export";
import { Empty, Scroll } from "@/components/ui";

/* Monthly Summary Attendance — one row per person per month, in the columns HR
   asked for (30 December 2026). The arithmetic is lib/monthlysummary.js, built
   on the same dailyRows every other attendance report here reads; the columns
   are MS_COLS in lib/xlsx.js, so the screen, the Excel and the PDF are one list. */

/** The columns drawn in the figures' face. */
const MONO = new Set(["Emp Code", "In", "Out", "OT", "Actual Time"]);

function defaultRange() {
	const now = new Date();
	return [
		ymd(new Date(now.getFullYear(), now.getMonth(), 1)),
		ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
	];
}

const msRange = (f) => {
	const [a, b] = defaultRange();
	return [f.from || a, f.till || b];
};

function msPeople(s) {
	const f = s.msum;
	return scoped(s)
		.filter((e) => f.emp || !f.status || e.status === f.status)
		.filter((e) => inDept(e, f.dept) && (!f.emp || e.name === f.emp))
		.slice()
		.sort((a, b) => (a.employee_name || "").localeCompare(b.employee_name || ""));
}

async function msGenerate(force = true) {
	const [from, till] = msRange(getState().msum);
	patch("msum", { busy: true, err: "", from, till });
	/* Both waited for: a file built before the windows came would have no In or Out. */
	await Promise.all([loadShiftWindows(), loadDda(from, till, "", force)]);
	const d = getState().ddaData;
	if (d.key === `${from}|${till}|`) patch("msum", { when: nowStamp(), err: d.err || "" });
	patch("msum", { busy: false });
}

function msRows(s) {
	const [from, till] = msRange(s.msum);
	const d = s.ddaData;
	if (d.key !== `${from}|${till}|` || d.state !== "ok") return [];
	const people = msPeople(s);
	return monthlySummaryRows({
		people, from, to: till, attendance: d.attendance, punches: d.punches, leave: d.leave, overtime: d.overtime,
		holidaysOf: (e) => {
			const co = s.companies.find((c) => c.name === e.company);
			return s.holidays[e.holiday_list || (co && co.default_holiday_list) || ""] || [];
		},
		windows: s.shiftWindows, today: todayIso(),
	});
}

async function msExport(s) {
	const [from, till] = msRange(s.msum);
	const rows = msRows(s);
	if (!rows.length) return patch("msum", { msg: "Nobody matches these criteria, so there is nothing to export." });
	patch("msum", { msg: "Building the spreadsheet…" });
	try {
		await monthlySummaryXlsx(rows, {
			from, till, company: withDept(s.company || (s.msum.dept ? "All companies" : ""), s.msum.dept),
			name: `monthly-summary-attendance-${from}-to-${till}.xlsx`,
		});
		patch("msum", { msg: `Exported ${fmt(rows.length)} ${rows.length === 1 ? "person" : "people"} to Excel.` });
	} catch (e) {
		patch("msum", { msg: `Could not build the spreadsheet: ${e && e.message ? e.message : e}` });
	}
}

/** Monthly Summary as a file for a range, from the Download report dialog:
    the page's range set to it and read, then its Excel — or the same columns
    and cells as a PDF. */
export async function msDownload(from, till, kind) {
	patch("msum", { from, till, emp: "", dept: "" });
	await msGenerate(true);
	const s = getState();
	if (kind !== "PDF") {
		await msExport(s);
		return getState().msum.msg || "Done.";
	}
	const rows = msRows(s);
	if (!rows.length) return "Nobody matches these criteria, so there is nothing to export.";
	const name = `monthly-summary-attendance-${from}-to-${till}.pdf`;
	await sheetsPdf([{
		title: "Monthly Summary Attendance Report",
		sub: `${s.company || "All companies"} · ${from} to ${till}`,
		head: MS_COLS.map((c) => c[0]),
		rows: rows.map(msCells),
		note: MS_KEY,
	}], name);
	return `Downloaded ${name} · ${rows.length} people.`;
}

export default function MonthlySummary() {
	const s = useApp();
	const f = s.msum;
	const [from, till] = msRange(f);
	const rows = msRows(s);
	const reading = f.busy || s.ddaData.key !== `${from}|${till}|` || s.ddaData.state !== "ok";
	const everyone = scoped(s).slice().sort((a, b) => (a.employee_name || "").localeCompare(b.employee_name || ""));

	useEffect(() => { void msGenerate(false); }, [from, till]);

	return (
		<>
			<div className="legend">
				<b className="font-display">Monthly Summary Attendance Report</b>
				<span className={"cov " + (reading ? "part" : "live")}>{reading ? "Reading…" : `${fmt(rows.length)} people`}</span>
				<span>{from} to {till}{f.when ? <> — generated <b>{f.when}</b></> : " — not generated yet"}</span>
			</div>

			<div className="repform mt-[.7rem]">
				<div className="mbbar">
					<label className="mbf">
						<span>Department</span>
						<DeptPick people={everyone} value={f.dept} onChange={(v) => patch("msum", { dept: v, emp: "" })} />
					</label>
					<label className="mbf">
						<span>Particular Employee</span>
						<EmpPick people={everyone.filter((e) => inDept(e, f.dept))} value={f.emp} all="every employee"
							onChange={(v) => patch("msum", { emp: v })} />
					</label>
					<label className="mbf">
						<span>Employee Status</span>
						<select value={f.status} onChange={(e) => patch("msum", { status: e.target.value })}>
							{["Active", "Inactive", "Suspended", "Left"].map((v) => <option key={v}>{v}</option>)}
							<option value="">All</option>
						</select>
					</label>
					<label className="mbf">
						<span>Date Range:</span>
						<span className="ctl">
							<input type="date" value={from} onChange={(e) => patch("msum", { from: e.target.value })} />
							<span className="text-ink-2">to</span>
							<input type="date" aria-label="To date" value={till} onChange={(e) => patch("msum", { till: e.target.value })} />
						</span>
					</label>
					<label className="mbf">
						<span>&nbsp;</span>
						<span className="flex gap-[.5rem] items-center">
							<button className="btn tpl" onClick={() => void msExport(s)}>
								<i className="fico" aria-hidden="true">📊</i> Excel
							</button>
							<button className="btn ghost" title="Reload from the site" aria-label="Reload from the site"
								onClick={() => void msGenerate()}>↻</button>
							<button className="btn imp" disabled={f.busy} onClick={() => void msGenerate()}>
								{f.busy ? "Reading…" : "Generate"}
							</button>
						</span>
					</label>
				</div>
				{f.msg && <div className="mt-[.8rem]"><span className="muted">{f.msg}</span></div>}
				{f.err && <div className="mt-[.8rem]"><span className="muted">The site refused the report: {f.err}</span></div>}
			</div>

			{rows.length ? (
				<Scroll style={{ marginTop: ".7rem" }}>
					<table className="muster">
						<thead>
							<tr>{MS_COLS.map(([head]) => <th key={head}>{head}</th>)}</tr>
						</thead>
						<tbody>
							{rows.map((r) => (
								<tr key={r.emp.name}>
									{msCells(r).map((v, i) => (
										<td key={MS_COLS[i][0]} className={MONO.has(MS_COLS[i][0]) ? "mono" : undefined}>{v === "" ? "—" : v}</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</Scroll>
			) : (
				<div className="mt-[.7rem]">
					<Empty title="Nobody matches">No employee is left after these criteria, or nothing has been generated yet.</Empty>
				</div>
			)}
		</>
	);
}
