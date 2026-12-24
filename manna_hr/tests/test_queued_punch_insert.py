"""A kept punch, through the steps Frappe takes to insert it.

The rule in `test_queued_punches.py` was right and tested from the first day,
and every kept punch was still stamped "now": Frappe puts `time` back to its
default, for a login that may not write permlevel 1, before our rule ran. So
these walk the insert in Frappe's own order (16.31, `Document.insert`), through
the functions `hooks.py` names.
"""

import importlib
import sys
import types
from datetime import datetime, timedelta

import pytest

from manna_hr import hooks

NOW = datetime(2026, 12, 22, 17, 50, 48, 212703)
MORNING = "2026-12-22 08:12:05"
ME = "sunny@example.invalid"


class Flags(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__


class Punch:
	def __init__(self, time, device="PHONE-HR-EMP-1-Q", new=True, flags=None):
		self.employee, self.time, self.device_id = "HR-EMP-1", time, device
		self.custom_source, self.custom_device_info = "mobile", "moto g96"
		self.flags = Flags(flags or {})
		self._new = new

	def is_new(self):
		return self._new

	def get(self, field):
		return getattr(self, field, None)


def as_datetime(v):
	return v if isinstance(v, datetime) else datetime.fromisoformat(v)


@pytest.fixture
def checkin(monkeypatch):
	fr = types.ModuleType("frappe")
	fr._ = lambda s: s
	fr.ValidationError = fr.PermissionError = Exception
	fr.session = types.SimpleNamespace(user=ME)
	fr.whitelist = lambda *a, **k: (lambda f: f)
	utils = types.ModuleType("frappe.utils")
	for n in ("flt", "cint", "getdate"):
		setattr(utils, n, lambda *a: a[0] if a else None)
	utils.get_datetime = as_datetime
	utils.now_datetime = lambda: NOW
	fr.utils = utils
	monkeypatch.setitem(sys.modules, "frappe", fr)
	monkeypatch.setitem(sys.modules, "frappe.utils", utils)
	import manna_hr
	mods = ("checkin", "settings", "applogin_site")
	for m in mods:
		monkeypatch.delitem(sys.modules, "manna_hr." + m, raising=False)
		monkeypatch.delattr(manna_hr, m, raising=False)
	mod = importlib.import_module("manna_hr.checkin")
	monkeypatch.setattr(mod.applogin_site, "logins_of", lambda emp: [ME])
	yield mod
	for m in mods:
		sys.modules.pop("manna_hr." + m, None)
		if hasattr(manna_hr, m):
			delattr(manna_hr, m)


def insert(checkin, doc, may_write_time=False):
	path = hooks.doc_events["Employee Checkin"]["before_insert"]
	assert path.rsplit(".", 1)[0] == "manna_hr.checkin"
	getattr(checkin, path.rsplit(".", 1)[1])(doc)
	if not may_write_time:
		doc.time = NOW  # validate_higher_perm_levels: back to the default, "Now"
	doc.time = as_datetime(doc.time).replace(microsecond=0)  # hrms before_validate
	checkin._apply_server_clock(doc, None)
	return doc


def test_a_morning_punch_kept_offline_and_sent_in_the_evening_keeps_the_morning(checkin):
	doc = insert(checkin, Punch(MORNING))
	assert doc.time == as_datetime(MORNING)
	assert "saved offline, sent 22-Dec 17:50" in doc.custom_device_info


def test_hr_punching_on_their_own_phone_keeps_it_too(checkin):
	assert insert(checkin, Punch(MORNING), may_write_time=True).time == as_datetime(MORNING)


def test_a_live_phone_punch_is_still_stamped_by_the_site_whatever_time_it_sends(checkin):
	assert insert(checkin, Punch(MORNING, device="PHONE-HR-EMP-1")).time == NOW


def test_a_live_punch_cannot_bring_a_made_at_time_of_its_own(checkin):
	doc = Punch(MORNING, device="PHONE-HR-EMP-1", flags={"manna_made_at": MORNING})
	assert insert(checkin, doc).time == NOW


def test_a_kept_punch_past_the_limit_or_in_the_future_is_stamped_now(checkin):
	for made in (NOW - timedelta(hours=49), NOW + timedelta(hours=3)):
		assert abs(insert(checkin, Punch(str(made))).time - NOW) < timedelta(seconds=1)


def test_a_kept_punch_with_no_time_is_still_recorded(checkin):
	assert abs(insert(checkin, Punch(None)).time - NOW) < timedelta(seconds=1)


def test_saving_a_kept_punch_again_does_not_move_it(checkin):
	doc = Punch(as_datetime(MORNING), new=False)
	checkin._apply_server_clock(doc, None)
	assert doc.time == as_datetime(MORNING)
