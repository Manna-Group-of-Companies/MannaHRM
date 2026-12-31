import { useState } from "react";

import { tidyDept } from "@/lib/format";
import { deptsOnce, inDept } from "@/lib/oncename";

/* ---------------------------------------------------------------------------
   Department, on every page that lists or finds people (HR, 31 December 2026).

   One control, so no two pages offer a different list or match it differently.
   It offers the departments the page's own people are in, each name once
   whichever company's record it is (lib/oncename.js), and a choice stays in the
   box when another company is picked in the top bar and has nobody in it.
   --------------------------------------------------------------------------- */

/** @param {{people: any[], value: string, onChange: (v: string) => void, id?: string, className?: string, label?: string}} props
    `people` is anything with a `department`. */
export default function DeptPick({ people, value, onChange, id, className, label = "Department" }) {
	return (
		<select id={id} className={className} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
			<option value="">All departments</option>
			{deptsOnce((people || []).map((e) => e?.department), value).map((d) => <option key={d} value={d}>{tidyDept(d)}</option>)}
		</select>
	);
}

/** The same, with its word beside it, for the toolbar over a report. */
export const DeptInline = (props) => (
	<label className="inline"><span>Department</span><DeptPick {...props} /></label>
);

/** A page's own Department choice: `has(e)` says whether a person is in it,
    `said(sub)` puts it in a file's heading, `box` goes to either control. */
export function useDept(people) {
	const [dept, setDept] = useState("");
	return {
		dept,
		has: (e) => inDept(e, dept),
		said: (sub) => withDept(sub, dept),
		box: { people, value: dept, onChange: setDept },
	};
}

/** A file's heading line, with the department it was narrowed to. A file is
    read long after the page is closed, and one department's must not pass for
    the whole company's. */
export const withDept = (sub, dept) => [sub, dept && tidyDept(dept)].filter(Boolean).join(" · ");
