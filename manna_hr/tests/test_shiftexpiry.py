"""HR's shifts stay as HR set them (manna_hr/shiftexpiry.py)."""

import ast
import json
import pathlib

from manna_hr.shiftexpiry import JOB, switched_off_by_hrms

HR = {"docstatus": 1, "status": "Inactive", "end_date": "2026-12-13", "owner": "mannarubber@gmail.com"}


def test_an_assignment_hrms_switched_off_leaves_no_version_and_is_given_back():
	assert switched_off_by_hrms(HR, []) is True


def test_an_assignment_hr_switched_off_on_the_form_stays_off():
	hr_did_it = json.dumps({"changed": [["status", "Active", "Inactive"]]})
	assert switched_off_by_hrms(HR, [hr_did_it]) is False


def test_a_version_about_something_else_does_not_count_as_hr_switching_it_off():
	other = json.dumps({"changed": [["end_date", "2026-12-14", "2026-12-13"]]})
	assert switched_off_by_hrms(HR, [other]) is True


def test_a_version_that_cannot_be_read_leaves_the_assignment_alone():
	assert switched_off_by_hrms(HR, ["not json"]) is False


def test_the_night_rotas_own_guesses_are_never_given_back():
	assert switched_off_by_hrms(dict(HR, owner="Administrator"), []) is False


def test_only_a_submitted_inactive_assignment_with_an_end_date_is_considered():
	assert switched_off_by_hrms(dict(HR, status="Active"), []) is False
	assert switched_off_by_hrms(dict(HR, docstatus=2), []) is False
	assert switched_off_by_hrms(dict(HR, end_date=None), []) is False


def test_the_job_stopped_is_hrms_shift_expiry_and_is_stopped_on_every_migrate():
	assert JOB.endswith("shift_assignment.mark_expired_shift_assignments_as_inactive")
	hooks = (pathlib.Path(__file__).resolve().parents[1] / "hooks.py").read_text(encoding="utf-8")
	tree = ast.parse(hooks)
	after = next(
		ast.literal_eval(n.value) for n in tree.body
		if isinstance(n, ast.Assign) and any(getattr(t, "id", None) == "after_migrate" for t in n.targets)
	)
	assert "manna_hr.shiftexpiry_site.after_migrate" in after
