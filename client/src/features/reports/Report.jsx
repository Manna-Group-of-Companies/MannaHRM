import { useState } from "react";

import { DeptInline, useDept } from "@/components/DeptPick";
import { useApp } from "@/store";
import { scoped } from "@/lib/scope";
import { download, toCsv } from "@/lib/csv";
import { dmy, isoAgo, todayIso } from "@/lib/format";
import { Empty, Scroll } from "@/components/ui";
import { LocCell } from "@/components/PunchMap";
import { Pager, Pill } from "@/components/kit/ui";
import { useDayInput } from "@/features/attendance/dayinput";
import { useLeaveList } from "@/features/reports/leaveinput";
import ExportButtons from "@/components/ExportButtons";
import { LEAVE_STATUS_PICK, askText, daysBetween, deptInput, reportFor, reportInput, specSheet } from "@/data/reports";

/* ---------------------------------------------------------------------------
   One page for fifteen of Factor HR's reports.

   The spec is in `data/reports.js` and the arithmetic is in `lib/reports.js`;
   what is here is the chrome — the control that asks for a day, a month or a
   window, the table, the count, and the Export.

   **One page rather than fifteen, deliberately.** Fifteen hand-built report
   screens drift until the same column heading means two things on two of them,
   and the whole value of these is that they can be read against each other and
   against Factor HR's. It is the same argument as `ModuleAll`.

   Three things every report here does, because each was a real mistake
   somewhere before:

   - **The table and the CSV read one column list.** Two lists are two chances
     for the export to disagree with what somebody read off the screen, and the
     export is the copy that gets argued over in a meeting.
   - **The CSV writes "" where the screen writes a dash.** A dash is a thing a
     reader needs and a thing a data file must not have.
   - **The note is drawn under every report, not behind a help icon.** Each of
     these has an edge it cannot see, and a reader who has to go looking for
     that has already quoted the number.
   --------------------------------------------------------------------------- */

/** How many rows a paged report draws at once: ten, asked for by HR, unless
    more are picked. */
const PER = [10, 25, 50, 100];

export default function Report({ section, id }) {
	const s = useApp();
	const spec = reportFor(section, id);

	/* Their reports open on today, this month, or the last thirty days — never
	   empty and waiting to be told. A report that draws nothing until somebody
	   fills a form in reads as broken on the first visit, and the commonest
	   answer is the one already typed in. */
	const [ask, setAsk] = useState({
		day: todayIso(),
		month: todayIso().slice(5, 7),
		from: isoAgo(30),
		to: todayIso(),
		status: "",
	});
	const [per, setPer] = useState(PER[0]);
	const [turned, setTurned] = useState({ of: "", page: 1 });

	const punched = Boolean(spec?.punches);
	const day = useDayInput(punched ? ask.day : "");
	const leave = useLeaveList(section === "leave");
	const dept = useDept(scoped(s));

	if (!spec) return <Empty title="No such report">Nothing is registered at this address.</Empty>;

	const err = day.err || leave.err;
	const waiting = (punched && !day.ready) || !leave.ready || Boolean(err);
	const rows = waiting ? [] : spec.build(deptInput(punched ? day.input : reportInput(s, section), dept.dept, s.byName), ask);

	/* The page turned to is of one list: another status, department, company or page size is
	   another list, and starts at its first page. */
	const list = `${ask.status}|${dept.dept}|${s.company}|${per}`;
	const page = Math.min(turned.of === list ? turned.page : 1, Math.max(1, Math.ceil(rows.length / per)));
	const shown = spec.paged ? rows.slice((page - 1) * per, page * per) : rows;

	const csv = () => download(
		`${spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayIso()}.csv`,
		toCsv(spec.cols.map((c) => c[1]), specSheet(spec, rows, "").rows),
	);

	return (
		<>
			<div className="legend">
				<b className="font-display">{spec.title}</b>
				<span>{waiting ? "…" : `${rows.length} ${rows.length === 1 ? "row" : "rows"}`}</span>
			</div>

			<div className="embar">
				<Ask spec={spec} ask={ask} setAsk={setAsk} />
				<DeptInline {...dept.box} />
				{spec.paged ? (
					<label className="inline">
						<span>Rows per page</span>
						<select value={per} onChange={(e) => setPer(Number(e.target.value))}>
							{PER.map((n) => <option key={n} value={n}>{n}</option>)}
						</select>
					</label>
				) : null}
				<span className="grow" />
				<button type="button" className="embtn" onClick={csv} disabled={rows.length === 0}>
					Export CSV
				</button>
				<ExportButtons name={spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")} disabled={rows.length === 0}
					sheets={() => [specSheet(spec, rows, dept.said(askText(spec, ask, s.company)))]} />
			</div>

			{waiting ? (
				err ? <div className="deerr" role="alert"><b>{err}</b></div>
					: !punched ? <div className="regload">Reading the leave applications…</div>
					: ask.day ? <div className="regload">Reading {dmy(ask.day)}…</div> : <Empty title="Pick a date" />
			) : rows.length === 0 ? (
				/* The title says what an empty result *means* here, because it is never
				   the same thing twice: nobody joined this month, and no punch has
				   reached the site today, are different problems. */
				<Empty title={spec.empty} />
			) : (
				<>
					<Scroll>
						<table>
							<thead>
								<tr>
									{spec.cols.map(([head, key, cls]) => (
										<th key={key} className={cls === "num" ? "num" : undefined}>{head}</th>
									))}
								</tr>
							</thead>
							<tbody>
								{shown.map((r, i) => (
									<tr key={(r.name || r.employee || "") + ":" + (r.on || r.from_date || r.month || i)}>
										{spec.cols.map(([, key, cls, val, punch]) => {
											const v = val(r);
											return (
												<td key={key} className={cls || undefined}>
													{punch ? <LocCell r={punch(r)} e={r} />
														: key === "status" && v ? <Pill status={v}>{v}</Pill>
														: v === "" || v == null ? <span className="text-ink-3">—</span> : v}
												</td>
											);
										})}
									</tr>
								))}
							</tbody>
						</table>
					</Scroll>
					{spec.paged ? <Pager total={rows.length} page={page} per={per} onPage={(n) => setTurned({ of: list, page: n })} /> : null}
				</>
			)}
		</>
	);
}

/** The one control this report needs, and nothing else.

    A day, a month, a window, a status, or nothing. Their reports carry a filter panel of
    a dozen controls on every screen and most of them do nothing on most
    reports; drawing only the one that changes the answer is the one place this
    deliberately does not copy them. */
function Ask({ spec, ask, setAsk }) {
	const on = (k) => (e) => setAsk({ ...ask, [k]: e.target.value });

	if (spec.ask === "day") {
		return (
			<label className="inline">
				<span>Date</span>
				<input type="date" value={ask.day} onChange={on("day")} />
			</label>
		);
	}
	if (spec.ask === "month") {
		return (
			<label className="inline">
				<span>Month</span>
				<select value={ask.month} onChange={on("month")}>
					{["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map((m, i) => (
						<option key={m} value={m}>
							{["January", "February", "March", "April", "May", "June", "July", "August",
								"September", "October", "November", "December"][i]}
						</option>
					))}
				</select>
			</label>
		);
	}
	if (spec.ask === "status") {
		return (
			<label className="inline">
				<span>Status</span>
				<select value={ask.status} onChange={on("status")}>
					{LEAVE_STATUS_PICK.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
				</select>
			</label>
		);
	}
	if (spec.ask === "window") {
		/* The cap is drawn rather than enforced silently. A window longer than
		   `daysBetween` will walk returns a short report, and a report that is
		   quietly short is worse than one that says why. */
		const days = daysBetween(ask.from, ask.to);
		const capped = ask.from && ask.to && ask.to >= ask.from && days.length === 62;
		return (
			<>
				<label className="inline">
					<span>From</span>
					<input type="date" value={ask.from} onChange={on("from")} />
				</label>
				<label className="inline">
					<span>To</span>
					<input type="date" value={ask.to} onChange={on("to")} />
				</label>
				{capped ? <span className="text-fine text-bad">first 62 days only</span> : null}
			</>
		);
	}
	return null;
}
