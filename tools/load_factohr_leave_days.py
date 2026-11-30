"""Factor HR's November Casual Leave days, onto the live site as Leave Applications.

    python tools/load_factohr_leave_days.py data/factohr/leave-availed-2026-11.psv                 # report only
    python tools/load_factohr_leave_days.py data/factohr/leave-availed-2026-11.psv --code MRP-293 --apply
    python tools/load_factohr_leave_days.py data/factohr/leave-availed-2026-11.psv --apply

The file is Factor HR's Leave Availed Detail Report (Leave → Reports, 1–30
November 2026, Active), one row per leave day: `code|name|doc|date|type|day|remark`,
`type` CL or LWP, `day` F, H1 or H2. It lives in data/, which is gitignored.

## Why this exists

`load_factohr_leave.py` made everybody's Casual Leave *balance* on 30
November Factor HR's. The balance already has November's leave taken out of
it, but the days themselves never came across, so a day Factor HR paid as
Casual Leave reads Absent here and payroll would cut it.

## What it does

For each Casual Leave day on a day the site holds the person **Absent, or no
attendance at all**, an approved, submitted Leave Application — hrms then
turns the Absent into On Leave (a half day into Half Day) itself; this never
writes `Attendance`. Both halves of one day become one full day.

The balance must not move: Factor HR's number already counts these days. So
each person's allocation first gets the same days back through hrms's own
`allocate_leaves_manually`, dated 1 November so the applications pass hrms's
balance check on their own dates, and any day the site then refuses is taken
back out the same way. The 30 November balance is read before and after and
must be the same.

**Left, and listed:**

- a day the site holds Present — hrms refuses leave on a Present day, and the
  site's attendance says the person worked it. These are Factor HR's
  "less work duration" deductions; the balance already carries them.
- Leave Without Pay — an Absent day already costs the same pay here, and on a
  Present day it would cut pay the site does not cut. That is HR's call, not
  a migration's.
- a day that already has a leave application on the site.

Safe to run twice: every application it makes says `MARK` in its
description, and a day that already holds leave is skipped.
"""

import argparse
import csv
import json
import sys
import urllib.error
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from load_factohr_leave import BASE, KEY, SECRET, balance_on, call, listing, refused

LEAVE = "Casual Leave"
UNPAID = "Leave Without Pay"
MARK = "Factor HR, November 2026"
MONTH = ("2026-11-01", "2026-11-30")


def read_days(path):
	"""(code, iso date) → {days, half, docs, remarks}, Casual Leave only, halves of one day merged;
	and the (code, iso date) pairs on which Factor HR cut something as Leave Without Pay."""
	out, unpaid = {}, set()
	for r in csv.DictReader(Path(path).read_text(encoding="utf-8-sig").splitlines(), delimiter="|"):
		iso = datetime.strptime(r["date"], "%d-%b-%y").date().isoformat()
		key = (r["code"].strip().upper(), iso)
		if r["type"] == "LWP":
			unpaid.add(key)
		if r["type"] != "CL":
			continue
		d = out.setdefault(key, dict(name=r["name"], days=0.0, docs=[], remarks=[]))
		d["days"] = min(1.0, d["days"] + (1.0 if r["day"] == "F" else 0.5))
		if r["doc"]:
			d["docs"].append(r["doc"])
		if r["remark"] and r["remark"] != "rule":
			d["remarks"].append(r["remark"].lstrip("*"))
	return out, unpaid


def describe(d):
	said = "applied in Factor HR, no. {0}".format(", ".join(d["docs"])) if d["docs"] else "Factor HR attendance policy"
	return "{0} — {1}{2}".format(MARK, said, ": " + "; ".join(d["remarks"]) if d["remarks"] else "")


def main():
	p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
	p.add_argument("file", help="Factor HR's Leave Availed Detail Report, code|name|doc|date|type|day|remark")
	p.add_argument("--code", action="append", help="only this Emp Code; repeatable — try one first")
	p.add_argument("--with-unpaid-half", action="store_true",
		help="on a day Factor HR split half Casual Leave, half Leave Without Pay, add both halves (HR, 30 November 2026)")
	p.add_argument("--apply", action="store_true", help="write; without it nothing is")
	args = p.parse_args()

	if not KEY or not SECRET:
		print("No credentials: set ERP_KEY and ERP_SECRET, or API_Key and API_Secret in client/.env.")
		return 2
	me = call("GET", "/api/method/frappe.auth.get_logged_user")["message"]

	days, unpaid = read_days(args.file)
	if args.code:
		want = {c.strip().upper() for c in args.code}
		days = {k: v for k, v in days.items() if k[0] in want}
	print("site: {0}\nFactor HR: {1} Casual Leave days in November, {2} people\n".format(
		BASE, sum(v["days"] for v in days.values()), len({k[0] for k in days})))

	emps = listing("Employee", ["name", "employee_number", "employee_name", "company", "leave_approver", "reports_to", "user_id"], [])
	by_code = defaultdict(list)
	for e in emps:
		by_code[(e["employee_number"] or "").strip().upper()].append(e)
	users = {e["name"]: e["user_id"] for e in emps}
	att = {(a["employee"], a["attendance_date"]): a["status"] for a in listing("Attendance",
		["employee", "attendance_date", "status"], [["attendance_date", "between", list(MONTH)], ["docstatus", "=", 1]])}
	held = defaultdict(list)
	for a in listing("Leave Application", ["name", "employee", "from_date", "to_date", "leave_type"],
			[["to_date", ">=", MONTH[0]], ["from_date", "<=", MONTH[1]], ["docstatus", "!=", 2]]):
		held[a["employee"]].append(a)
	allocs = {a["employee"]: a for a in listing("Leave Allocation", ["name", "employee", "from_date", "to_date"], [
		["leave_type", "=", LEAVE], ["docstatus", "=", 1], ["from_date", "<=", MONTH[0]], ["to_date", ">=", MONTH[1]]])}
	# An allocation that starts in November covers the month as well as one that starts before it.
	for a in listing("Leave Allocation", ["name", "employee", "from_date", "to_date"], [
		["leave_type", "=", LEAVE], ["docstatus", "=", 1], ["from_date", "between", list(MONTH)], ["to_date", ">=", MONTH[1]]]):
		allocs.setdefault(a["employee"], a)

	plan, present, already, missing, no_alloc, split = defaultdict(list), [], [], [], [], []
	for (code, iso), d in sorted(days.items()):
		hits = by_code.get(code, [])
		if len(hits) != 1:
			missing.append((code, d["name"], iso, len(hits)))
			continue
		e = hits[0]
		on = [a["name"] for a in held[e["name"]] if a["from_date"] <= iso <= a["to_date"]]
		if on:
			already.append((code, e["employee_name"], iso, ", ".join(on)))
			continue
		status = att.get((e["name"], iso))
		if status not in (None, "Absent"):
			present.append((code, e["employee_name"], iso, d["days"], status))
			continue
		if e["name"] not in allocs:
			no_alloc.append((code, e["employee_name"], iso))
			continue
		# hrms marks the half a leave does not cover Present, so on a day Factor HR
		# cut the other half as unpaid the leave alone would pay a half Factor HR did not.
		half_unpaid = d["days"] < 1 and (code, iso) in unpaid
		if half_unpaid and not args.with_unpaid_half:
			split.append((code, e["employee_name"], iso, status or "none"))
			continue
		plan[e["name"]].append(dict(code=code, iso=iso, status=status or "none", unpaid=half_unpaid, **d))

	total = sum(r["days"] for rows in plan.values() for r in rows)
	print("To add: {0} days on {1} dates, {2} people\n".format(total, sum(len(v) for v in plan.values()), len(plan)))
	name = {e["name"]: e for e in emps}
	for emp, rows in sorted(plan.items(), key=lambda kv: kv[1][0]["code"]):
		e = name[emp]
		print("  {0:<10} {1:<26} {2:<40} {3}".format(rows[0]["code"], e["employee_name"][:26], e["company"][:40],
			"  ".join("{0} {1}{2}{3}".format(r["iso"][8:], "½" if r["days"] < 1 else "1", "+½ unpaid" if r["unpaid"] else "",
				"*" if r["docs"] else "") for r in rows)))
	print("\n  (½ a half day, * applied for in Factor HR by the person; the rest Factor HR's attendance policy)")

	def section(title, rows, fmt):
		if rows:
			print("\n{0} ({1}):".format(title, len(rows)))
			for row in rows:
				print("    " + fmt(row))

	section("Present on the site that day — hrms refuses leave on it, left", present,
		lambda r: "{0} {1} {2} · {3} day · site {4}".format(*r))
	section("Half Casual Leave, half Leave Without Pay in Factor HR — held for HR", split,
		lambda r: "{0} {1} {2} · site {3}".format(*r))
	section("Already holds leave on the site that day — left", already, lambda r: "{0} {1} {2} · {3}".format(*r))
	section("Not on the site as one employee — left", missing, lambda r: "{0} {1} {2} · {3} matches".format(*r))
	section("No Casual Leave allocation covering November — left", no_alloc, lambda r: "{0} {1} {2}".format(*r))

	if not args.apply:
		print("\nDry run. Nothing was written; --apply adds {0} application(s) for {1} people.".format(
			sum(len(v) for v in plan.values()), len(plan)))
		return 0

	def allocate(alloc, n):
		call("POST", "/api/method/run_doc_method", {
			"dt": "Leave Allocation", "dn": alloc["name"], "method": "allocate_leaves_manually",
			"args": json.dumps({"new_leaves": n, "from_date": max(alloc["from_date"], MONTH[0])}),
		})

	made, wrong = 0, []
	for emp, rows in sorted(plan.items(), key=lambda kv: kv[1][0]["code"]):
		e, alloc = name[emp], allocs[emp]
		before = balance_on(emp, MONTH[1])
		give = sum(r["days"] for r in rows)
		try:
			allocate(alloc, give)
		except urllib.error.HTTPError as exc:
			print("  REFUSED {0} {1}: the allocation would not take {2} — {3}".format(rows[0]["code"], e["employee_name"], give, refused(exc)))
			continue
		approver = e["leave_approver"] or users.get(e["reports_to"]) or me
		back = 0.0
		for r in rows:
			doc = dict(employee=emp, leave_type=LEAVE, company=e["company"], from_date=r["iso"], to_date=r["iso"],
				half_day=1 if r["days"] < 1 else 0, status="Approved", posting_date=r["iso"],
				description=describe(r), follow_via_email=0, leave_approver=approver, docstatus=1)
			if r["days"] < 1:
				doc["half_day_date"] = r["iso"]
			try:
				got = call("POST", "/api/resource/Leave%20Application", doc)["data"]["name"]
				made += 1
				print("  added   {0} {1} {2} {3} → {4}".format(r["code"], e["employee_name"], r["iso"], r["days"], got))
			except urllib.error.HTTPError as exc:
				back += r["days"]
				print("  REFUSED {0} {1} {2}: {3}".format(r["code"], e["employee_name"], r["iso"], refused(exc)))
				continue
			if r["unpaid"]:
				# Second, and it must be: hrms points the day's Attendance at the
				# last leave written, and only a Leave Without Pay there cuts the half.
				# It needs no allocation and moves no Casual Leave balance.
				unpaid_doc = dict(doc, leave_type=UNPAID, description="{0} — the other half, unpaid in Factor HR".format(MARK))
				try:
					got = call("POST", "/api/resource/Leave%20Application", unpaid_doc)["data"]["name"]
					made += 1
					print("  added   {0} {1} {2} 0.5 unpaid → {3}".format(r["code"], e["employee_name"], r["iso"], got))
				except urllib.error.HTTPError as exc:
					print("  REFUSED {0} {1} {2} unpaid half — the day now pays it: {3}".format(r["code"], e["employee_name"], r["iso"], refused(exc)))
		if back:
			allocate(alloc, -back)
		after = balance_on(emp, MONTH[1])
		if abs(after - before) > 0.001:
			wrong.append(emp)
			print("  BALANCE MOVED {0} {1}: {2} before, {3} now".format(rows[0]["code"], e["employee_name"], before, after))
	print("\n{0} application(s) added{1}.".format(made, "; {0} balance(s) moved, listed above".format(len(wrong)) if wrong else ", every balance as it was"))
	return 1 if wrong else 0


if __name__ == "__main__":
	sys.exit(main())
