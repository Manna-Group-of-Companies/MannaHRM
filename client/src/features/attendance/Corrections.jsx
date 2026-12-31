import { useState } from "react";

import { useApp } from "@/store";
import RecordList from "@/features/records/RecordList";
import RecordFilters, { NO_FILTER } from "@/features/attendance/RecordFilters";
import { SegTabs } from "@/components/kit/ui";
import {
	CORRECTION, CORRECTION_MORE, STATUS_TABS, correctionFile, correctionSheets, inFilter, newestFirst,
} from "@/lib/correctionsheet";
import { sheetsXlsx } from "@/lib/export";
import { todayIso } from "@/lib/format";

/* Attendance → Attendance Regularization's records, with the filters and the
   Excel file HR asked for on 22 December 2026. The list, the form and every
   write are RecordList's own; this only says which rows and what file. */
export default function Corrections() {
	const s = useApp();
	const [f, setF] = useState(NO_FILTER);
	/* Apart from the rest, so that Clear leaves somebody on Pending there. */
	const [status, setStatus] = useState("");
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState("");

	/* The company picked in the top bar wins, as it does on every page. */
	const filter = { ...f, status, company: s.company || f.company };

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
				<RecordFilters s={s} all={all} f={f} setF={setF} err={err} />
				</>
			)} />
	);
}
