import { useState } from "react";

import { useApp } from "@/store";
import { fmt, isoAgo, todayIso } from "@/lib/format";
import { isHidden } from "@/data/sections";
import { Scroll } from "@/components/ui";
import ExportButtons from "@/components/ExportButtons";
import Link from "@/routes/Link";
import { useDayInput } from "@/features/attendance/dayinput";
import { useLeaveList } from "@/features/reports/leaveinput";
import { REPORTS, askText, reportInput, specSheet } from "@/data/reports";
import { FACTOHR_MENU } from "@/data/factohr";

/* ---------------------------------------------------------------------------
   Every report, on one page, and every one of them as an Excel or a PDF.

   Asked for on 24 September 2026: one place to download reports from, rather
   than a tab in each of three modules. The spec reports are built right
   here, off `data/reports.js` — the same `build` and the same `cols` their own
   pages use, so a report downloaded from here and one downloaded from its tab
   are the same file. "All" is one workbook with a sheet per report, or one PDF
   with a page run per report.

   **The rest are linked, not built.** In Out, Daily Detail, Monthly, OT,
   Weekly, Absent, Leave Balance and Leave Monthly Availed each read their own
   range from the site when they are opened; building them here would be a
   second copy of that read, and two copies of a read are two chances for one report to show two
   numbers. They carry their own Excel and PDF buttons.

   **Every report of Factor HR's that opens a page here** (asked for 25 Sep
   2026). The second table is derived from `data/factohr.js` rather than kept by
   hand, so a report built later appears in it by itself. A third table listed
   the ones not built yet; it was taken off the same day, asked for by IT —
   those are still on each module's All tab, which is where the comparison with
   Factor HR lives. A report whose module or page is hidden is left off both,
   for the reason below.
   --------------------------------------------------------------------------- */

/* Absent's and MSP's tabs are the range reports in features/attendance/RangeReports, which
   read the days they are asked about; the specs behind these addresses read
   today's punches whatever date was picked, and are not offered here for that
   reason. */
const REPLACED = new Set(["attendance/absent", "attendance/msp"]);

const SECTION_LABEL = {
	dashboard: "Dashboard", onboard: "On Board", employees: "Employees", attendance: "Attendance",
	leave: "Leave", payroll: "Payroll", loans: "Loans",
};
const ASKS = { day: "One day", month: "One month", window: "Date range", status: "Status", "": "Everyone, now" };

/** Factor HR's Reports menu, in their order: [section, kind, group, title, description, here]. */
const THEIRS = FACTOHR_MENU.filter((r) => r[1] === "Reports");

/** Reports of ours with no item on their menu: [section, subtab, title]. */
const OURS = [
	["attendance", "weekly", "Weekly Report"],
	["attendance", "app", "App Punches"],
];

/** What each page that reads its own range downloads as. A page not listed
    here says "On the page" rather than a format nobody checked. */
const DOWNLOADS = {
	"attendance/inout": "Excel · PDF · Word",
	"attendance/daily": "Excel · PDF · Word",
	"attendance/monthly": "Excel",
	"attendance/summary": "Excel",
	"attendance/absent": "CSV · Excel · PDF",
	"attendance/late": "CSV · Excel · PDF",
	"attendance/msp": "CSV · Excel · PDF",
	"attendance/ot": "CSV · Excel · PDF",
	"attendance/weekly": "CSV · Excel · PDF",
	"attendance/app": "CSV · Excel",
	"attendance/statutory": "Excel",
	"attendance/overview": "A queue, not a file",
	"dashboard/approvals": "A queue, not a file",
	"employees/ctc": "CSV",
	"leave/balances": "Excel · PDF · Word",
	"leave/monthly": "Excel · PDF",
};

/** The second table, worked out once per render from what is visible.
    `specs` are the reports built on this page; a report of theirs with no page
    here is not on this page at all. */
export function reportTables(specs) {
	const onThisPage = new Set(specs.map((r) => r.section + "/" + r.id));
	const seen = new Set();
	const elsewhere = [];
	for (const [section, , , title, , here] of THEIRS) {
		if (isHidden(section) || !here) continue;
		const key = here.join("/");
		if (isHidden(here[0], here[1]) || onThisPage.has(key) || seen.has(key)) continue;
		seen.add(key);
		elsewhere.push({ section: here[0], subtab: here[1], module: section, title });
	}
	for (const [section, subtab, title] of OURS) {
		const key = section + "/" + subtab;
		if (isHidden(section, subtab) || seen.has(key)) continue;
		seen.add(key);
		elsewhere.push({ section, subtab, module: section, title });
	}
	return { elsewhere };
}

export default function ReportsHub() {
	const s = useApp();
	const [ask, setAsk] = useState({
		day: todayIso(),
		month: todayIso().slice(5, 7),
		from: isoAgo(30),
		to: todayIso(),
	});
	const on = (k) => (e) => setAsk({ ...ask, [k]: e.target.value });

	/* A report whose own tab is hidden is left off here too — hiding a page and
	   then offering its download one module over is not hiding it. */
	const specs = REPORTS.filter((r) => !isHidden(r.section, r.id) && !REPLACED.has(r.section + "/" + r.id));
	const { elsewhere } = reportTables(specs);
	const day = useDayInput(specs.some((r) => r.punches) ? ask.day : "");
	const leave = useLeaveList(specs.some((r) => r.section === "leave"));
	const built = specs.map((spec) => {
		const read = spec.punches ? day : spec.section === "leave" ? leave : null;
		const waiting = Boolean(read) && (!read.ready || Boolean(read.err));
		return { spec, waiting, rows: waiting ? [] : spec.build(spec.punches ? day.input : reportInput(s, spec.section), ask) };
	});
	const sheet = (b) => specSheet(b.spec, b.rows, askText(b.spec, ask, s.company));
	const open = built.length + elsewhere.length;

	return (
		<>
			<div className="legend">
				<b className="font-display">📑 Reports</b>
				<span>{open} reports</span>
				{s.company ? <span>{s.company}</span> : <span>All companies</span>}
			</div>

			<div className="embar">
				<label className="inline">
					<span>Date</span>
					<input type="date" value={ask.day} onChange={on("day")} />
				</label>
				<label className="inline">
					<span>From</span>
					<input type="date" value={ask.from} onChange={on("from")} />
				</label>
				<label className="inline">
					<span>To</span>
					<input type="date" value={ask.to} onChange={on("to")} />
				</label>
				<span className="grow" />
				<ExportButtons name="manna-hr-reports" label="Download all — " disabled={!built.length || built.some((b) => b.waiting)}
					sheets={() => built.map(sheet)} />
			</div>

			{[day.err, leave.err].filter(Boolean).map((e) => <div className="deerr" role="alert" key={e}><b>{e}</b></div>)}

			<Scroll>
				<table>
					<thead>
						<tr>
							<th>Report</th>
							<th>Module</th>
							<th>Asks for</th>
							<th className="num">Rows</th>
							<th>Download</th>
						</tr>
					</thead>
					<tbody>
						{built.map((b) => (
							<tr key={b.spec.section + "/" + b.spec.id}>
								<td>
									<Link section={b.spec.section} subtab={b.spec.id}>{b.spec.title}</Link>
								</td>
								<td className="muted">{SECTION_LABEL[b.spec.section] || b.spec.section}</td>
								<td className="muted">
									{ASKS[b.spec.ask] || b.spec.ask}
								</td>
								<td className="num">{b.waiting ? "…" : fmt(b.rows.length)}</td>
								<td>
									<span className="inline-flex flex-wrap gap-[.4rem]">
										<ExportButtons name={b.spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")} disabled={b.waiting}
											sheets={() => [sheet(b)]} />
									</span>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</Scroll>

			<h4 className="ddasection">Reports with their own date range · {elsewhere.length}</h4>
			<Scroll>
				<table>
					<thead>
						<tr>
							<th>Report</th>
							<th>Module</th>
							<th>Downloads as</th>
						</tr>
					</thead>
					<tbody>
						{elsewhere.map((r) => (
							<tr key={r.section + "/" + r.subtab}>
								<td><Link section={r.section} subtab={r.subtab}>{r.title} →</Link></td>
								<td className="muted">{SECTION_LABEL[r.module] || r.module}</td>
								<td className="muted">{DOWNLOADS[r.section + "/" + r.subtab] || "On the page"}</td>
							</tr>
						))}
					</tbody>
				</table>
			</Scroll>

		</>
	);
}
