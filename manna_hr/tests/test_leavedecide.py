"""A leave on a day already marked Present can still be decided (HR, 9 December 2026)."""

import ast
import importlib
import pathlib
import sys
import types

import pytest

from manna_hr import leavedecide

HR = "hr@mannarubber.com"


def test_hr_approves_a_leave_on_a_day_marked_present():
	# JIJU KRISHNAN, HR-LAP-2026-00098: half a day on 8 Dec 2026, already Present.
	assert leavedecide.skips_marked_day_check(HR, 1, "Approved")


def test_the_hr_login_is_matched_whatever_its_case():
	assert leavedecide.skips_marked_day_check("HR@MannaRubber.com", 1, "Approved")


def test_anybody_rejects_a_leave_on_a_day_marked_present():
	assert leavedecide.skips_marked_day_check("mannarubber@gmail.com", 1, "Rejected")
	assert leavedecide.skips_marked_day_check(HR, 1, "Rejected")


def test_another_login_still_meets_hrms_refusal_on_an_approval():
	assert not leavedecide.skips_marked_day_check("mannarubber@gmail.com", 1, "Approved")
	assert not leavedecide.skips_marked_day_check("", 1, "Approved")


def test_the_applicants_draft_keeps_the_check():
	assert not leavedecide.skips_marked_day_check(HR, 0, "Open")
	assert not leavedecide.skips_marked_day_check(HR, 0, "Approved")
	assert not leavedecide.skips_marked_day_check(HR, None, "Rejected")


def test_a_cancel_is_not_a_decision():
	assert not leavedecide.skips_marked_day_check(HR, 1, "Cancelled")
	assert not leavedecide.skips_marked_day_check(HR, 2, "Cancelled")


def _leave_hooks():
	tree = ast.parse((pathlib.Path(__file__).parents[1] / "hooks.py").read_text(encoding="utf-8"))
	for node in ast.walk(tree):
		if isinstance(node, ast.Assign) and any(getattr(t, "id", "") == "doc_events" for t in node.targets):
			return ast.literal_eval(node.value)["Leave Application"]
	raise AssertionError("doc_events not found in hooks.py")


def test_the_hook_runs_before_validate_after_the_half_day_rule():
	hooks = _leave_hooks()["before_validate"]
	assert hooks == [
		"manna_hr.halfday_site.before_validate",
		"manna_hr.leavedecide_site.guard_office",
		"manna_hr.leavedecide_site.before_validate",
	]


# ---- office staff (HR, 30 December 2026) --------------------------------------

COMPANY = "company@example.invalid"


class Refused(Exception):
	pass


class Leave:
	doctype, name, employee = "Leave Application", "HR-LAP-1", "HR-EMP-1"

	def __init__(self, status, docstatus=0, new=False):
		self.status, self.docstatus, self._new = status, docstatus, new

	def is_new(self):
		return self._new


@pytest.fixture
def guard(monkeypatch):
	"""`guard_office` over a stand-in site: `fr.tag` is the Office tick, and
	`fr.stored` the status the site holds."""
	fr = types.ModuleType("frappe")
	fr._ = lambda s: s
	fr.PermissionError = Exception
	fr.session = types.SimpleNamespace(user=COMPANY)
	fr.tag, fr.stored = 1, "Open"
	fr.get_meta = lambda dt: types.SimpleNamespace(has_field=lambda f: True)
	fr.db = types.SimpleNamespace(get_value=lambda dt, *a: fr.tag if dt == "Employee" else fr.stored)

	def throw(msg, *a, **k):
		raise Refused(msg)

	fr.throw = throw
	monkeypatch.setitem(sys.modules, "frappe", fr)
	import manna_hr
	monkeypatch.delitem(sys.modules, "manna_hr.leavedecide_site", raising=False)
	monkeypatch.delattr(manna_hr, "leavedecide_site", raising=False)
	mod = importlib.import_module("manna_hr.leavedecide_site")
	yield fr, mod.guard_office
	sys.modules.pop("manna_hr.leavedecide_site", None)
	if hasattr(manna_hr, "leavedecide_site"):
		del manna_hr.leavedecide_site


@pytest.mark.parametrize("status", ["Approved", "Rejected"])
def test_a_company_login_cannot_decide_an_office_employees_leave(guard, status):
	with pytest.raises(Refused, match="hr@mannarubber.com"):
		guard[1](Leave(status, 1), "before_validate")


def test_nor_cancel_one_already_approved(guard):
	guard[0].stored = "Approved"
	with pytest.raises(Refused):
		guard[1](Leave("Cancelled", 2), "before_cancel")


@pytest.mark.parametrize("new", [True, False])
def test_nor_move_the_draft_off_open_without_submitting_it(guard, new):
	with pytest.raises(Refused):
		guard[1](Leave("Rejected", 0, new=new), "before_validate")


def test_nor_submit_a_draft_somebody_had_already_marked_approved(guard):
	guard[0].stored = "Approved"
	with pytest.raises(Refused):
		guard[1](Leave("Approved", 1), "before_validate")


@pytest.mark.parametrize("user", [HR, "HR@MannaRubber.com", "Administrator"])
def test_the_hr_office_decides_and_cancels_it(guard, user):
	guard[0].session.user = user
	guard[1](Leave("Approved", 1), "before_validate")
	guard[1](Leave("Rejected", 1), "before_validate")
	guard[1](Leave("Cancelled", 2), "before_cancel")


def test_anybody_still_asks_for_an_office_employees_leave(guard):
	guard[1](Leave("Open", 0, new=True), "before_validate")
	guard[1](Leave("Open", 0), "before_validate")


def test_somebody_not_tagged_office_is_decided_by_their_company_as_before(guard):
	guard[0].tag = 0
	guard[1](Leave("Approved", 1), "before_validate")
	guard[1](Leave("Cancelled", 2), "before_cancel")


def test_a_cancel_is_held_to_it_too():
	assert "manna_hr.leavedecide_site.guard_office" in _leave_hooks()["before_cancel"]
