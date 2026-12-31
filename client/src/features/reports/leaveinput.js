import { useEffect } from "react";

import { loadLeaveList } from "@/api/leavelist";
import { useApp } from "@/store";

/* The leave reports' read (31 December 2026). They were built off the approval
   queue, which holds open applications only, so Leave Application History
   showed nobody whose leave had been approved or rejected.

   Read again each time a page opens: a decision made on Approvals a minute ago
   has to be on it. `ready` is the read being in, and `err` the site refusing
   it, because "no applications" and "not read" are opposite findings. */
export function useLeaveList(on) {
	const { lvAll } = useApp();
	useEffect(() => { if (on) void loadLeaveList({ fresh: true }); }, [on]);
	return {
		ready: !on || lvAll.state === "ok",
		err: on && lvAll.state === "error"
			? `The leave applications could not be read: ${lvAll.err || "the site refused the request"}` : "",
	};
}
