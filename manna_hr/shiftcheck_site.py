"""The site half of `shiftcheck.py`: HR is told each morning whose punches do
not match their shift."""

import frappe
from frappe.utils import add_days, get_datetime, now_datetime, today

from manna_hr import permissions, shiftcheck


def find(now=None):
	"""Active people with a day in the last `SHOWN_DAYS` worked the other side of
	the clock from their shift, by company and code. Each carries its `days`."""
	now = get_datetime(now) if now else now_datetime()
	since = add_days(today(), -shiftcheck.SHOWN_DAYS)
	read_from = get_datetime(add_days(since, -shiftcheck.READ_BEFORE))

	people = frappe.get_all(
		"Employee", filters={"status": "Active"},
		fields=["name", "employee_name", "employee_number", "company", "default_shift"], limit_page_length=0,
	)
	times, dated = {}, {}
	# A punch HR set aside is not one they worked.
	for p in frappe.get_all(
		"Employee Checkin",
		filters=[["time", ">=", read_from], ["time", "<=", now], ["skip_auto_attendance", "=", 0]],
		fields=["employee", "time"], limit_page_length=0,
	):
		times.setdefault(p.employee, []).append(p.time)
	for a in frappe.get_all(
		"Shift Assignment", filters={"docstatus": 1, "status": "Active", "start_date": ["<=", today()]},
		fields=["employee", "shift_type", "start_date", "end_date"], limit_page_length=0,
	):
		dated.setdefault(a.employee, []).append(a)
	windows = {
		s.name: (s.start_time, s.end_time)
		for s in frappe.get_all("Shift Type", fields=["name", "start_time", "end_time"], limit_page_length=0)
	}

	out = []
	for e in people:
		days = shiftcheck.mismatches(
			times.get(e.name, ()), read_from, now, dated.get(e.name), e.default_shift, windows, since=since,
		)
		if days:
			out.append(dict(e, days=days))
	return sorted(out, key=lambda p: (str(p["company"] or ""), str(p["employee_number"] or p["name"])))


def _companies(user):
	"""The companies this login is locked to, or an empty set for every one."""
	from frappe.permissions import get_user_permissions

	return permissions.companies_from((get_user_permissions(user) or {}).get("Company"), "Employee")


def warn():
	"""Daily. One notification to each HR login, naming only the people whose
	company it may see."""
	from manna_hr.adms_site import hr_users

	who = find()
	if not who:
		return
	for user in hr_users():
		locked = _companies(user)
		mine = [p for p in who if not locked or p["company"] in locked]
		if not mine:
			continue
		frappe.get_doc({
			"doctype": "Notification Log",
			"for_user": user,
			"type": "Alert",
			"subject": shiftcheck.subject(mine),
			"document_type": "Employee",
			"document_name": mine[0]["name"],
		}).insert(ignore_permissions=True)
	frappe.db.commit()
