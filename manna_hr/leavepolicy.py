"""Casual Leave: one day a month, and what is not taken carries on.

The rule, as HR gave it on 24 September 2026: an employee earns one leave a
month, and a month in which they take none adds it to the next. It is also
what Factor HR's own numbers say — 66 people held exactly 8.0 days of Casual
Leave at the end of August, which is one a month from January
(docs/FACTOHR_SCREENS.md §4).

This is hrms's **Earned Leave**, not something built here: a Leave Type with a
monthly frequency, a Leave Policy granting twelve a year, and hrms's daily
scheduler adding one to every open allocation on the first of the month. The
carry within the year is free — an earned-leave allocation only ever grows, and
a day not taken is simply still in it. The carry *across* years is
`is_carry_forward` plus a new assignment each January with `carry_forward` set.

**Who gets it: whoever is ticked for it** — `Employee.custom_casual_leave`
(CASUAL_LEAVE_FIELD). Decided 25 November 2026 for the move off Factor HR on
1 December: everybody Factor HR gives Casual Leave keeps it, 77 people across
the office and the floor. It replaces HR's rule of 2 October (office staff,
supervisors and drivers, read off the designation), which would have taken it
from 45 of them. A tick rather than a designation list because the people are
the decision, not their job titles; HR ticks a new joiner on Create Employee.
See `gets_casual_leave`.

Pure values and date arithmetic, no `frappe` — the same file is read by
`install.py` on a bench and by `tools/setup_monthly_leave.py` against the live
site, so the two cannot describe different leave.
"""

import re
from datetime import date, timedelta

LEAVE_TYPE_NAME = "Casual Leave"

#: The Employee tick that says somebody gets Casual Leave. `install.py` makes it.
CASUAL_LEAVE_FIELD = "custom_casual_leave"


def gets_casual_leave(ticked):
	"""Whether an Employee whose CASUAL_LEAVE_FIELD reads `ticked` gets Casual Leave.

	Frappe hands a Check back as 0/1, a string from some reads, or None when the
	field is not on the site yet — and None is a no: until HR has ticked
	somebody, nothing says they get paid days.
	"""
	try:
		return int(str(ticked or 0).strip() or 0) == 1
	except ValueError:
		return False


def casual_leave_refusal(ticked, who="This employee"):
	"""Why `who` cannot be given Casual Leave, or None when they can.

	One sentence, used by the server's refusal and the tool's report alike, so
	HR reads the same reason wherever they meet it.
	"""
	if gets_casual_leave(ticked):
		return None
	return ("{0} is not ticked for {1}. Tick {1} on their employee record first "
		"(Attendance Rules).").format(who, LEAVE_TYPE_NAME)


#: The office, the supervisors and the drivers, as HR named them on 2 October
#: 2026. **No longer who gets Casual Leave** (that is the tick, above). Kept for
#: what still asks "is this an office job": Sunday leave is office-only, and the
#: company chart draws the office apart from the floor.
CASUAL_LEAVE_GROUPS = ("Office", "Supervisor", "Driver")

#: A designation with one of these words in it is that group, however it is
#: spelled around the word — `SHIFT SUPERVISOR` and `QUALITY/PRODUCTION
#: SUPERVISOR` both, and a `SENIOR DRIVER` nobody has hired yet.
DESIGNATION_WORDS = (("SUPERVISOR", "Supervisor"), ("DRIVER", "Driver"))

#: The office designations, spelled as Factor HR's Employee Detail spells them
#: (2 October 2026), compared without regard to case or spacing.
#:
#: **Designation, not shift and not department, because neither of those says
#: it.** Five managers — purchase, accounts, audit, a shop, export sales — are
#: on an `Other location` shift rather than an Office one, and three
#: production managers sit in the Production department beside 117 people on
#: the floor. Designation is the one field that names the job.
#:
#: Until 25 November 2026 a designation missing from here got no Casual Leave.
#: Now it only means the job is not an office one (Sunday leave, the chart).
OFFICE_DESIGNATIONS = frozenset({
	"ACCOUNTANT",
	"ACCOUNTS MANAGER",
	"ASST.MANAGER-ACCOUNTS",
	"AUDIT IN-CHARGE",
	"BRANCH ACCOUNTANT",
	"BRANCH MANAGER",
	"GENERAL MANAGER",
	"H.R MANAGER",
	"HEAD, MAINTENANCE",
	"LAB ASSISTANT",
	"MANAGER-INTERNATIONAL SALES&MKTG",
	"OPERATIONS INCHARGE",
	"PRODUCTION ACCOUNTANT",
	"PRODUCTION MANAGER",
	"PURCHASE MANAGER",
	"SHOP MANAGER",
	"SHOP SALESMAN",
	"STACK DEVELOPER",
	"STORES IN-CHARGE",
	"VICE PRESIDENT-OPERATIONS",
})


def _designation_key(designation):
	return re.sub(r"\s+", " ", str(designation or "")).strip().upper()


def casual_leave_group(designation):
	"""Which of CASUAL_LEAVE_GROUPS a designation is, or None for nobody's.

	A supervisor or a driver by the word in it, an office job by the list.
	A blank designation is None: until somebody has said what the job is,
	nothing says it is one that gets leave.
	"""
	key = _designation_key(designation)
	if not key:
		return None
	for word, group in DESIGNATION_WORDS:
		if re.search(r"\b" + word + r"\b", key):
			return group
	return "Office" if key in OFFICE_DESIGNATIONS else None


#: Twelve a year is what hrms is given; it divides by the frequency itself, so
#: "one a month" is this number and `earned_leave_frequency`, never a 1 typed
#: anywhere else.
ANNUAL_ALLOCATION = 12

#: The fields that make `Casual Leave` monthly. Only these are compared and
#: written on a site that already has the type, so anything else HR set on it
#: — a colour, `include_holiday`, an approver rule — is left alone.
LEAVE_TYPE = {
	"leave_type_name": LEAVE_TYPE_NAME,
	"is_earned_leave": 1,
	"earned_leave_frequency": "Monthly",
	# On the 1st rather than the last day: a person who has worked a month is
	# owed its leave from the morning after, not from the last evening of it.
	"allocate_on_day": "First Day",
	"is_carry_forward": 1,
	# 0 is hrms for "no cap". Nobody has named a ceiling, and a cap invented
	# here would quietly delete days somebody earned.
	"maximum_carry_forwarded_leaves": 0,
	"max_leaves_allowed": 0,
	"is_lwp": 0,
	"allow_negative": 0,
}

POLICY_TITLE = "Manna Casual Leave — 1 a month"

LEAVE_POLICY = {
	"title": POLICY_TITLE,
	"leave_policy_details": [
		{"leave_type": LEAVE_TYPE_NAME, "annual_allocation": ANNUAL_ALLOCATION},
	],
}

#: The most a month the Create Employee wizard will take. Not a rule HR gave —
#: a ceiling on a typo, so a 10 meant as 1.0 is questioned rather than
#: submitted as 120 days a year.
MAX_PER_MONTH = 5


def policy_title(per_month, leave_type=LEAVE_TYPE_NAME):
	"""The title of the policy that gives `per_month` of `leave_type` a month.

	**One policy per type and rate**, because hrms's earned leave is a property
	of the policy and not of the person: somebody on two a month is somebody on
	a policy of twenty-four a year. The title is how the wizard and this module
	find the same one, so one Casual Leave must come out as POLICY_TITLE
	exactly — the policy already on the site.
	"""
	n = float(per_month)
	return "Manna {0} — {1} a month".format(leave_type, int(n) if n == int(n) else n)


def leave_policy(per_month, leave_type=LEAVE_TYPE_NAME):
	"""The Leave Policy that gives `per_month` of `leave_type` a month."""
	n = float(per_month)
	return {
		"title": policy_title(n, leave_type),
		"leave_policy_details": [
			# Monthly frequency divides this by twelve, so the year is the only
			# number written anywhere — the same as ANNUAL_ALLOCATION above.
			{"leave_type": leave_type, "annual_allocation": ANNUAL_ALLOCATION * n},
		],
	}


def is_monthly(site_row):
	"""Whether a Leave Type on the site is earned a piece each month.

	What makes "N a month" true. A type that is not is handed its whole year's
	allocation the moment a policy is assigned, so a policy of twenty-four for
	two a month would be twenty-four days on the first morning.
	"""
	return (
		int(float(site_row.get("is_earned_leave") or 0)) == 1
		and site_row.get("earned_leave_frequency") == "Monthly"
	)


def per_month_problem(value):
	"""What is wrong with a leaves-a-month answer, or None when it will do.

	Halves are allowed because hrms deals in half days. Zero is allowed and
	means no Casual Leave at all — a real answer for some contracts, and one
	that writes nothing.
	"""
	try:
		n = float(value)
	except (TypeError, ValueError):
		return "Leaves A Month is not a number."
	if n < 0:
		return "Leaves A Month cannot be negative."
	if n * 2 != int(n * 2):
		return "Leaves A Month goes in half days — 1, 1.5, 2."
	if n > MAX_PER_MONTH:
		return "{0} leaves a month is {1} a year — check the number.".format(
			int(n) if n == int(n) else n, int(ANNUAL_ALLOCATION * n))
	return None


def leave_year(year, start_month=1):
	"""The leave year that starts in `year`, as (first day, last day).

	January by default because that is what Factor HR's 8.0-by-August implies;
	`start_month=4` is the financial year, if HR says so.
	"""
	start = date(year, start_month, 1)
	return start, date(year + 1, start_month, 1) - timedelta(days=1)


def effective_from(year_start, today):
	"""The day an assignment made `today` should start earning from.

	**Not the start of the year when that is already past.** hrms credits every
	month between `effective_from` and today the moment the assignment is
	submitted, so a January start written in September hands everybody nine
	days at once — including the days they already took in Factor HR. Rounds
	toward the current month, whose one day hrms credits immediately; opening
	balances from Factor HR are a separate, deliberate load.
	"""
	if today <= year_start:
		return year_start
	return date(today.year, today.month, 1)


def differs(site_row):
	"""The fields of `LEAVE_TYPE` the site's row does not already hold.

	Numbers are compared as numbers: the site returns `0` for an unset check
	and `0.0` for an unset float, and neither is a difference.
	"""
	out = {}
	for key, want in LEAVE_TYPE.items():
		have = site_row.get(key)
		if isinstance(want, (int, float)):
			try:
				same = float(have or 0) == float(want)
			except (TypeError, ValueError):
				same = False
		else:
			same = (have or "") == want
		if not same:
			out[key] = want
	return out


def month_allocation(employee, ym, days=1):
	"""A Casual Leave allocation for one month only: what lets an absence in a
	month before the policy reached somebody be taken as leave.

	HR moved the absence rule back to 1 September on 6 October 2026, and most
	people's Casual Leave starts 1 October — hrms will not take a September day
	from an allocation that begins in October. One day, the month's own, and no
	carry forward: it is there to pay that month's first absence, and an
	allocation that outlived the month would overlap the policy's own.

	No `leave_policy_assignment`, on purpose: that is what tells Sunday leave
	(`sundayleave.counts`) this is not anybody's first allocation.
	"""
	y, m = (int(x) for x in str(ym).split("-")[:2])
	first = date(y, m, 1)
	last = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
	return {
		"doctype": "Leave Allocation",
		"employee": employee,
		"leave_type": LEAVE_TYPE_NAME,
		"from_date": first.isoformat(),
		"to_date": last.isoformat(),
		"new_leaves_allocated": days,
		"carry_forward": 0,
	}


def needs_month_allocation(absent, allocations, ym):
	"""Who needs `month_allocation` for `ym`: everybody in `absent` (employee →
	their Absent days) with an Absent day in that month and no Casual Leave
	allocation among `allocations` (dicts with employee, from_date, to_date)
	covering it. Sorted, so a dry run and the run after it list the same."""
	first = month_allocation("", ym)
	start, end = first["from_date"], first["to_date"]
	held = {a["employee"] for a in allocations
		if str(a["from_date"])[:10] <= end and str(a["to_date"])[:10] >= start}
	return sorted(e for e, days in absent.items()
		if e not in held and any(start <= str(d)[:10] <= end for d in days))


#: The day Factor HR's Casual Leave balances were read off it, the last day it
#: ran (HR, 30 November 2026). The opening load makes the site's balance on
#: this day equal Factor HR's; December's day comes on the 1st as any month's.
FACTOHR_AS_OF = date(2026, 11, 30)


def opening_load(factohr, site, kept=0, allocated=0, annual=ANNUAL_ALLOCATION):
	"""The days to add to somebody's Casual Leave allocation so the site's
	balance on FACTOHR_AS_OF is Factor HR's, and what stops it, as
	(days, problem). Days is negative where the site holds more.

	`site` is the site's balance that day. `kept` is leave the site gave that
	Factor HR never knew of and is kept on top — Sunday leave. `allocated` is
	the allocation's own days so far, carry-forward left out, which is what
	hrms holds to the year's twelve.

	**Added to the allocation, never as a Leave Adjustment**: hrms allows one
	adjustment per allocation, and Sunday leave needs it (CLAUDE.md §7).

	Two refusals, both rounding toward not writing: past twelve, hrms's
	`allocate_leaves_manually` skips the write *without an error*, so the tool
	would report a load that never happened; below nothing, the allocation
	would hold a negative total, which no screen explains to anybody.
	"""
	days = round(float(factohr) + float(kept) - float(site), 2)
	after = round(float(allocated) + days, 2)
	if after > annual:
		return days, ("would make this year's allocation {0}, past the {1} hrms allows — "
			"it would skip the write and say nothing").format(after, annual)
	if after < 0:
		return days, ("would take the allocation below nothing ({0}) — the site holds leave "
			"Factor HR does not; HR to look at it").format(after)
	return days, None
