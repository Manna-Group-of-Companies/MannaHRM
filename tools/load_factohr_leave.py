"""Factor HR's Casual Leave balances, onto the live site as opening balances.

    python tools/load_factohr_leave.py data/factohr/leave-balance-2026-11-30.psv                 # report only
    python tools/load_factohr_leave.py data/factohr/leave-balance-2026-11-30.psv --code MRP-293 --apply
    python tools/load_factohr_leave.py data/factohr/leave-balance-2026-11-30.psv --apply

    ERP_URL / ERP_KEY / ERP_SECRET in the environment, or API_Key / API_Secret
    in client/.env. Neither is ever printed.

The file is Factor HR's Leave Balance Report (Leave → Reports, As On Date 30
November 2026, Active), one row per person: a delimited file — `|`, `,` or tab
— with at least `code` and `cl_balance` columns. It lives in data/, which is
gitignored, because it names people.

## What it does

For everybody ticked for Casual Leave (`Employee.custom_casual_leave`) it
makes the site's balance on the As On Date equal Factor HR's, by adding the
difference to the Casual Leave allocation that covers that day — hrms's own
`allocate_leaves_manually`, the "Allocate Leaves" button on the allocation.
The difference is negative where the site already credited months Factor HR
had paid out. The arithmetic is `leavepolicy.opening_load`.

**Not a Leave Adjustment.** hrms allows one per allocation and Sunday leave
needs it (CLAUDE.md §7). Sunday leave the site already gave is kept on top of
Factor HR's number: Factor HR never knew of it.

**Matched on Emp Code** (`Employee.employee_number`) and nothing else. A code
not on the site, somebody not ticked, and somebody ticked with no allocation
covering the day are each listed and left; the last needs
`tools/setup_monthly_leave.py --apply` first, run while the As On Date's month
is still this month, so the allocation covers it.

Safe to run twice: the difference is worked out from the site's balance each
time, so a person already loaded is a difference of nothing. Every write is
read back and any balance that is not Factor HR's is said.

Leave Without Pay is not loaded. It has no balance to carry; Factor HR's
figure for it is days already taken.
"""

import argparse
import csv
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from manna_hr import leavepolicy as lp  # noqa: E402
from manna_hr import sundayleave as sl  # noqa: E402

LEAVE = lp.LEAVE_TYPE_NAME


def credentials():
	"""The environment first, as every tool here; else the dashboard's own
	client/.env, so whoever runs the dashboard can run this."""
	key, secret = os.environ.get("ERP_KEY"), os.environ.get("ERP_SECRET")
	url = os.environ.get("ERP_URL")
	env = ROOT / "client" / ".env"
	if (not key or not secret) and env.exists():
		saved = {}
		for line in env.read_text(encoding="utf-8").splitlines():
			m = re.match(r"\s*([A-Za-z_]+)\s*=\s*(.*?)\s*$", line)
			if m:
				saved[m.group(1)] = m.group(2).strip('"').strip("'")
		key, secret = saved.get("API_Key"), saved.get("API_Secret")
		url = url or saved.get("ERP_URL")
	return (url or "https://mannarubber.m.frappe.cloud").rstrip("/"), key, secret


BASE, KEY, SECRET = credentials()


def call(method, path, body=None):
	data = json.dumps(body).encode("utf-8") if body is not None else None
	r = urllib.request.Request(BASE + path, data=data, method=method, headers={
		"Authorization": "token {0}:{1}".format(KEY, SECRET),
		"Accept": "application/json",
		"Content-Type": "application/json",
	})
	with urllib.request.urlopen(r, timeout=60) as f:
		return json.loads(f.read().decode("utf-8"))


def listing(doctype, fields, filters):
	q = urllib.parse.urlencode({"fields": json.dumps(fields), "filters": json.dumps(filters), "limit_page_length": 0})
	return call("GET", "/api/resource/{0}?{1}".format(urllib.parse.quote(doctype), q))["data"]


def balance_on(employee, day):
	q = urllib.parse.urlencode({"employee": employee, "leave_type": LEAVE, "date": str(day)})
	return float(call("GET", "/api/method/hrms.hr.doctype.leave_application.leave_application.get_leave_balance_on?" + q)["message"] or 0)


def refused(exc):
	"""The site's own words, which name the actual problem far better than a code."""
	body = exc.read().decode("utf-8", "replace")
	try:
		msgs = json.loads(json.loads(body).get("_server_messages") or "[]")
		return " ".join(json.loads(m).get("message", "") for m in msgs) or body[:300]
	except Exception:
		return body[:300]


def read_balances(path):
	"""code → (name, Casual Leave balance) off Factor HR's report."""
	text = Path(path).read_text(encoding="utf-8-sig")
	dialect = csv.Sniffer().sniff(text.splitlines()[0], delimiters="|,\t")
	out = {}
	for row in csv.DictReader(text.splitlines(), dialect=dialect):
		code = (row.get("code") or "").strip().upper()
		if code:
			out[code] = ((row.get("name") or "").strip(), float(row.get("cl_balance") or 0))
	return out


def main():
	p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
	p.add_argument("file", help="Factor HR's Leave Balance Report, delimited, with code and cl_balance")
	p.add_argument("--as-of", default=str(lp.FACTOHR_AS_OF), help="the report's As On Date (default %(default)s)")
	p.add_argument("--code", action="append", help="only this Emp Code; repeatable — try one first")
	p.add_argument("--apply", action="store_true", help="write; without it nothing is")
	args = p.parse_args()
	as_of = date.fromisoformat(args.as_of)

	if not KEY or not SECRET:
		print("No credentials: set ERP_KEY and ERP_SECRET, or API_Key and API_Secret in client/.env.")
		return 2
	try:
		call("GET", "/api/method/frappe.auth.get_logged_user")
	except urllib.error.HTTPError as exc:
		print("The site refused the credentials ({0}).".format(exc.code))
		return 2
	except Exception as exc:
		print("Could not reach {0} — {1}".format(BASE, exc))
		return 2

	factohr = read_balances(args.file)
	if args.code:
		want = {c.strip().upper() for c in args.code}
		factohr = {c: v for c, v in factohr.items() if c in want}
	print("site: {0}\nFactor HR: {1} people, Casual Leave as on {2}\n".format(BASE, len(factohr), as_of))

	emps = listing("Employee", ["name", "employee_number", "employee_name", "company", lp.CASUAL_LEAVE_FIELD],
		[["status", "=", "Active"]])
	by_code = defaultdict(list)
	for e in emps:
		by_code[(e["employee_number"] or "").strip().upper()].append(e)

	allocs = {}
	for a in listing("Leave Allocation", ["name", "employee", "from_date", "to_date", "total_leaves_allocated"], [
		["leave_type", "=", LEAVE], ["docstatus", "=", 1],
		["from_date", "<=", str(as_of)], ["to_date", ">=", str(as_of)],
		["leave_policy_assignment", "is", "set"],
	]):
		allocs[a["employee"]] = a
	allocated = defaultdict(float)
	kept = defaultdict(float)
	if allocs:
		names = [a["name"] for a in allocs.values()]
		for e in listing("Leave Ledger Entry", ["transaction_name", "leaves"], [
			["transaction_type", "=", "Leave Allocation"], ["transaction_name", "in", names],
			["is_carry_forward", "=", 0], ["docstatus", "=", 1],
		]):
			allocated[e["transaction_name"]] += float(e["leaves"] or 0)
		for adj in listing("Leave Adjustment", ["leave_allocation", "leaves_to_adjust", "adjustment_type", "reason_for_adjustment"], [
			["leave_allocation", "in", names], ["docstatus", "=", 1],
		]):
			if sl.is_auto(adj.get("reason_for_adjustment")):
				sign = 1 if adj.get("adjustment_type") == "Allocate" else -1
				kept[adj["leave_allocation"]] += sign * float(adj["leaves_to_adjust"] or 0)

	missing, unticked, no_alloc, blocked, plan = [], [], [], [], []
	for code, (name, fh) in sorted(factohr.items()):
		hits = by_code.get(code, [])
		if len(hits) != 1:
			missing.append((code, name, fh, len(hits)))
			continue
		e = hits[0]
		if not lp.gets_casual_leave(e.get(lp.CASUAL_LEAVE_FIELD)):
			if fh:
				unticked.append((code, name, fh))
			continue
		a = allocs.get(e["name"])
		if not a:
			no_alloc.append((code, name, fh, e["name"]))
			continue
		site = balance_on(e["name"], as_of)
		days, problem = lp.opening_load(fh, site, kept[a["name"]], allocated[a["name"]])
		row = dict(code=code, name=e["employee_name"], emp=e["name"], company=e["company"], alloc=a["name"],
			factohr=fh, site=site, kept=kept[a["name"]], days=days, after=round(allocated[a["name"]] + days, 2))
		(blocked if problem else plan).append(dict(row, problem=problem))

	ticked_codes = {(e["employee_number"] or "").strip().upper() for e in emps if lp.gets_casual_leave(e.get(lp.CASUAL_LEAVE_FIELD))}
	not_in_file = sorted(ticked_codes - set(read_balances(args.file))) if not args.code else []

	todo = [r for r in plan if r["days"]]
	print("{0} to change, {1} already Factor HR's\n".format(len(todo), len(plan) - len(todo)))
	by_company = defaultdict(lambda: [0, 0.0, 0.0, 0.0])
	for r in plan:
		c = by_company[r["company"]]
		c[0] += 1
		c[1] += r["factohr"]
		c[2] += max(r["days"], 0)
		c[3] += min(r["days"], 0)
	print("  {0:<42} {1:>6} {2:>10} {3:>8} {4:>8}".format("company", "people", "Factor HR", "added", "taken"))
	for company, (n, fh, add, take) in sorted(by_company.items()):
		print("  {0:<42} {1:>6} {2:>10} {3:>8} {4:>8}".format(company, n, fh, add, take))
	print()
	for r in todo:
		print("  {code:<14} {name:<28} Factor HR {factohr:>5}  site {site:>5}{k}  → {days:+}".format(
			k="  (+{0} Sunday leave kept)".format(r["kept"]) if r["kept"] else "", **r))
		if r["after"] > lp.ANNUAL_ALLOCATION - 1:
			print("      note: the allocation will hold {0}, so December's day is cut to {1}".format(
				r["after"], round(lp.ANNUAL_ALLOCATION - r["after"], 2)))

	def section(title, rows, fmt):
		if rows:
			print("\n{0} ({1}):".format(title, len(rows)))
			for row in rows:
				print("    " + fmt(row))

	section("Not on the site as one Active employee — not loaded", missing,
		lambda r: "{0} {1} · Factor HR {2} · {3} matches".format(*r))
	section("Not ticked for Casual Leave on the site but Factor HR holds a balance — not loaded", unticked,
		lambda r: "{0} {1} · Factor HR {2}".format(*r))
	section("Ticked, but no Casual Leave allocation covers {0} — run tools/setup_monthly_leave.py --apply first".format(as_of),
		no_alloc, lambda r: "{0} {1} · Factor HR {2} · {3}".format(*r))
	section("Refused", blocked, lambda r: "{code} {name} · Factor HR {factohr}, site {site}: {problem}".format(**r))
	section("Ticked on the site but not in Factor HR's report", not_in_file, str)

	if not args.apply:
		print("\nDry run. Nothing was written; --apply changes {0} allocation(s).".format(len(todo)))
		return 0

	done, wrong = 0, []
	for r in todo:
		try:
			call("POST", "/api/method/run_doc_method", {
				"dt": "Leave Allocation", "dn": r["alloc"], "method": "allocate_leaves_manually",
				"args": json.dumps({"new_leaves": r["days"], "from_date": str(as_of)}),
			})
		except urllib.error.HTTPError as exc:
			print("  REFUSED {code} {name}: {why}".format(why=refused(exc), **r))
			continue
		now = balance_on(r["emp"], as_of)
		want = round(r["factohr"] + r["kept"], 2)
		if abs(now - want) > 0.001:
			wrong.append((r, now))
			print("  DIFFERS {code} {name}: the site now holds {now}, Factor HR {want}".format(now=now, want=want, **r))
		else:
			done += 1
			print("  loaded  {code} {name}: {now}".format(now=now, **r))
	print("\n{0} of {1} now hold Factor HR's balance{2}.".format(done, len(todo),
		"; {0} differ, listed above".format(len(wrong)) if wrong else ""))
	return 1 if wrong else 0


if __name__ == "__main__":
	sys.exit(main())
