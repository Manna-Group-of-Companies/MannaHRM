"""A punch changed by hand for office staff — `checkin._refuse_an_office_change_by_hand`.

A stand-in for `frappe`, because what matters here is which punches are let
through: refusing one from a machine or a phone would lose somebody's day.
"""

import importlib
import sys
import types

import pytest


class Refused(Exception):
	pass


class Punch:
	def __init__(self, source, new=True, changed=(), flags=None):
		self.employee = "HR-EMP-1"
		self.custom_source = source
		self.flags = flags or {}
		self._new, self._changed = new, changed

	def is_new(self):
		return self._new

	def has_value_changed(self, field):
		return field in self._changed


@pytest.fixture
def guard(monkeypatch):
	fr = types.ModuleType("frappe")
	fr._ = lambda s: s
	fr.ValidationError = fr.PermissionError = Exception
	fr.session = types.SimpleNamespace(user="company@example.invalid")
	fr.get_meta = lambda dt: types.SimpleNamespace(has_field=lambda f: True)
	fr.db = types.SimpleNamespace(get_value=lambda *a: fr.tag)
	fr.whitelist = lambda *a, **k: (lambda f: f)
	fr.tag = 1

	def throw(msg, *a, **k):
		raise Refused(msg)

	fr.throw = throw
	utils = types.ModuleType("frappe.utils")
	for n in ("get_datetime", "now_datetime", "flt", "cint", "getdate"):
		setattr(utils, n, lambda *a: a[0] if a else None)
	fr.utils = utils
	monkeypatch.setitem(sys.modules, "frappe", fr)
	monkeypatch.setitem(sys.modules, "frappe.utils", utils)
	import manna_hr
	for m in ("checkin", "settings", "applogin_site"):
		monkeypatch.delitem(sys.modules, "manna_hr." + m, raising=False)
		monkeypatch.delattr(manna_hr, m, raising=False)
	mod = importlib.import_module("manna_hr.checkin")
	yield fr, mod._refuse_an_office_change_by_hand
	for m in ("checkin", "settings", "applogin_site"):
		sys.modules.pop("manna_hr." + m, None)
		if hasattr(manna_hr, m):
			delattr(manna_hr, m)


@pytest.mark.parametrize("source", ["biometric", "mobile"])
def test_a_machine_or_phone_punch_of_office_staff_is_never_refused(guard, source):
	guard[1](Punch(source))


@pytest.mark.parametrize("source", ["regularization", "manual"])
def test_a_punch_typed_for_office_staff_is_refused_to_a_company_login(guard, source):
	with pytest.raises(Refused):
		guard[1](Punch(source))


def test_setting_an_office_punch_aside_by_hand_is_refused(guard):
	with pytest.raises(Refused):
		guard[1](Punch("biometric", new=False, changed=("skip_auto_attendance",)))
	guard[1](Punch("biometric", new=False, changed=("custom_photo",)))


def test_an_approved_corrections_own_punch_is_written(guard):
	guard[1](Punch("regularization", flags={"manna_regularization": True}))


@pytest.mark.parametrize("user", ["hr@mannarubber.com", "Administrator", "Guest"])
def test_the_hr_office_and_the_site_itself_are_not_stopped(guard, user):
	guard[0].session.user = user
	guard[1](Punch("manual"))


def test_somebody_not_tagged_is_not_held_to_it(guard):
	guard[0].tag = 0
	guard[1](Punch("manual"))
