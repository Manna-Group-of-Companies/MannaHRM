import { api } from "@/api/client";
import { LEAVE_TYPE_NAME } from "@/lib/monthlyleave";

/* The balance an approval card shows, asked of the site (1 December 2026).

   Not the application's own `leave_balance`: hrms leaves that at 0 on a draft,
   so every Open card read "Balance 0", even for somebody with a day left, and
   HR was deciding leave against a number that was never measured. This is the
   call hrms's own validation makes — the whole allocation period, for
   consumption — so the card says what the site will measure the approval by.

   A Leave Without Pay card shows the Casual Leave left instead. LWP has no
   balance, and the question an approver has in front of a day without pay is
   whether there was paid leave to give instead — the fleet relay splits a
   short request into exactly that pair. A Casual Leave card marks its number
   "CL" and an unpaid one does not (HR, 1 December 2026). */

export const LWP = "Leave Without Pay";

/** What the card asks about for a leave of `leaveType`: its own balance, or Casual Leave's for an unpaid one. */
export const balanceType = (leaveType) => (leaveType === LWP ? LEAVE_TYPE_NAME : leaveType);

const asked = new Map();

/** The balance of `leaveType` for `employee` on `day`, or null when the site
    will not say — the card then draws a dash rather than a zero that reads as
    a fact. Asked once per employee, type and day for the life of the page. */
export function balanceOn(employee, leaveType, day) {
	const key = `${employee}|${leaveType}|${day}`;
	if (!asked.has(key)) {
		asked.set(key, api("/api/method/hrms.hr.doctype.leave_application.leave_application.get_leave_balance_on", {
			employee, leave_type: leaveType, date: day, to_date: day,
			consider_all_leaves_in_the_allocation_period: 1, for_consumption: 1,
		}).then((r) => {
			const m = r?.message;
			const n = Number(m && typeof m === "object" ? m.leave_balance_for_consumption : m);
			return Number.isFinite(n) ? n : null;
		}).catch(() => {
			asked.delete(key); // a refused read is asked again next time the card draws
			return null;
		}));
	}
	return asked.get(key);
}

/** For tests: forget every answer. */
export const forgetBalances = () => asked.clear();
