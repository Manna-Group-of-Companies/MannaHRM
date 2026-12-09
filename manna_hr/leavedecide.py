"""Deciding a leave on a day attendance already marks Present (HR, 9 December 2026).

hrms refuses any save of a Leave Application whose days already carry a
submitted Present (or Work From Home) Attendance — "Attendance for employee …
is already marked for the following dates". It runs in `validate`, so it
refuses the approver's Reject as well as their Approve, and the application
sits Open for good. JIJU KRISHNAN's half day of 8 December 2026 was the one
found: he worked the morning, the day was marked Present, and nobody could
decide his leave.

The rule here:

* **Reject** is never stopped by it. A rejection books no leave and touches no
  attendance, so a marked day is no reason to keep it open.
* **Approve** is let through for the HR office's login (and Administrator):
  "every leave, everything, hr@ approves" (HR, 9 December 2026). hrms's own
  `update_attendance` then turns the Present row into Half Day or On Leave
  with the leave on it — the same thing it does to an Absent row.
* Everybody else still meets hrms's refusal on an approval.

Only at the decision: the applicant's own draft keeps hrms's check, so an
employee is still told when they ask for leave on a day they worked.

Pure — `leavedecide_site` is the part that touches frappe.
"""

#: Logins that approve leave over a day already marked Present. Lower case.
DECIDES_OVER_MARKED_DAYS = frozenset({"hr@mannarubber.com", "administrator"})

APPROVED = "Approved"
REJECTED = "Rejected"


def skips_marked_day_check(user, docstatus, status):
	"""Whether hrms's already-marked check stays out of this save.

	`docstatus` is the document's as it is being saved: 1 is the submit that
	decides it. A draft (0) always keeps the check.
	"""
	if int(docstatus or 0) != 1:
		return False
	if status == REJECTED:
		return True
	if status == APPROVED:
		return str(user or "").strip().lower() in DECIDES_OVER_MARKED_DAYS
	return False
