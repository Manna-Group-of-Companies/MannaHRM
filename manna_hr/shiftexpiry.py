"""HR's shifts stay as HR set them: hrms's daily expiry job is stopped.

hrms 16 runs `mark_expired_shift_assignments_as_inactive` daily: every
submitted Shift Assignment whose end date is two days past is set Inactive.
Everything that reads a dated shift reads only Active ones — hrms's own shift
lookup, the dashboard's month and its Employee Shift Report — so once a week of
nights ends, the week goes back to the person's default shift (day, at Manna
Rubber Products) everywhere it is drawn, and any day rebuilt afterwards (a late
punch, a correction) is built on the day shift. Read off the live site on
15 December 2026: at Manna Rubber Products alone, 77 assignments HR had made
since 25 November, switched off at 00:02 one night after another. The user's words were
that no shift is to change by itself.

It is `frappe.db.set_value`, so no hook of ours sees it and nothing records
who did it. That is also how `restore` tells hrms's switch from HR's: HR's
goes through the form and leaves a Version saying status went Inactive; hrms's
leaves none.

The site half is `shiftexpiry_site.py`. Stopping the job costs nothing hrms
needs: every query of its own that picks a shift filters on the dates as well
as the status.
"""

import json

JOB = "hrms.hr.doctype.shift_assignment.shift_assignment.mark_expired_shift_assignments_as_inactive"


def switched_off_by_hrms(row, versions):
	"""True when this Inactive assignment was switched off by the expiry job.

	`row` is a submitted Shift Assignment; `versions` is the `data` of every
	Version saved for it. The rota's own assignments (made by Administrator)
	are left out: they were its guesses, and HR has assigned every shift since."""
	if row.get("docstatus") != 1 or row.get("status") != "Inactive" or not row.get("end_date"):
		return False
	if row.get("owner") == "Administrator":
		return False
	for data in versions:
		try:
			changed = (json.loads(data) if isinstance(data, str) else data or {}).get("changed") or []
		except ValueError:
			# A Version we cannot read might be HR's: leave the row alone.
			return False
		if any(c and c[0] == "status" for c in changed):
			return False
	return True
