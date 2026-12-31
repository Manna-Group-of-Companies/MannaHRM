import { useEffect, useState } from "react";

import { DeptInline, useDept } from "@/components/DeptPick";
import { set, useApp } from "@/store";
import { loadLeaveBalances } from "@/api/load";
import { onBooksDuring, scoped } from "@/lib/scope";
import { MONTHS, lastOfMonth, thisMonth } from "@/lib/format";
import { monthByPerson } from "@/lib/leavebalance";
import { LEAVE_TYPE_NAME } from "@/lib/monthlyleave";
import { Empty } from "@/components/ui";
import { Csv, Legend, Table, WHO } from "@/features/attendance/RangeReports";

/* Leave Report — one row a person for a month: what leave they had for it and
   what they took of it (asked for by HR, 30 December 2026).

   **Casual Leave, unless another type is picked**: that is the leave people
   have here, and a day of Leave Without Pay beside it would read as taken out
   of it.

   Leave Monthly Availed answers the same question a leave type at a time, for
   the people picked, with what is left. This is its figures per person, off
   the same read, for everybody the site has given leave to or who took some. */

/** Halves add up exactly; anything else the ledger holds is shown to two places. */
const days = (n) => (n == null ? "" : Number(n.toFixed(2)));

export const LEAVE_COLS = WHO.slice(0, 2).concat([
	["Available Leave", (r) => days(r.available), "num"],
	["Leave Taken", (r) => days(r.taken), "num"],
]);

/** Everybody on the books in the month who was given leave by its end, or took
    any in it, by name. The rest have no leave to report: somebody HR has not
    given Casual Leave has no days on the site, and none is made up here. */
export function leaveRowsFrom(s, ym, type = "") {
	const people = new Map(scoped(s).filter((e) => onBooksDuring(e, ym + "-01", lastOfMonth(ym))).map((e) => [e.name, e]));
	return [...monthByPerson(s.lvbLedger, s.lvbRows, ym, type)]
		.filter(([name, m]) => people.has(name) && (m.available != null || m.taken))
		.map(([name, m]) => ({ emp: people.get(name), ...m }))
		.sort((a, b) => (a.emp.employee_name || "").localeCompare(b.emp.employee_name || ""));
}

export default function LeaveReport() {
	const s = useApp();
	const [ym, setYm] = useState(thisMonth());
	const [type, setType] = useState(LEAVE_TYPE_NAME);
	useEffect(() => { void loadLeaveBalances(); }, []);

	const read = s.lvbState === "done";
	const dept = useDept(scoped(s));
	const rows = read ? leaveRowsFrom(s, ym, type).filter((r) => dept.has(r.emp)) : [];
	const types = [...new Set([LEAVE_TYPE_NAME, ...s.leaveTypes.map((t) => t.name)])];
	const title = `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

	return (
		<>
			<Legend ico="🌴" title="Leave Report" n={rows.length} extra={title} />
			<div className="embar">
				<label className="inline"><span>Month</span><input type="month" value={ym} onChange={(e) => setYm(e.target.value || thisMonth())} /></label>
				<label className="inline"><span>Leave Type</span>
					<select value={type} onChange={(e) => setType(e.target.value)}>
						{types.map((t) => <option key={t} value={t}>{t}</option>)}
						<option value="">All leave types</option>
					</select>
				</label>
				<DeptInline {...dept.box} />
				<button type="button" className="embtn" aria-label="Reload from the site" title="Reload from the site"
					onClick={() => { set({ lvbState: "" }); void loadLeaveBalances(); }}>↻</button>
				<span className="grow" />
				<Csv name="leave-report" cols={LEAVE_COLS} rows={rows} title="Leave Report" sub={dept.said(`${title} · ${type || "All leave types"}`)}
					note="Available Leave is before the leave taken in the month." />
			</div>
			{s.lvbState === "error" ? <div className="deerr" role="alert"><b>The leave could not be read: {s.lvbErr || "the site refused the request"}</b></div>
				: !read ? <div className="regload">Reading {title}…</div>
					: (
						<>
							{s.lvbLedger ? null : <div className="deerr" role="alert"><b>The leave balances could not be read, so Available Leave is blank</b></div>}
							{rows.length ? <Table cols={LEAVE_COLS} rows={rows} keyOf={(r) => r.emp.name} />
								: <Empty title="No leave given or taken in this month" />}
						</>
					)}
		</>
	);
}
