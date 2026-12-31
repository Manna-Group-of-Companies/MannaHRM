"""Who may see and decide a correction.

## The hole this closes

`docs/SCHEMA.md` §5 has said since it was written that
`Manna Attendance Approver` sees "their reports only". It did not. The role had
`read` and `write` on `Employee Attendance Regularization` and nothing narrowing which
rows, so a supervisor at one company could list — and decide — every correction
in the group. Nothing announced it, which is the point CLAUDE.md §5 makes about
per-company scoping and which turns out to apply to this role as well: an
omission here is a leak rather than a lockout, and a leak looks exactly like
everything working.

The approval workflow closed half of it — a `Manna Attendance Approver` can only
*act* on requests routed to a reporting manager. This closes the other half:
which rows they can see at all.

## Two hooks, because Frappe asks the question twice

`permission_query_conditions` filters a **list**; `has_permission` decides a
**single document**. A system with only the first has a list that hides a row
and a URL that still opens it, which is worse than no restriction at all,
because it reads as private.

## Which way this rounds

The rest of this app rounds towards letting a doubtful punch through — refusing
somebody who did turn up costs them a day's pay, and a doubtful punch costs a
flag on a report (CLAUDE.md §4). **This file rounds the other way and it is
worth saying so out loud**, because the two look inconsistent until you say what
is being risked. A punch wrongly refused is money taken from somebody; a row
wrongly hidden is a person clicking Refresh and asking HR. So a reader this
module cannot place sees nothing rather than everything.

`Administrator` never reaches here — Frappe skips query conditions for that user
outright — and neither does a bench script, which is what keeps
`regularization.apply` able to write checkins for anybody.
"""

DOCTYPE = "Employee Attendance Regularization"

#: Roles that read the whole group. `HR Manager` is hrms' own and is the seat
#: this system's escape hatch belongs to — somebody has to be able to unstick a
#: badly routed request. `System Manager` is on the list because a site
#: administrator who cannot read a doctype cannot support it.
UNRESTRICTED_ROLES = frozenset({"HR Manager", "System Manager", "Administrator"})

#: The normal HR seat. Not restricted *here*, and that is not an oversight —
#: `HR User` is narrowed by a User Permission on `Company`, which Frappe applies
#: on its own and which is the only per-company scoping this project has
#: (CLAUDE.md §5). Adding a second, different rule in this file would mean two
#: places to look when somebody cannot see a row.
#:
#: **Corrections are the exception** (30 November 2026): they read the same
#: Company lock here too, through `correction_scope` below, because who decides
#: one is HR's rule and Frappe's own lock lets an empty `company` through.
COMPANY_SCOPED_ROLES = frozenset({"HR User"})

#: Returned instead of a list when the reader is not narrowed at all. A sentinel
#: rather than `None`, because `None` and "an empty list of people" are the two
#: answers here that must never be confused: one means everybody, the other
#: means nobody, and they differ by one falsy check.
UNRESTRICTED = object()


def visible_employees(roles, employee, reports):
	"""Whose corrections this reader may see.

	Pure — no `frappe`, so the rule can be argued about without a site, the way
	`rules.py` is (CLAUDE.md §3). Everything below this function is plumbing.

	`roles`     what the site says this user holds
	`employee`  their own `Employee` name, or "" if they have no employee record
	`reports`   the `Employee` names whose `reports_to` is them

	Returns `UNRESTRICTED`, or a sorted tuple of `Employee` names — possibly
	empty, which means this reader sees nothing.
	"""
	roles = set(roles or ())

	if roles & UNRESTRICTED_ROLES:
		return UNRESTRICTED
	if roles & COMPANY_SCOPED_ROLES:
		return UNRESTRICTED

	allowed = set()

	# An approver sees the people who report to them. Direct reports only —
	# `approver_type_for` decides "Reporting Manager" from whether `reports_to`
	# is set at all, so the two agree at one level and would stop agreeing at
	# two. Whether a manager's manager should see the same queue is a real
	# question and not one to answer by accident here.
	if "Manna Attendance Approver" in roles:
		allowed.update(reports or ())

	# Anybody with an employee record sees their own, whatever else they hold.
	# Including an approver: their own correction is routed to HR and they may
	# not decide it, but not being able to *read* the request you raised is a
	# system people work around by raising it again.
	if employee:
		allowed.add(employee)

	return tuple(sorted(allowed))


def sql_condition(visible, table="`tabEmployee Attendance Regularization`"):
	"""`visible_employees`' answer as an SQL fragment for Frappe to AND in.

	Pure, and separate from the rule above so the rule can be read without SQL
	in the way of it.
	"""
	if visible is UNRESTRICTED:
		return ""
	if not visible:
		# Nobody. Not an empty string — an empty string is Frappe's "no
		# restriction", so returning one here would turn "this reader sees
		# nothing" into "this reader sees everything" with no error anywhere.
		return "1 = 0"

	names = ", ".join(_quote(name) for name in visible)
	return f"{table}.`employee` in ({names})"


def _quote(value):
	"""One `Employee` name as a SQL literal.

	These are document names — `HR-EMP-00001` — and not user input, but they
	reach here through `reports_to`, which is a field somebody can edit. A
	quoting function is three lines and the alternative is a place where an
	apostrophe changes the meaning of a permission clause.
	"""
	return "'" + str(value).replace("\\", "\\\\").replace("'", "''") + "'"


# ---------------------------------------------------------------- the hooks ---


def _context(user):
	"""What the site says about this reader. The only part that needs frappe."""
	import frappe

	user = user or frappe.session.user
	roles = frappe.get_roles(user)
	from manna_hr import applogin_site

	employee = applogin_site.employee_of(user)
	reports = (
		frappe.get_all("Employee", filters={"reports_to": employee}, pluck="name")
		if employee
		else []
	)
	return roles, employee, reports


# -------------------------------------------------------------- corrections ---
#
# **A correction goes to its employee's company** (HR, 30 November 2026). Group
# HR sees and decides every one; a login locked to a company — a User
# Permission on `Company`, the one per-company scope this site has (CLAUDE.md
# §5) — sees and decides only that company's; nobody from another company does
# either. The four company logins hold `HR Manager`, so before this they were
# "the whole group" here, and only Frappe's own user permission stood between
# them and another company's queue — a permission that, with strict user
# permissions off, lets every row with an empty `company` through.
#
# **A Company permission alone decides nothing.** ERPNext writes one for every
# Employee that has a login, so it is how the phone app's users look too. What
# makes somebody a decider is an HR role; the lock only says which company.

#: Roles that decide corrections for a whole company, or the group when the
#: login carries no Company lock.
HR_ROLES = frozenset({"HR Manager", "HR User", "System Manager"})
APPROVER_ROLE = "Manna Attendance Approver"


class CorrectionScope(tuple):
	"""Whose corrections a reader sees and decides. Built by `correction_scope`.

	`everything`  group HR: every company
	`companies`   the companies this login decides for
	`reports`     employees whose corrections this approver decides
	`own`         their own Employee — seen, never decided
	"""

	__slots__ = ()

	def __new__(cls, everything=False, companies=(), reports=(), own=""):
		return tuple.__new__(cls, (bool(everything), frozenset(companies), frozenset(reports), own or ""))

	everything = property(lambda self: self[0])
	companies = property(lambda self: self[1])
	reports = property(lambda self: self[2])
	own = property(lambda self: self[3])


def companies_from(user_permissions, doctype=DOCTYPE):
	"""The companies a login is locked to, from Frappe's `get_user_permissions`.

	A User Permission can be narrowed to one doctype (`applicable_for`); one
	narrowed to some other doctype does not lock this one.
	"""
	return frozenset(
		p.get("doc")
		for p in (user_permissions or ())
		if p.get("doc") and (not p.get("applicable_for") or p.get("applicable_for") == doctype)
	)


def correction_scope(roles, employee, companies, reports=(), own_company=""):
	"""Whose corrections this reader sees and decides. Pure — see the section head.

	`roles`        what the site says this user holds
	`employee`     their own Employee, or ""
	`companies`    the companies their User Permissions lock them to
	`reports`      `(employee, company)` for everybody whose `reports_to` is them
	`own_company`  the company on their own Employee record

	Rounds to nobody: a reader it cannot place sees their own and nothing else.
	"""
	roles = set(roles or ())
	companies = frozenset(c for c in (companies or ()) if c)

	if "Administrator" in roles:
		return CorrectionScope(everything=True, own=employee)

	if roles & HR_ROLES:
		# No lock is group HR — the reading Frappe itself gives an HR role with
		# no Company permission, so the two never disagree about who sees what.
		if not companies:
			return CorrectionScope(everything=True, own=employee)
		return CorrectionScope(companies=companies, own=employee)

	if APPROVER_ROLE in roles:
		# A reporting manager decides their own reports, and only those in their
		# own company: a `reports_to` across companies is a line on a chart, and
		# HR's rule is that nobody from another company decides.
		mine = companies or ({own_company} if own_company else frozenset())
		return CorrectionScope(
			reports=(name for name, company in (reports or ()) if company and company in mine),
			own=employee,
		)

	return CorrectionScope(own=employee)


def correction_company(row_company, employee_company):
	"""The company a correction goes to: its own, else its employee's.

	Rows raised before the controller set `company` explicitly may hold none,
	and a row with no company must not fall out of its company's queue.
	"""
	return row_company or employee_company or ""


def may_see_correction(scope, employee, company):
	if scope.everything:
		return True
	if company and company in scope.companies:
		return True
	return bool(employee) and (employee in scope.reports or employee == scope.own)


def may_decide_correction(scope, employee, company):
	"""Seeing, less your own. Signing off your own attendance is not an approval,
	whoever you are — `regularization._guard_self_approval` says the same."""
	if employee and employee == scope.own:
		return False
	if scope.everything:
		return True
	if company and company in scope.companies:
		return True
	return bool(employee) and employee in scope.reports


def decision_refusal(scope, employee, company):
	"""Why this reader may not approve or reject this correction, or ""."""
	if may_decide_correction(scope, employee, company):
		return ""
	if employee and employee == scope.own:
		return "This is your own attendance correction. It goes to HR, not to you."
	if company:
		return (
			"This correction belongs to {0}. It is decided by {0}'s own users and by group HR, "
			"not from another company.".format(company)
		)
	return "This correction is not one you decide."


#: Who decides an office employee's corrections (HR, 23 December 2026): the HR
#: office's own login, whichever company the person is in. Lower case, like
#: `leavedecide.DECIDES_OVER_MARKED_DAYS`. Copied in
#: client/src/lib/correctionscope.js, pinned by a test.
OFFICE_DECIDERS = frozenset({"hr@mannarubber.com", "administrator"})


def office_refusal(user, tagged):
	"""Why `user` may not decide a correction for somebody with this Office tag, or "".

	The tag alone (`leavepolicy.OFFICE_FIELD`), not the office designations
	`is_office` also counts: HR gave this rule to the people it tags, and an
	untagged person's company goes on deciding theirs.
	"""
	if str(tagged or 0).strip() != "1" or str(user or "").strip().lower() in OFFICE_DECIDERS:
		return ""
	return "This is office staff. Their attendance corrections are decided only by hr@mannarubber.com."


def office_leave_refusal(user, tagged):
	"""Why `user` may not approve, reject or cancel this person's leave, or "".

	The same people and the same login as `office_refusal` (HR, 30 December
	2026): a company's login sees the application and decides nothing on it.
	"""
	if not office_refusal(user, tagged):
		return ""
	return "This is office staff. Their leave is decided only by hr@mannarubber.com."


def office_tag_of(employee):
	"""The Office tick on an Employee, 0 on a site that has not got the field yet."""
	import frappe

	from manna_hr.leavepolicy import OFFICE_FIELD

	if not employee or not frappe.get_meta("Employee").has_field(OFFICE_FIELD):
		return 0
	return frappe.db.get_value("Employee", employee, OFFICE_FIELD) or 0


def correction_sql(scope, table="`tabEmployee Attendance Regularization`"):
	"""`correction_scope`'s answer as an SQL fragment for Frappe to AND in.

	A row with no `company` is matched by its employee's company, as
	`correction_company` reads it. Nothing to match is `"1 = 0"`, never `""` —
	an empty string is Frappe's "no restriction".
	"""
	if scope.everything:
		return ""
	parts = []
	if scope.companies:
		names = ", ".join(_quote(c) for c in sorted(scope.companies))
		parts.append(f"{table}.`company` in ({names})")
		parts.append(
			f"(ifnull({table}.`company`, '') = '' and {table}.`employee` in "
			f"(select `name` from `tabEmployee` where `company` in ({names})))"
		)
	people = set(scope.reports)
	if scope.own:
		people.add(scope.own)
	if people:
		parts.append(f"{table}.`employee` in ({', '.join(_quote(n) for n in sorted(people))})")
	if not parts:
		return "1 = 0"
	return "(" + " or ".join(parts) + ")"


def correction_scope_of(user=None):
	"""`correction_scope` for a login on this site. The only part that needs frappe."""
	import frappe
	from frappe.permissions import get_user_permissions

	from manna_hr import applogin_site

	user = user or frappe.session.user
	roles = frappe.get_roles(user)
	companies = companies_from((get_user_permissions(user) or {}).get("Company"))
	employee = applogin_site.employee_of(user)
	own_company = frappe.db.get_value("Employee", employee, "company") if employee else ""
	reports = (
		frappe.get_all("Employee", filters={"reports_to": employee}, fields=["name", "company"], as_list=True)
		if employee and APPROVER_ROLE in roles
		else []
	)
	return correction_scope(roles, employee, companies, reports, own_company or "")


def company_of_correction(doc):
	"""The company `doc` goes to, reading its employee when the row holds none —
	as on a create, which is checked before Frappe fetches `company`."""
	import frappe

	company = doc.get("company") if doc else ""
	if company or not doc or not doc.get("employee"):
		return company or ""
	return correction_company("", frappe.db.get_value("Employee", doc.get("employee"), "company"))


def regularization_query(user=None):
	"""`permission_query_conditions` — narrows every list read of the doctype.

	Reached by the desk list, the REST list endpoint, `frappe.get_all`, and so
	by the register report and by the dashboard's queue. One rule, every path.
	"""
	return correction_sql(correction_scope_of(user))


def regularization_has_permission(doc, ptype=None, user=None):
	"""`has_permission` — the same rule for one document.

	Without this, a row hidden from the list is still readable by URL, and a
	list that hides what a link reveals is worse than one that hides nothing:
	it reads as private. Seeing is enough to write — a person edits their own
	Draft — and an approval or a rejection is held to `decision_refusal` by the
	controller, whoever saves it.
	"""
	scope = correction_scope_of(user)
	if scope.everything:
		return True
	return bool(doc) and may_see_correction(scope, doc.get("employee"), company_of_correction(doc))


# ------------------------------------------------------------------ letters ---

LETTER_DOCTYPE = "Employee Letter"


def letter_query(user=None):
	"""`permission_query_conditions` for `Employee Letter`.

	The same rule with one deliberate difference: **an approver does not see
	their reports' letters.** They see their reports' *corrections*, because
	deciding one is their job. A letter is not — it can carry a salary, a
	warning or a reason for leaving, and the fact that somebody signs off your
	attendance does not make those theirs to read.

	So: HR sees all, everybody else sees their own.
	"""
	roles, employee, _reports = _context(user)
	return sql_condition(
		visible_employees(roles, employee, []),
		table=f"`tab{LETTER_DOCTYPE}`",
	)


def letter_has_permission(doc, ptype=None, user=None):
	"""The same rule for one letter, so a hidden row is not an open URL."""
	roles, employee, _reports = _context(user)
	visible = visible_employees(roles, employee, [])
	if visible is UNRESTRICTED:
		return True
	return bool(doc) and doc.get("employee") in visible


# ---------------------------------------------------------------- documents ---

DOCUMENT_DOCTYPE = "Employee Document"


def document_query(user=None):
	"""`permission_query_conditions` for `Employee Document`.

	**This is the one that would have leaked worst.** Before the register
	existed a passport number was a field on `Employee`, and Frappe's own
	Employee permissions decided who saw it. Moving documents into rows of their
	own moved them out from under that, and the doctype grants `read` to
	`Employee` so a person can see their own file — which without this reads as
	*everybody's* file. A hundred and thirty-nine passport numbers, every visa,
	every residence card, listed to anyone with a login.

	Same shape as letters, and for a sharper version of the same reason: an
	approver signs off attendance, and that does not make somebody's passport
	theirs to read. HR sees all; everybody else sees their own.
	"""
	roles, employee, _reports = _context(user)
	return sql_condition(
		visible_employees(roles, employee, []),
		table=f"`tab{DOCUMENT_DOCTYPE}`",
	)


def document_has_permission(doc, ptype=None, user=None):
	"""The same rule for one document, so a hidden row is not an open URL."""
	roles, employee, _reports = _context(user)
	visible = visible_employees(roles, employee, [])
	if visible is UNRESTRICTED:
		return True
	return bool(doc) and doc.get("employee") in visible


# -------------------------------------------------------------- assignments ---

ASSIGNMENT_DOCTYPE = "Asset Assignment"


def assignment_query(user=None):
	"""`permission_query_conditions` for `Asset Assignment`.

	Same shape as letters and documents, and the reason is narrower than either:
	a handover row carries a recovery amount, which is a sum of money somebody
	is being asked to pay. `Employee` holds `read` on the doctype so a person
	can see what is out in their own name; without this line that is what
	everybody owes, listed to anyone with a login.
	"""
	roles, employee, _reports = _context(user)
	return sql_condition(
		visible_employees(roles, employee, []),
		table=f"`tab{ASSIGNMENT_DOCTYPE}`",
	)


def assignment_has_permission(doc, ptype=None, user=None):
	"""The same rule for one handover, so a hidden row is not an open URL."""
	roles, employee, _reports = _context(user)
	visible = visible_employees(roles, employee, [])
	if visible is UNRESTRICTED:
		return True
	return bool(doc) and doc.get("employee") in visible


# ------------------------------------------------------- own-record doctypes ---
#
# Four more rows keyed to `employee`, and one rule between them: a person sees
# their own, HR sees everybody's, and nobody else sees anything. The reporting
# manager is deliberately **not** given a window here the way they have one on
# corrections — a loan, a survey answer and a request to correct a date of birth
# are not their manager's business, and signing off somebody's attendance does
# not make them so.
#
# `Employee Survey Response` is the sharpest of the four. On an anonymous survey
# the `employee` column is empty, so `sql_condition` matches nothing and a
# non-HR reader sees none of them — including their own. That is the right
# answer: on an anonymous survey there is no "their own" to show, and a view
# that could pick one out would be the anonymity gone.

OWN_RECORD_DOCTYPES = (
	"Employee Loan Application",
	"Employee Loan Repayment",
	"Employee Survey Response",
	"Employee Profile Change Request",
)


def _own_record_query(doctype, user=None):
	roles, employee, _reports = _context(user)
	return sql_condition(visible_employees(roles, employee, []), table=f"`tab{doctype}`")


def _own_record_has_permission(doc, user=None):
	roles, employee, _reports = _context(user)
	visible = visible_employees(roles, employee, [])
	if visible is UNRESTRICTED:
		return True
	return bool(doc) and doc.get("employee") in visible


def loan_application_query(user=None):
	return _own_record_query("Employee Loan Application", user)


def loan_application_has_permission(doc, ptype=None, user=None):
	return _own_record_has_permission(doc, user)


def loan_repayment_query(user=None):
	return _own_record_query("Employee Loan Repayment", user)


def loan_repayment_has_permission(doc, ptype=None, user=None):
	return _own_record_has_permission(doc, user)


def survey_response_query(user=None):
	return _own_record_query("Employee Survey Response", user)


def survey_response_has_permission(doc, ptype=None, user=None):
	return _own_record_has_permission(doc, user)


def profile_change_query(user=None):
	return _own_record_query("Employee Profile Change Request", user)


def profile_change_has_permission(doc, ptype=None, user=None):
	return _own_record_has_permission(doc, user)
