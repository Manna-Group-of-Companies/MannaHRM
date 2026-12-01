"""A half day of leave with less than half a day left is half a day without pay.

Asked for by HR, 1 December 2026: a half day comes off Casual Leave, and when
there is none it is a salary cut. hrms did neither — it refused the application
with "Insufficient leave balance", so the request never reached the approver at
all and the half day was simply missing from the month.

So an application for **one half day**, of a type with a balance, whose balance
is under half a day, is filed as **Leave Without Pay** instead, still a draft
for the approver to decide. The type asked for and the balance found go on the
description, so the approver sees what was asked and why it changed.

Only the half day. A whole day or a range short of balance is still hrms's
refusal here: splitting one is the fleet relay's job for drivers, and for
everybody else it is a choice the person makes, not one to make for them.

Pure — no `frappe` import. `halfday_site.before_validate` is the half that
reads the site.
"""

#: Above this the half day is paid. hrms's own measure of a half day.
HALF = 0.5

#: What HR named the unpaid type on this site; any `is_lwp` type will do.
LWP = "Leave Without Pay"


def _day(d):
	return str(d or "")[:10]


def goes_unpaid(half_day, from_date, to_date, is_lwp, balance):
	"""Whether a draft application must be filed as Leave Without Pay.

	`balance` is hrms's balance for consumption of the type asked for, or None
	when the site would not say — and then the application is left as asked,
	for hrms to measure: a guess that turns somebody's paid leave into a cut
	is the expensive mistake (CLAUDE.md §4).
	"""
	if not half_day or is_lwp or balance is None:
		return False
	if _day(from_date) != _day(to_date):
		return False
	return float(balance) < HALF


def unpaid_type(lwp_types):
	"""The type to file it as: Leave Without Pay by name, else any `is_lwp` type, else None."""
	types = list(lwp_types or [])
	if LWP in types:
		return LWP
	return types[0] if types else None


def described(description, asked, balance):
	"""The application's description with why it is unpaid in front."""
	left = "no {0} left".format(asked) if float(balance) <= 0 else "only {0:g} day of {1} left".format(float(balance), asked)
	why = "Half day: {0}, so Leave Without Pay.".format(left)
	rest = str(description or "").strip()
	return why + ("\n" + rest if rest else "")
