"""Who sees whose corrections.

Pure, so the rule can be argued about without a site — which matters more here
than anywhere else in this app, because a permission rule that is only checked
by trying it is a permission rule nobody checks until somebody sees something
they should not have.

**`test_a_reader_this_module_cannot_place_sees_nothing` is the one to keep.**
Frappe reads an empty condition string as "no restriction", so the difference
between "this person sees nobody" and "this person sees everybody" is one falsy
check in `sql_condition`. That is the whole bug class this file exists for.
"""

from manna_hr.permissions import (
	UNRESTRICTED,
	sql_condition,
	visible_employees,
)

BOSS = "HR-EMP-00001"
CLERK = "HR-EMP-00002"
FITTER = "HR-EMP-00003"


# ------------------------------------------------------------- who sees what ---


def test_an_hr_manager_sees_the_whole_group():
	assert visible_employees(["HR Manager"], BOSS, []) is UNRESTRICTED


def test_a_system_manager_sees_the_whole_group():
	# Somebody who cannot read a doctype cannot support it.
	assert visible_employees(["System Manager"], "", []) is UNRESTRICTED


def test_an_hr_user_is_left_to_the_company_permission_rather_than_narrowed_twice():
	# `HR User` is scoped by a User Permission on Company, which Frappe applies
	# itself. A second rule here would be a second place to look when somebody
	# cannot see a row.
	assert visible_employees(["HR User"], CLERK, []) is UNRESTRICTED


def test_an_approver_sees_the_people_who_report_to_them():
	assert visible_employees(
		["Manna Attendance Approver", "Employee"], BOSS, [CLERK, FITTER]
	) == (BOSS, CLERK, FITTER)


def test_an_approver_sees_their_own_request_even_though_they_may_not_decide_it():
	# It is routed to HR precisely so they cannot decide it. Not being able to
	# *read* the request you raised is a system people work around by raising
	# it again.
	assert BOSS in visible_employees(["Manna Attendance Approver"], BOSS, [])


def test_an_approver_with_no_reports_sees_only_themselves():
	assert visible_employees(["Manna Attendance Approver"], BOSS, []) == (BOSS,)


def test_an_employee_sees_only_their_own():
	assert visible_employees(["Employee"], CLERK, []) == (CLERK,)


def test_an_employee_does_not_see_a_colleague():
	assert FITTER not in visible_employees(["Employee"], CLERK, [])


def test_a_reader_this_module_cannot_place_sees_nothing():
	# No employee record and no role we know. Refusing is the safe direction
	# for a permission, which is the opposite of how punches round — see the
	# module docstring.
	assert visible_employees(["Newsletter Manager"], "", []) == ()


def test_the_highest_role_wins_when_somebody_holds_several():
	assert visible_employees(
		["Employee", "Manna Attendance Approver", "HR Manager"], CLERK, [FITTER]
	) is UNRESTRICTED


def test_no_roles_at_all_still_lets_somebody_read_their_own():
	assert visible_employees([], CLERK, []) == (CLERK,)


# ------------------------------------------------------------- the SQL of it ---


def test_unrestricted_is_an_empty_condition():
	# Frappe reads "" as no restriction, which is what we mean here.
	assert sql_condition(UNRESTRICTED) == ""


def test_nobody_is_a_condition_that_matches_nothing_not_an_empty_string():
	# The bug this whole file is about: "" would mean *everybody*.
	assert sql_condition(()) == "1 = 0"


def test_a_list_becomes_an_in_clause_on_the_employee_column():
	assert sql_condition((CLERK, FITTER)) == (
		"`tabEmployee Attendance Regularization`.`employee` in "
		f"('{CLERK}', '{FITTER}')"
	)


def test_an_apostrophe_in_a_name_cannot_end_the_clause():
	# `reports_to` is a field somebody can edit, so these names are not beyond
	# reach. An unescaped apostrophe here changes what a permission means.
	assert sql_condition(("O'Brien",)) == (
		"`tabEmployee Attendance Regularization`.`employee` in ('O''Brien')"
	)


def test_a_backslash_in_a_name_cannot_escape_the_quoting():
	assert sql_condition(("back\\slash",)) == (
		"`tabEmployee Attendance Regularization`.`employee` in ('back\\\\slash')"
	)


# ------------------------------------------------------------------ letters ---
#
# `letter_query` calls the same pure rule with `reports` emptied, which is the
# whole of the difference and is worth pinning: an approver sees their reports'
# *corrections*, because deciding one is their job, and not their reports'
# *letters*, which can carry a salary, a warning or a reason for leaving.


def test_an_approver_sees_their_reports_corrections():
	assert CLERK in visible_employees(["Manna Attendance Approver"], BOSS, [CLERK])


def test_an_approver_does_not_see_their_reports_letters():
	# The same call `letter_query` makes — reports emptied.
	assert visible_employees(["Manna Attendance Approver"], BOSS, []) == (BOSS,)


def test_hr_still_sees_every_letter():
	assert visible_employees(["HR User"], "", []) is UNRESTRICTED


def test_the_letter_clause_names_the_letter_table():
	# A condition naming the corrections table would be a SQL error on every
	# letter list — loud, but only once somebody opens the register.
	assert sql_condition((CLERK,), table="`tabEmployee Letter`") == (
		f"`tabEmployee Letter`.`employee` in ('{CLERK}')"
	)


# ---------------------------------------------------- the document register ---


def test_an_approver_does_not_see_their_reports_documents():
	"""Signing off attendance does not make somebody's passport yours to read.

	`regularization_query` passes an approver's `reports`; `document_query`
	passes `[]`. The two lines look almost identical in `permissions.py` and
	mean opposite things, so this is the test that says why they must not be
	tidied into one.
	"""
	as_corrections = visible_employees(["Manna Attendance Approver"], BOSS, [CLERK, FITTER])
	as_documents = visible_employees(["Manna Attendance Approver"], BOSS, [])

	assert CLERK in as_corrections
	assert as_documents == (BOSS,)


def test_a_document_reader_this_module_cannot_place_sees_nothing():
	# Frappe reads an empty condition as "no restriction". A person with no
	# Employee record must produce a condition matching no rows, not every row.
	condition = sql_condition(set(), table="`tabEmployee Document`")
	assert condition
	assert condition.replace(" ", "") == "1=0"


def test_the_document_condition_names_the_document_table():
	# A condition built for one table and applied to another is a silent
	# SQL error at read time, on a query nobody runs until somebody opens
	# the register.
	condition = sql_condition({BOSS}, table="`tabEmployee Document`")
	assert "`tabEmployee Document`.`employee`" in condition
	assert BOSS in condition


def test_the_corrections_condition_names_our_table_and_never_the_sales_one():
	# `Attendance Regularization` is the sales system's (CLAUDE.md §5). A
	# condition naming it is an SQL error on every list of ours, and the phone
	# app says "the site would not answer for corrections".
	condition = sql_condition((CLERK,))
	assert condition.startswith("`tabEmployee Attendance Regularization`.")


# -------------------------------------------- corrections go to the company ---
#
# HR, 30 November 2026: a correction raised on the phone goes to the employee's
# company. Group HR sees and decides every one; a login locked to a company
# sees and decides only that company's; nobody from another company does
# either. See `correction_scope` in manna_hr/permissions.py.

from manna_hr.permissions import (  # noqa: E402
	companies_from,
	correction_company,
	correction_scope,
	correction_sql,
	decision_refusal,
	may_decide_correction,
	may_see_correction,
)

TREADS = "Manna Treads"
HITECH = "Hi-Tech Rubber Industries"
COMPANY_LOGIN = ["HR Manager", "HR User"]


def test_group_hr_with_no_company_lock_sees_and_decides_every_company():
	scope = correction_scope(COMPANY_LOGIN, "", [])
	assert scope.everything
	assert may_decide_correction(scope, FITTER, TREADS)
	assert may_decide_correction(scope, CLERK, HITECH)
	assert correction_sql(scope) == ""


def test_a_company_login_decides_its_own_companys_correction():
	scope = correction_scope(COMPANY_LOGIN, "", [TREADS])
	assert may_see_correction(scope, FITTER, TREADS)
	assert may_decide_correction(scope, FITTER, TREADS)


def test_a_company_login_neither_sees_nor_decides_another_companys_correction():
	# The four company logins hold HR Manager. Before 30 November 2026 that
	# made them "the whole group" for corrections.
	scope = correction_scope(COMPANY_LOGIN, "", [TREADS])
	assert not may_see_correction(scope, CLERK, HITECH)
	assert not may_decide_correction(scope, CLERK, HITECH)
	assert HITECH in decision_refusal(scope, CLERK, HITECH)


def test_a_company_lock_without_an_hr_role_decides_nothing():
	# ERPNext writes a Company permission for every Employee with a login, so
	# the phone app's users carry one. It says which company, not who decides.
	scope = correction_scope(["Employee"], CLERK, [TREADS])
	assert not may_see_correction(scope, FITTER, TREADS)
	assert not may_decide_correction(scope, FITTER, TREADS)
	assert may_see_correction(scope, CLERK, TREADS)


def test_an_employee_sees_their_own_correction_and_decides_none():
	scope = correction_scope(["Employee"], CLERK, [])
	assert may_see_correction(scope, CLERK, TREADS)
	assert not may_decide_correction(scope, CLERK, TREADS)


def test_nobody_decides_their_own_correction_not_even_group_hr():
	scope = correction_scope(["HR Manager"], BOSS, [])
	assert may_see_correction(scope, BOSS, TREADS)
	assert not may_decide_correction(scope, BOSS, TREADS)
	assert "own" in decision_refusal(scope, BOSS, TREADS)


def test_an_approver_decides_only_reports_in_their_own_company():
	scope = correction_scope(
		["Manna Attendance Approver"], BOSS, [], [(CLERK, TREADS), (FITTER, HITECH)], own_company=TREADS
	)
	assert may_decide_correction(scope, CLERK, TREADS)
	assert not may_decide_correction(scope, FITTER, HITECH)


def test_an_approver_with_no_company_at_all_decides_nobody():
	scope = correction_scope(["Manna Attendance Approver"], "", [], [(CLERK, TREADS)])
	assert not may_decide_correction(scope, CLERK, TREADS)


def test_a_reader_nothing_places_has_a_condition_that_matches_nothing():
	# "" would be Frappe's "no restriction" — everybody's corrections.
	assert correction_sql(correction_scope(["Newsletter Manager"], "", [])) == "1 = 0"


def test_a_company_logins_condition_names_only_its_company_and_its_own():
	sql = correction_sql(correction_scope(COMPANY_LOGIN, "", [TREADS]))
	assert f"`company` in ('{TREADS}')" in sql
	assert HITECH not in sql
	assert sql.startswith("(") and sql.endswith(")")


def test_a_row_with_no_company_is_matched_by_its_employees_company():
	sql = correction_sql(correction_scope(COMPANY_LOGIN, "", [TREADS]))
	assert "ifnull(`tabEmployee Attendance Regularization`.`company`, '') = ''" in sql
	assert f"`tabEmployee` where `company` in ('{TREADS}')" in sql


def test_a_company_name_with_an_apostrophe_cannot_end_the_clause():
	sql = correction_sql(correction_scope(COMPANY_LOGIN, "", ["O'Neil Tyres"]))
	assert "'O''Neil Tyres'" in sql


def test_a_correction_with_no_company_goes_to_its_employees_company():
	assert correction_company("", TREADS) == TREADS
	assert correction_company(HITECH, TREADS) == HITECH


def test_a_company_lock_narrowed_to_another_doctype_does_not_lock_corrections():
	perms = [
		{"doc": TREADS, "applicable_for": None},
		{"doc": HITECH, "applicable_for": "Sales Invoice"},
		{"doc": "Manna Tyre Retreads", "applicable_for": "Employee Attendance Regularization"},
	]
	assert companies_from(perms) == {TREADS, "Manna Tyre Retreads"}


# ---- office staff (HR, 23 December 2026) --------------------------------------

from manna_hr.permissions import office_refusal  # noqa: E402


def test_an_office_employees_correction_is_decided_only_by_the_hr_office():
	assert office_refusal("hr@mannarubber.com", 1) == ""
	assert office_refusal("HR@MannaRubber.com", 1) == ""
	assert office_refusal("Administrator", 1) == ""
	assert "office staff" in office_refusal("company@example.invalid", 1)
	assert "office staff" in office_refusal("", 1)


def test_somebody_not_tagged_office_is_decided_by_their_company_as_before():
	for tag in (0, None, "", "0"):
		assert office_refusal("company@example.invalid", tag) == ""
