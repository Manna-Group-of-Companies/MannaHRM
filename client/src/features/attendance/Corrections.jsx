import { useState } from "react";

import { useApp } from "@/store";
import DeptPick from "@/components/DeptPick";
import EmpPick from "@/components/EmpPick";
import RecordList from "@/features/records/RecordList";
import { SegTabs } from "@/components/kit/ui";
import {
	CORRECTION, CORRECTION_MORE, STATUS_TABS, companyOf, correctionFile, correctionSheets, inFilter, newestFirst,
} from "@/lib/correctionsheet";
import { sheetsXlsx } from "@/lib/export";
import { todayIso } from "@/lib/format";
import { inDept } from "@/lib/oncename";
import { scoped } from "@/lib/scope";

const NONE = { from: "", to: "", company: "", dept: "", employee: "" };

/* Attendance → Attendance Regularization's records, with the filters and the
   Excel file HR asked for on 22 December 2026. The list, the form and every
   write are RecordList's own; this only says which rows and what file. */
export default function Corrections() {
	const s = useApp();
	const [f, setF] = useState(NONE);
	/* Apart from the rest, so that Clear leaves somebody on Pending there. */
	const [status, setStatus] = useState("");
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState("");

	/* The company picked in the top bar wins, as it does on every page. */
	const filter = { ...f, status, company: s.company || f.company };
	const people = scoped(s).filter((e) => !filter.company || e.company === filter.company);
	const put = (k) => (e) => setF({ ...f, [k]: e.target.value });

	async function excel(rows) {
		setBusy(true);
		setErr("");
		try {
			await sheetsXlsx(correctionSheets(rows, filter, s.byName), correctionFile(filter, todayIso()));
		} catch (e) {
			setErr(`Could not build the Excel file: ${e?.message || e}`);
		}
		setBusy(false);
	}

	const set = Object.values(f).some(Boolean);
	return (
		<RecordList doctype={CORRECTION} title="Attendance Regularization" more={CORRECTION_MORE}
			keep={(r) => inFilter(r, filter, s.byName)} sort={newestFirst} pagedBy={JSON.stringify(filter)}
			tools={(rows) => (
				<button type="button" className="embtn" disabled={busy || !rows.length} onClick={() => void excel(rows)}>
					{busy ? "Preparing…" : "Excel"}
				</button>
			)}
			filters={(all) => (
				<>
				<div>
					<SegTabs label="Status" tabs={STATUS_TABS} value={status} onChange={setStatus}
						count={(v) => all.filter((r) => inFilter(r, { ...filter, status: v }, s.byName)).length} />
				</div>
				<div className="embar">
					<label className="inline"><span>From</span>
						<input type="date" value={f.from} max={f.to || undefined} onChange={put("from")} />
					</label>
					<label className="inline"><span>To</span>
						<input type="date" value={f.to} min={f.from || undefined} onChange={put("to")} />
					</label>
					{s.company ? null : (
						<select aria-label="Company" value={f.company}
							/* The person picked may not be in the company picked next. */
							onChange={(e) => setF({ ...f, company: e.target.value, employee: "" })}>
							<option value="">All companies</option>
							{[...new Set(all.map((r) => companyOf(r, s.byName)).filter(Boolean))].sort()
								.map((c) => <option key={c} value={c}>{c}</option>)}
						</select>
					)}
					{/* The person picked may not be in the department picked next. */}
					<DeptPick people={people} value={f.dept} onChange={(dept) => setF({ ...f, dept, employee: "" })} />
					<EmpPick people={people.filter((e) => inDept(e, f.dept))} value={f.employee} all="All employees" onChange={(employee) => setF({ ...f, employee })} />
					{set ? (
						<button type="button" className="embtn" onClick={() => setF(NONE)}>Clear</button>
					) : null}
					{err ? <span className="k-err" role="alert">{err}</span> : null}
				</div>
				</>
			)} />
	);
}
