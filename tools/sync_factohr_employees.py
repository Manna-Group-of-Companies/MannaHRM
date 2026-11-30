"""Factor HR's joiners and leavers, onto the live site, on the day it is switched off.

    python tools/sync_factohr_employees.py data/factohr/employees-2026-11-30.psv            # report only
    python tools/sync_factohr_employees.py data/factohr/employees-2026-11-30.psv --apply    # create the joiners
    python tools/sync_factohr_employees.py data/factohr/employees-2026-11-30.psv --apply --leavers

    ERP_URL / ERP_KEY / ERP_SECRET in the environment, or API_Key / API_Secret
    in client/.env. Neither is ever printed.

The file is Factor HR's Employee Master, delimited (`|`, `,` or tab) with the
columns code, title, name, department, designation, doj, dol, status,
reporting_manager, dob. It lives in data/, which is gitignored.

## Joiners

An Active Factor HR code with no Employee on the site is created, matched on
Emp Code (`Employee.employee_number`) only. **Nothing is guessed**: every field
is either Factor HR's, or read off the site and named where it came from —

- company: the one nine in ten site Employees with the same code prefix
  (HPT-, MRP-) are in. Closer than that and the row is refused.
- department and designation: the site's own, matched on the name, case and
  spacing aside, the department within that company.
- reports to: the one Active employee whose name is Factor HR's manager.
- shift: the one every site Employee of that company and designation is on.
  More than one, or none, and the shift is left empty and said.
- **attendance_device_id: the one fingerprint enrolment whose name on the
  device is the person's name.** Without it every punch they make is dropped
  (docs/NEW_EMPLOYEE.md), so a joiner with none, or two, is said loudly.

Casual Leave is not ticked: who gets it is HR's tick (`custom_casual_leave`),
and Factor HR's Leave Balance Report says whether they had it. Every created
Employee is read back.

## Leavers, only with --leavers

An Active site Employee whose code Factor HR holds as Inactive with a date of
leaving is made Left, relieving date Factor HR's. A separate flag because it
ends somebody's employment on the site; somebody still reporting to them is
said and they are left alone, which the site would refuse anyway.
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
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

GENDER = {"MR": "Male", "MRS": "Female", "MS": "Female", "MISS": "Female"}


def credentials():
	"""The environment first, as every tool here; else the dashboard's own client/.env."""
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


def listing(doctype, fields, filters=None):
	q = {"fields": json.dumps(fields), "limit_page_length": 0}
	if filters:
		q["filters"] = json.dumps(filters)
	return call("GET", "/api/resource/{0}?{1}".format(urllib.parse.quote(doctype), urllib.parse.urlencode(q)))["data"]


def resource(doctype, name=""):
	return "/api/resource/" + urllib.parse.quote(doctype) + ("/" + urllib.parse.quote(name) if name else "")


def refused(exc):
	body = exc.read().decode("utf-8", "replace")
	try:
		msgs = json.loads(json.loads(body).get("_server_messages") or "[]")
		return " ".join(json.loads(m).get("message", "") for m in msgs) or body[:300]
	except Exception:
		return body[:300]


def key(s):
	return re.sub(r"\s+", " ", str(s or "")).strip().upper()


def prefix(code):
	m = re.match(r"([A-Z]+)-", key(code))
	return m.group(1) if m else ""


def one(values):
	"""The single value, or None when there are none or several."""
	values = {v for v in values if v}
	return values.pop() if len(values) == 1 else None


def read_file(path):
	text = Path(path).read_text(encoding="utf-8-sig")
	dialect = csv.Sniffer().sniff(text.splitlines()[0], delimiters="|,\t")
	return [{k: (v or "").strip() for k, v in row.items()} for row in csv.DictReader(text.splitlines(), dialect=dialect)]


def main():
	p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
	p.add_argument("file", help="Factor HR's Employee Master, delimited")
	p.add_argument("--apply", action="store_true", help="write; without it nothing is")
	p.add_argument("--leavers", action="store_true", help="also make Factor HR's leavers Left on the site")
	args = p.parse_args()

	if not KEY or not SECRET:
		print("No credentials: set ERP_KEY and ERP_SECRET, or API_Key and API_Secret in client/.env.")
		return 2
	rows = read_file(args.file)
	emps = listing("Employee", ["name", "employee_number", "employee_name", "company", "status", "designation",
		"department", "default_shift", "reports_to", "attendance_device_id"])
	by_code = defaultdict(list)
	for e in emps:
		by_code[key(e["employee_number"])].append(e)
	# People move between companies and keep their code (one HPT- of 118 is
	# in Manna Rubber Products), so a prefix names the company nine in ten of
	# its people are in, and none when it is any closer than that.
	company_of = {}
	for pre in {prefix(e["employee_number"]) for e in emps}:
		seen = Counter(e["company"] for e in emps if prefix(e["employee_number"]) == pre)
		top, n = seen.most_common(1)[0]
		company_of[pre] = top if pre and n >= 0.9 * sum(seen.values()) else None
	departments = listing("Department", ["name", "department_name", "company"])
	designations = {key(d["name"]): d["name"] for d in listing("Designation", ["name"])}
	devices = listing("Attendance Device User", ["device_user_id", "name_on_device", "attendance_device", "employee", "on_device"],
		[["on_device", "=", 1]])
	used_ids = {key(e["attendance_device_id"]) for e in emps if e["attendance_device_id"]}
	print("site: {0}\nFactor HR file: {1} rows\n".format(BASE, len(rows)))

	joiners, refused_rows = [], []
	for r in rows:
		if r["status"] != "Active" or by_code.get(key(r["code"])):
			continue
		why, notes = [], []
		company = company_of.get(prefix(r["code"]))
		if not company:
			why.append("no single company for code prefix {0}-".format(prefix(r["code"])))
		dept = one(d["name"] for d in departments if d["company"] == company and key(d["department_name"]) == key(r["department"]))
		if not dept:
			notes.append("department {0!r} not found in {1}; left empty".format(r["department"], company))
		desig = designations.get(key(r["designation"]))
		if not desig:
			why.append("designation {0!r} is not on the site".format(r["designation"]))
		mgrs = [e for e in emps if e["status"] == "Active" and key(e["employee_name"]) == key(r["reporting_manager"])]
		boss = mgrs[0]["name"] if len(mgrs) == 1 else None
		if r["reporting_manager"] and not boss:
			notes.append("reporting manager {0!r}: {1} active matches; left empty".format(r["reporting_manager"], len(mgrs)))
		shifts = Counter(e["default_shift"] for e in emps if e["company"] == company and e["designation"] == desig and e["default_shift"])
		shift = one(shifts)
		if not shift:
			notes.append("shift: {0} — left empty, HR to set".format(
				"none on the site for {0} in {1}".format(desig, company) if not shifts else "several in use ({0})".format(", ".join(shifts))))
		enrolled = [d for d in devices if key(d["name_on_device"]) == key(r["name"]) and key(d["device_user_id"]) not in used_ids]
		device = enrolled[0]["device_user_id"] if len(enrolled) == 1 else None
		if not device:
			notes.append("NO FINGERPRINT ID: {0} enrolment(s) named {1!r} — every punch is dropped until it is set".format(len(enrolled), r["name"]))
		gender = GENDER.get(key(r["title"]))
		if not gender:
			why.append("title {0!r} says no gender".format(r["title"]))
		if not r["dob"]:
			why.append("no date of birth")
		first, _, last = r["name"].partition(" ")
		doc = {
			"first_name": first, "last_name": last, "salutation": r["title"].title() or None, "gender": gender,
			"date_of_birth": r["dob"], "date_of_joining": r["doj"], "custom_group_joining_date": r["doj"],
			"company": company, "status": "Active", "employee_number": r["code"],
			"department": dept, "designation": desig, "reports_to": boss, "default_shift": shift,
			"attendance_device_id": device,
		}
		doc = {k: v for k, v in doc.items() if v}
		(refused_rows if why else joiners).append((r, doc, why or notes, enrolled))

	print("Joiners — Active in Factor HR, not on the site ({0}):".format(len(joiners) + len(refused_rows)))
	for r, doc, notes, enrolled in joiners + refused_rows:
		print("  {0:<13} {1:<24} {2} · {3} · {4} · joined {5}".format(r["code"], r["name"], doc.get("company"),
			doc.get("designation") or r["designation"], doc.get("department") or "-", r["doj"]))
		print("      shift {0} · reports to {1} · fingerprint id {2}{3}".format(doc.get("default_shift") or "-",
			doc.get("reports_to") or "-", doc.get("attendance_device_id") or "-",
			" on " + enrolled[0]["attendance_device"] if len(enrolled) == 1 else ""))
		for n in notes:
			print("      {0}: {1}".format("REFUSED" if (r, doc, notes, enrolled) in refused_rows else "note", n))

	leavers, kept = [], []
	for r in rows:
		if r["status"] == "Active" or not r["dol"]:
			continue
		for e in by_code.get(key(r["code"]), []):
			if e["status"] != "Active":
				continue
			reports = [x["employee_name"] for x in emps if x["reports_to"] == e["name"] and x["status"] == "Active"]
			(kept if reports else leavers).append((r, e, reports))
	print("\nLeavers — {0} in Factor HR with a date of leaving, Active on the site ({1}){2}:".format(
		"Inactive", len(leavers) + len(kept), "" if args.leavers else " — only with --leavers"))
	for r, e, _ in leavers:
		print("  {0:<13} {1:<24} {2} · {3} · left {4}".format(r["code"], e["employee_name"], e["name"], e["company"], r["dol"]))
	for r, e, reports in kept:
		print("  {0:<13} {1:<24} left {2} — NOT changed: {3} still report to them ({4})".format(
			r["code"], e["employee_name"], r["dol"], len(reports), ", ".join(reports[:5])))

	if not args.apply:
		print("\nDry run. Nothing was written; --apply creates {0} employee(s){1}.".format(len(joiners),
			", --leavers makes {0} Left".format(len(leavers))))
		return 0

	bad = 0
	for r, doc, notes, _ in joiners:
		try:
			name = call("POST", resource("Employee"), doc)["data"]["name"]
		except urllib.error.HTTPError as exc:
			bad += 1
			print("  REFUSED {0} {1}: {2}".format(r["code"], r["name"], refused(exc)))
			continue
		back = call("GET", resource("Employee", name))["data"]
		diff = [k for k, v in doc.items() if str(back.get(k) or "") != str(v)]
		bad += bool(diff)
		print("  created {0} {1} as {2}{3}".format(r["code"], r["name"], name,
			"" if not diff else " — the site holds these differently: " + ", ".join(diff)))
	if args.leavers:
		for r, e, _ in leavers:
			try:
				call("PUT", resource("Employee", e["name"]), {"status": "Left", "relieving_date": r["dol"]})
			except urllib.error.HTTPError as exc:
				bad += 1
				print("  REFUSED {0} {1}: {2}".format(r["code"], e["employee_name"], refused(exc)))
				continue
			back = call("GET", resource("Employee", e["name"]))["data"]
			ok = back.get("status") == "Left" and str(back.get("relieving_date")) == r["dol"]
			bad += not ok
			print("  {0} {1} {2}".format("left   " if ok else "DIFFERS", r["code"], e["employee_name"]))
	return 1 if bad else 0


if __name__ == "__main__":
	sys.exit(main())
