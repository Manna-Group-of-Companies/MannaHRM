"""A leave on a day already marked Present can still be decided (HR, 9 December 2026)."""

import ast
import pathlib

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
		"manna_hr.leavedecide_site.before_validate",
	]
