"""Casual Leave: one a month, carried forward. The values hrms is handed.

Run without a bench:

    python -m pytest manna_hr/tests -q
"""

import os
import sys
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from manna_hr import leavepolicy as lp  # noqa: E402


def test_twelve_a_year_earned_monthly_is_one_a_month():
	assert lp.LEAVE_TYPE["is_earned_leave"] == 1
	assert lp.LEAVE_TYPE["earned_leave_frequency"] == "Monthly"
	assert lp.ANNUAL_ALLOCATION / 12 == 1


def test_the_policy_grants_the_type_it_defines():
	(row,) = lp.LEAVE_POLICY["leave_policy_details"]
	assert row["leave_type"] == lp.LEAVE_TYPE["leave_type_name"] == lp.LEAVE_TYPE_NAME
	assert row["annual_allocation"] == lp.ANNUAL_ALLOCATION


def test_unused_leave_carries_forward_with_no_cap():
	assert lp.LEAVE_TYPE["is_carry_forward"] == 1
	# 0 is hrms for unlimited. Anything else deletes days somebody earned.
	assert lp.LEAVE_TYPE["maximum_carry_forwarded_leaves"] == 0


def test_casual_leave_is_paid_and_never_goes_negative():
	assert lp.LEAVE_TYPE["is_lwp"] == 0
	assert lp.LEAVE_TYPE["allow_negative"] == 0


def test_the_calendar_leave_year_runs_january_to_december():
	assert lp.leave_year(2026) == (date(2026, 1, 1), date(2026, 12, 31))


def test_a_financial_leave_year_ends_the_last_day_of_march():
	assert lp.leave_year(2026, 4) == (date(2026, 4, 1), date(2027, 3, 31))


def test_a_leap_february_does_not_move_a_march_year_end():
	assert lp.leave_year(2027, 3) == (date(2027, 3, 1), date(2028, 2, 29))


def test_an_assignment_made_mid_year_starts_this_month_not_january():
	# A January start written in September is nine days handed out at once.
	assert lp.effective_from(date(2026, 1, 1), date(2026, 9, 24)) == date(2026, 9, 1)


def test_an_assignment_made_before_the_year_starts_on_its_first_day():
	assert lp.effective_from(date(2027, 1, 1), date(2026, 12, 20)) == date(2027, 1, 1)
	assert lp.effective_from(date(2027, 1, 1), date(2027, 1, 1)) == date(2027, 1, 1)


def test_a_site_row_that_already_matches_needs_nothing_written():
	row = dict(lp.LEAVE_TYPE, maximum_carry_forwarded_leaves=0.0, max_leaves_allowed=None)
	assert lp.differs(row) == {}


def test_a_plain_casual_leave_is_patched_only_where_it_differs():
	row = {"leave_type_name": "Casual Leave", "is_earned_leave": 0, "is_carry_forward": 0,
		"is_lwp": 0, "allow_negative": 0, "max_leaves_allowed": 0,
		"maximum_carry_forwarded_leaves": 0, "earned_leave_frequency": None,
		"allocate_on_day": None, "color": "#abc"}
	assert lp.differs(row) == {
		"is_earned_leave": 1,
		"earned_leave_frequency": "Monthly",
		"allocate_on_day": "First Day",
		"is_carry_forward": 1,
	}


def test_one_a_month_is_the_policy_already_on_the_site():
	assert lp.policy_title(1) == lp.POLICY_TITLE
	assert lp.leave_policy(1)["leave_policy_details"] == lp.LEAVE_POLICY["leave_policy_details"]


def test_two_a_month_is_a_policy_of_twenty_four_a_year():
	p = lp.leave_policy(2)
	assert p["title"] == "Manna Casual Leave — 2 a month"
	assert p["leave_policy_details"][0]["annual_allocation"] == 24


def test_a_half_day_rate_keeps_its_half_in_the_title():
	assert lp.policy_title(1.5) == "Manna Casual Leave — 1.5 a month"
	assert lp.leave_policy(1.5)["leave_policy_details"][0]["annual_allocation"] == 18


def test_zero_a_month_is_an_answer_not_a_mistake():
	assert lp.per_month_problem(0) is None


def test_a_rate_that_is_not_a_half_day_is_refused():
	assert lp.per_month_problem(1.25)
	assert lp.per_month_problem(-1)
	assert lp.per_month_problem("x")


def test_a_rate_past_the_ceiling_is_questioned():
	assert lp.per_month_problem(lp.MAX_PER_MONTH) is None
	assert lp.per_month_problem(10)


def test_another_leave_type_gets_a_policy_of_its_own_name():
	p = lp.leave_policy(1, "Sick Leave")
	assert p["title"] == "Manna Sick Leave — 1 a month"
	assert p["leave_policy_details"][0]["leave_type"] == "Sick Leave"


def test_a_type_is_monthly_only_when_earned_and_monthly():
	assert lp.is_monthly({"is_earned_leave": 1, "earned_leave_frequency": "Monthly"})
	assert not lp.is_monthly({"is_earned_leave": 1, "earned_leave_frequency": "Yearly"})
	assert not lp.is_monthly({"is_earned_leave": 0, "earned_leave_frequency": "Monthly"})
	assert not lp.is_monthly({})


# ------------------------------------------------- who gets Casual Leave ---
# HR, 2 October 2026: office staff, supervisors and drivers. Nobody else.

def test_a_plant_helper_gets_no_casual_leave():
	assert lp.casual_leave_group("PLANT HELPER") is None


def test_the_factory_floor_gets_no_casual_leave():
	for d in ("MACHINE OPERATOR", "TYRE WORKER", "ASST.MACHINE OPERATOR", "COOK", "TECHNICIAN",
			"WELDER", "FITTER", "MAINTENANCE ASSISTANT", "PRODUCTION FOREMAN"):
		assert lp.casual_leave_group(d) is None, d


def test_every_kind_of_supervisor_is_a_supervisor():
	assert lp.casual_leave_group("QUALITY/PRODUCTION SUPERVISOR") == "Supervisor"
	assert lp.casual_leave_group("SHIFT SUPERVISOR") == "Supervisor"


def test_a_driver_is_a_driver_however_the_site_capitalises_it():
	assert lp.casual_leave_group("DRIVER") == "Driver"
	assert lp.casual_leave_group("Driver") == "Driver"
	assert lp.casual_leave_group("Senior Driver") == "Driver"


def test_an_office_job_on_an_other_location_shift_is_still_office():
	# Purchase, audit and accounts managers are not on an Office shift, which
	# is why designation decides and shift does not.
	for d in ("PURCHASE MANAGER", "AUDIT IN-CHARGE", "ASST.MANAGER-ACCOUNTS"):
		assert lp.casual_leave_group(d) == "Office", d


def test_office_designations_match_without_regard_to_case_or_spacing():
	assert lp.casual_leave_group("  h.r   manager ") == "Office"


def test_a_word_inside_another_word_is_not_that_job():
	assert lp.casual_leave_group("SCREWDRIVER STORES") is None


def test_nobody_without_a_designation_is_an_office_job():
	assert lp.casual_leave_group("") is None
	assert lp.casual_leave_group(None) is None


def test_casual_leave_is_whoever_is_ticked_not_their_designation():
	# 25 Nov 2026: Factor HR's 77, plant helpers and machine operators among them.
	assert lp.gets_casual_leave(1) and lp.gets_casual_leave("1") and lp.gets_casual_leave(" 1 ")
	assert not lp.gets_casual_leave(0) and not lp.gets_casual_leave("0")


def test_a_field_not_on_the_site_yet_gives_nobody_casual_leave():
	assert not lp.gets_casual_leave(None)
	assert not lp.gets_casual_leave("")
	assert not lp.gets_casual_leave("yes")


def test_the_refusal_names_the_person_and_says_where_to_tick():
	why = lp.casual_leave_refusal(0, "RAJU")
	assert why.startswith("RAJU is not ticked for Casual Leave")
	assert "employee record" in why


def test_somebody_ticked_is_not_refused_whatever_their_job():
	assert lp.casual_leave_refusal(1, "A") is None


def test_the_tick_is_a_field_install_makes_on_employee():
	here = os.path.dirname(__file__)
	install = open(os.path.join(here, "..", "install.py"), encoding="utf-8").read()
	assert '"fieldname": "{0}"'.format(lp.CASUAL_LEAVE_FIELD) in install
	guard = open(os.path.join(here, "..", "casualleave.py"), encoding="utf-8").read()
	assert "lp.CASUAL_LEAVE_FIELD" in guard


def test_everybody_tagged_office_is_office_whatever_their_designation():
	for d in ("PLANT HELPER", "SHIFT SUPERVISOR", "DRIVER", "", None):
		assert lp.is_office(d, 1), d
		assert lp.is_office(d, "1"), d


def test_nobody_loses_office_for_not_being_tagged():
	for untagged in (0, "0", "", None):
		assert lp.is_office("ACCOUNTANT", untagged)
		assert not lp.is_office("PLANT HELPER", untagged)
		assert not lp.is_office("SHIFT SUPERVISOR", untagged)


def test_the_office_tag_is_a_field_install_makes_and_a_patch_puts_on_the_site():
	here = os.path.dirname(__file__)
	for path in ("install.py", os.path.join("patches", "install_office_tag.py")):
		assert lp.OFFICE_FIELD in open(os.path.join(here, "..", path), encoding="utf-8").read(), path
	assert "manna_hr.patches.install_office_tag" in open(os.path.join(here, "..", "patches.txt"), encoding="utf-8").read()


def test_the_head_office_tag_is_its_own_field_and_no_rule_reads_it():
	# A label HR filters by (1 January 2027). The Office tag is the one that moves
	# who approves; reading this one in a rule would move it for everybody tagged.
	here = os.path.join(os.path.dirname(__file__), "..")
	field = "custom_is_head_office"
	named = {"install.py", "hooks.py", os.path.join("patches", "install_head_office_tag.py")}
	for path in named:
		assert field in open(os.path.join(here, path), encoding="utf-8").read(), path
	assert "manna_hr.patches.install_head_office_tag" in open(os.path.join(here, "patches.txt"), encoding="utf-8").read()
	for path in sorted(f for f in os.listdir(here) if f.endswith(".py") and f not in named):
		assert field not in open(os.path.join(here, path), encoding="utf-8").read(), path


def test_every_office_designation_is_already_in_the_form_it_is_compared_in():
	# An entry with a stray lower-case letter or double space would never match.
	for d in lp.OFFICE_DESIGNATIONS:
		assert d == lp._designation_key(d), d


def test_the_site_refuses_casual_leave_at_both_doors_not_only_the_dashboard():
	# Read as text: hooks.py imports nothing from frappe, but casualleave.py does.
	here = os.path.dirname(__file__)
	hooks = open(os.path.join(here, "..", "hooks.py"), encoding="utf-8").read()
	assert '"before_submit": "manna_hr.casualleave.guard_assignment"' in hooks
	assert '"before_submit": "manna_hr.casualleave.guard_allocation"' in hooks
	guard = open(os.path.join(here, "..", "casualleave.py"), encoding="utf-8").read()
	assert "def guard_assignment(" in guard and "def guard_allocation(" in guard


def test_a_month_allocation_is_one_day_of_that_month_and_carries_nothing_forward():
	doc = lp.month_allocation("E1", "2026-09")
	assert doc["from_date"] == "2026-09-01" and doc["to_date"] == "2026-09-30"
	assert doc["leave_type"] == "Casual Leave" and doc["new_leaves_allocated"] == 1
	assert doc["carry_forward"] == 0


def test_a_month_allocation_has_no_policy_assignment_so_sunday_leave_never_takes_it_for_a_first():
	from manna_hr import sundayleave as sl
	assert "leave_policy_assignment" not in lp.month_allocation("E1", "2026-09")
	assert not sl.counts(lp.month_allocation("E1", "2026-09"))
	assert sl.counts({"leave_policy_assignment": "HR-LPOL-ASSGN-00004"})


def test_only_somebody_absent_that_month_with_no_allocation_covering_it_needs_one():
	absent = {"JIJU": ["2026-09-14"], "PAUL": ["2026-09-28"], "OCTONLY": ["2026-10-03"]}
	allocations = [
		{"employee": "PAUL", "from_date": "2026-09-01", "to_date": "2026-12-31"},
		{"employee": "JIJU", "from_date": "2026-10-01", "to_date": "2026-12-31"},
	]
	assert lp.needs_month_allocation(absent, allocations, "2026-09") == ["JIJU"]


def test_february_ends_on_its_own_last_day():
	assert lp.month_allocation("E1", "2027-02")["to_date"] == "2027-02-28"
