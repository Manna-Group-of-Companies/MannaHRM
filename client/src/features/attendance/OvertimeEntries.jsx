import { useState } from "react";

import { useApp } from "@/store";
import RecordList from "@/features/records/RecordList";
import RecordFilters, { NO_FILTER } from "@/features/attendance/RecordFilters";
import { inRecord, newestBy } from "@/lib/recordfilter";

const newestFirst = newestBy("ot_date");

/* Attendance → Overtime Entries, with Attendance Regularization's filters and a
   page at a time (HR, 31 December 2026). The list, the form and every write are
   RecordList's own. */
export default function OvertimeEntries() {
	const s = useApp();
	const [f, setF] = useState(NO_FILTER);
	/* The company picked in the top bar wins, as it does on every page. */
	const filter = { ...f, company: s.company || f.company };
	return (
		<RecordList doctype="Employee Overtime" title="Overtime Entries" more={["company"]}
			keep={(r) => inRecord(r, filter, s.byName, "ot_date")} sort={newestFirst} pagedBy={JSON.stringify(filter)}
			filters={(all) => <RecordFilters s={s} all={all} f={f} setF={setF} />} />
	);
}
