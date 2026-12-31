/* ---------------------------------------------------------------------------
   Every Leave Application this login may read, whatever its status and however
   old: Leave Application History, and Team Time Off's Pending, Approved,
   Declined and All tabs and its calendar.

   The first load already holds the open ones (`approvals.leave`), and that
   list stays the queue: deciding goes through features/approvals/decideLeave,
   which reads it back. This read is the rest, asked for when a page opens and
   again after a decision.

   No employee, company or status is asked for. Whose applications come back is
   the site's answer — its Company lock — and never a filter kept here.
   --------------------------------------------------------------------------- */

import { listAll } from "@/api/client";
import { getState, set } from "@/store";

const FIELDS_MIN = ["name", "employee", "employee_name", "company", "leave_type", "from_date", "to_date",
	"half_day", "total_leave_days", "posting_date", "status", "docstatus"];
const FIELDS = FIELDS_MIN.concat(["leave_balance", "leave_approver", "leave_approver_name", "description",
	"modified", "modified_by"]);

export async function loadLeaveList({ fresh = false } = {}) {
	const cur = getState().lvAll;
	if (!fresh && (cur.state === "loading" || cur.state === "ok")) return;
	set({ lvAll: { state: "loading", rows: cur.rows || [] } });
	try {
		/* Once more with only the columns the lists need: the site has answered
		   the wide list with a bare 500 before — see loadLeaveFor. */
		const rows = await listAll("Leave Application", FIELDS, null, 500)
			.catch(() => listAll("Leave Application", FIELDS_MIN, null, 500));
		set({ lvAll: { state: "ok", rows } });
	} catch (err) {
		set({ lvAll: { state: "error", rows: [], err: String(err.message || err).slice(0, 220) } });
	}
}
