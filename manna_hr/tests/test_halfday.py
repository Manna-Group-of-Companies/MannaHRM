"""A half day of leave short of balance is filed as half a day without pay (HR, 1 December 2026)."""

import ast
import pathlib

from manna_hr import halfday


def test_a_half_day_with_no_casual_leave_left_goes_in_as_leave_without_pay():
	assert halfday.goes_unpaid(1, "2026-12-07", "2026-12-07", False, 0)


def test_a_half_day_with_half_a_day_left_stays_casual_leave():
	assert not halfday.goes_unpaid(1, "2026-12-07", "2026-12-07", False, 0.5)
	assert not halfday.goes_unpaid(1, "2026-12-07", "2026-12-07", False, 2)


def test_a_quarter_day_left_does_not_pay_a_half_day():
	assert halfday.goes_unpaid(1, "2026-12-07", "2026-12-07", False, 0.25)


def test_a_whole_day_short_of_balance_is_left_to_hrms_to_refuse():
	assert not halfday.goes_unpaid(0, "2026-12-07", "2026-12-07", False, 0)


def test_a_range_ending_in_a_half_day_is_left_as_asked():
	assert not halfday.goes_unpaid(1, "2026-12-07", "2026-12-08", False, 0)


def test_leave_without_pay_asked_for_is_left_alone():
	assert not halfday.goes_unpaid(1, "2026-12-07", "2026-12-07", True, 0)


def test_a_balance_the_site_would_not_give_never_turns_paid_leave_into_a_cut():
	assert not halfday.goes_unpaid(1, "2026-12-07", "2026-12-07", False, None)


def test_the_unpaid_type_is_leave_without_pay_by_name_else_any_lwp_type():
	assert halfday.unpaid_type(["Unpaid", "Leave Without Pay"]) == "Leave Without Pay"
	assert halfday.unpaid_type(["Unpaid"]) == "Unpaid"
	assert halfday.unpaid_type([]) is None


def test_the_description_says_what_was_asked_and_why_it_is_unpaid():
	assert halfday.described("doctor", "Casual Leave", 0) == "Half day: no Casual Leave left, so Leave Without Pay.\ndoctor"
	assert halfday.described("", "Casual Leave", 0.25) == "Half day: only 0.25 day of Casual Leave left, so Leave Without Pay."


def test_the_rule_runs_before_hrms_validates_a_leave_application():
	src = (pathlib.Path(halfday.__file__).parent / "hooks.py").read_text(encoding="utf-8")
	events = next(n.value for n in ast.parse(src).body
		if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "doc_events")
	events = ast.literal_eval(events)
	hooks = events["Leave Application"]["before_validate"]
	# A list since 9 Dec 2026 (manna_hr/leavedecide.py); the half-day rule stays first.
	assert hooks[0] == "manna_hr.halfday_site.before_validate"
