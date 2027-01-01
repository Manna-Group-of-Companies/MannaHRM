"""A Sunday worked is overtime from Time In to Time Out, pending until HR approves it
(HR, 28 December 2026): the site's half, `attpolicy_site` and Employee Overtime.

The minutes are `attpolicy.week_off_minutes`, argued about in
shared/fixtures/week_off_ot.json. A stand-in for `frappe` here, because what
matters is which day is a week off, and what row the day leaves for HR.
"""

import importlib
import sys
import types
from datetime import date

import pytest

SUNDAY, TUESDAY = "2026-12-27", "2026-12-29"
MODULES = ("attpolicy_site", "manna_hr.doctype.employee_overtime.employee_overtime")


class Refused(Exception):
	pass


class Row(dict):
	__getattr__ = dict.get

	def __setattr__(self, k, v):
		self[k] = v


class Site:
	"""One Employee Overtime table and one holiday list."""

	def __init__(self):
		self.holidays = {}  # date -> weekly_off
		self.row = None  # the day's Employee Overtime row, if any
		self.inserted = []
		self.written = []

	def is_holiday(self, employee, on, raise_exception=True, only_non_weekly=False):
		weekly = self.holidays.get(str(on))
		return weekly is not None and not (only_non_weekly and weekly)


@pytest.fixture
def site(monkeypatch):
	s = Site()
	fr = types.ModuleType("frappe")
	fr._ = lambda t: t
	fr.ValidationError = Exception
	fr.session = types.SimpleNamespace(user="hr@example.invalid")
	fr.whitelist = lambda *a, **k: (lambda f: f)
	fr.db = types.SimpleNamespace(
		get_value=lambda dt, where, fields, **k: s.row,
		set_value=lambda dt, name, field, value=None, **k: s.written.append((name, field, value)),
	)

	def get_doc(d):
		return types.SimpleNamespace(insert=lambda **k: s.inserted.append(d))

	def throw(msg, *a, **k):
		raise Refused(msg)

	fr.get_doc, fr.throw = get_doc, throw

	utils = types.ModuleType("frappe.utils")
	utils.getdate = lambda v=None: v if type(v) is date else date.fromisoformat(str(v)[:10])
	utils.flt = lambda v, *a: float(v or 0)
	for n in ("add_days", "get_first_day", "get_last_day", "nowdate"):
		setattr(utils, n, lambda *a: a[0] if a else None)
	model, document = types.ModuleType("frappe.model"), types.ModuleType("frappe.model.document")
	document.Document = Row
	mods = {"frappe": fr, "frappe.utils": utils, "frappe.model": model, "frappe.model.document": document}
	path = "erpnext.setup.doctype.employee.employee"
	for i in range(1, path.count(".") + 2):
		mods[".".join(path.split(".")[:i])] = types.ModuleType(path)
	mods[path].is_holiday = s.is_holiday
	import manna_hr
	# The month freeze needs hrms, and nothing here asks it anything.
	freeze = mods["manna_hr.freeze"] = types.ModuleType("manna_hr.freeze")
	monkeypatch.setattr(manna_hr, "freeze", freeze, raising=False)
	for name, mod in mods.items():
		monkeypatch.setitem(sys.modules, name, mod)

	def forget():
		for m in MODULES:
			sys.modules.pop("manna_hr." + m, None)
		if hasattr(manna_hr, "attpolicy_site"):
			del manna_hr.attpolicy_site

	forget()
	s.policy = importlib.import_module("manna_hr.attpolicy_site")
	s.controller = importlib.import_module("manna_hr." + MODULES[1]).EmployeeOvertime
	yield s
	forget()


def test_a_sunday_is_the_week_off_with_no_holiday_list_at_all(site):
	assert site.policy.is_week_off("E1", SUNDAY)
	assert not site.policy.is_week_off("E1", TUESDAY)


def test_a_weekly_off_on_the_list_counts_and_a_festival_does_not(site):
	site.holidays = {TUESDAY: 1, "2026-12-25": 0}
	assert site.policy.is_week_off("E1", TUESDAY)
	assert not site.policy.is_week_off("E1", "2026-12-25")


def _submitted(minutes, policy=None):
	return Row(employee="E1", attendance_date=SUNDAY, custom_ot_minutes=minutes, custom_attendance_policy=policy)


def test_a_sundays_overtime_waits_for_hr_and_is_never_written_approved(site):
	site.policy._overtime(_submitted(540), 540)
	(row,) = site.inserted
	assert (row["status"], row["hours"], row["ot_date"]) == ("Pending Approval", 9.0, SUNDAY)
	assert row["reason"] == "From the punches, by attendance policy."


def test_a_sunday_hr_has_decided_is_not_asked_about_again(site):
	for status in ("Approved", "Rejected"):
		site.row, site.written = Row(name="HR-OT-1", status=status), []
		site.policy._overtime(_submitted(540), 540)
		assert site.inserted == [] and site.written == [("HR-OT-1", "auto_hours", 9.0)]


def _entry(controller, on, hours):
	doc = controller(employee="E1", ot_date=on, hours=hours, status="Approved", name="HR-OT-1", entered_by="x")
	doc.validate()
	return doc


def test_hours_typed_in_a_web_form_arrive_as_text_and_are_still_checked(site):
	assert _entry(site.controller, TUESDAY, "2.5").hours == 2.5
	with pytest.raises(Refused, match="between 0 and 16"):
		_entry(site.controller, TUESDAY, "16.5")


def test_a_sunday_may_hold_more_than_sixteen_hours_and_a_working_day_may_not(site):
	assert _entry(site.controller, SUNDAY, 22.5).hours == 22.5
	with pytest.raises(Refused, match="between 0 and 24"):
		_entry(site.controller, SUNDAY, 24.5)
	with pytest.raises(Refused, match="between 0 and 16"):
		_entry(site.controller, TUESDAY, 16.5)
