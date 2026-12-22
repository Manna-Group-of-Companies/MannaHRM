"""The site half of `hrshift.py`: HR's dated shift on every punch and Absent."""

import frappe
from frappe import _
from frappe.utils import add_days, get_datetime, getdate

from hrms.hr.doctype.attendance.attendance import DuplicateAttendanceError

from manna_hr import hrshift


class NotHrsShiftError(DuplicateAttendanceError):
	"""An Absent on a shift HR did not give for that date.

	A `DuplicateAttendanceError` for `freeze.FrozenMonthError`'s reason: it is
	what hrms's absent-marking steps over. Anything else ends the shift job
	for the whole group."""


def _assignments(employee, day):
	"""Active, submitted Shift Assignments within two days of `day`."""
	rows = frappe.get_all(
		"Shift Assignment",
		filters={
			"employee": employee, "docstatus": 1, "status": "Active",
			"start_date": ["<=", add_days(day, 2)],
		},
		fields=["name", "shift_type", "start_date", "end_date"],
		limit_page_length=0,
	)
	first = getdate(add_days(day, -2))
	return [a for a in rows if not a.end_date or getdate(a.end_date) >= first]


def _windows(names):
	out = {}
	for name in names:
		t = frappe.get_cached_value(
			"Shift Type", name,
			["start_time", "end_time", "begin_check_in_before_shift_start_time", "allow_check_out_after_shift_end_time"],
			as_dict=True,
		)
		if t and t.start_time is not None and t.end_time is not None:
			out[name] = (
				t.start_time, t.end_time,
				t.begin_check_in_before_shift_start_time, t.allow_check_out_after_shift_end_time,
			)
	return out


def _beside(employee, at, shift, start):
	"""Has this person an earlier punch standing on that same shift and day?"""
	return bool(frappe.db.exists("Employee Checkin", {
		"employee": employee, "shift": shift, "shift_start": start, "time": ["<", at], "skip_auto_attendance": 0,
	}))


def _details(employee, at, shift, start, beside=None):
	"""hrms's own details for the shift HR gave, or None to leave its choice."""
	from hrms.hr.doctype.shift_assignment.shift_assignment import get_shift_details

	if not shift or not start:
		return None
	rows = _assignments(employee, getdate(start))
	if not rows:
		return None
	at, start = get_datetime(at), get_datetime(start)
	if beside is None:
		beside = _beside(employee, at, shift, start)
	got = hrshift.settle(at, shift, start, rows, _windows({a.shift_type for a in rows}), beside)
	return get_shift_details(got[0], got[1]) if got else None


def timings(employee, at, standing=()):
	"""What hrms says a punch's shift is, corrected to HR's.

	`standing` holds the (shift, start) this person's earlier punches come to in
	the same rebuild: what the site has stored for them is what is being redone."""
	from hrms.hr.doctype.shift_assignment.shift_assignment import get_actual_start_end_datetime_of_shift

	found = get_actual_start_end_datetime_of_shift(employee, get_datetime(at), True)
	if not found:
		return found
	chosen = (found.shift_type.name, found.start_datetime)
	return _details(employee, at, *chosen, beside=chosen in standing) or found


def keep(doc, method=None):
	"""Employee Checkin · validate, after hrms's own has chosen the shift.

	**Never holds up the punch**: one that cannot be settled keeps hrms's shift."""
	try:
		if not doc.employee or doc.get("attendance") or doc.get("offshift"):
			return
		d = _details(doc.employee, doc.time, doc.get("shift"), doc.get("shift_start"))
		if not d:
			return
		doc.shift = d.shift_type.name
		doc.shift_start, doc.shift_end = d.start_datetime, d.end_datetime
		doc.shift_actual_start, doc.shift_actual_end = d.actual_start, d.actual_end
		doc.overtime_type = d.overtime_type or None
	except Exception:
		frappe.log_error(title="HR's shift not kept for {0} at {1}".format(doc.employee, doc.time))


def guard_absent(doc, method=None):
	"""Attendance · validate. No new Absent on a shift HR did not give that date."""
	if not doc.is_new() or doc.status != "Absent" or not doc.get("shift") or not doc.attendance_date:
		return
	if hrshift.foreign_absent(doc.status, doc.shift, doc.attendance_date, _assignments(doc.employee, getdate(doc.attendance_date))):
		frappe.throw(
			_("{0} is on another shift on {1}, so is not marked Absent on {2}.").format(
				doc.get("employee_name") or doc.employee, doc.attendance_date, doc.shift
			),
			exc=NotHrsShiftError,
			title=_("Not the shift HR gave"),
		)
