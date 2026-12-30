"""Whose punches do not match their shift — `manna_hr/shiftcheck.py`, and the
daily notification in `shiftcheck_site.py`.

The days themselves are `shared/fixtures/shift_check.json`, run by
`test_shared_fixtures.py` and by the dashboard's own tests. These are what only
the server does with them.
"""

import importlib
import os
import re
import sys
import types
from datetime import datetime, timedelta

import pytest

from manna_hr import shiftcheck as sc

DAY, NIGHT, TREADS = "Day 12h", "Night 12h", "Treads day"


def person(n, company="Manna Rubber Products", shift=DAY):
	return {"name": "E%d" % n, "employee_name": "N%d" % n, "employee_number": "C%d" % n, "company": company, "default_shift": shift}


def test_hr_reads_who_does_not_match_and_where_to_look_in_one_line():
	one = sc.subject([person(1)])
	assert one == "1 person's punches do not match their shift: N1 (C1). See Reports, Shift Check."
	many = sc.subject([person(i) for i in range(10)], shown=3)
	assert many.startswith("10 people's punches do not match their shift: N0 (C0), N1 (C1), N2 (C2) and 7 more.")


def test_a_shift_type_time_reads_the_same_as_text_or_as_the_timedelta_frappe_gives():
	assert sc.shift_kind("20:30:00", "8:30:00") == sc.shift_kind(timedelta(hours=20, minutes=30), timedelta(hours=8, minutes=30)) == "night"
	assert sc.shift_kind(timedelta(0), timedelta(hours=8)) == "day"
	assert sc.shift_kind(None, "08:30:00") is None


def test_a_shift_the_site_no_longer_has_names_nobody():
	punches = ["2026-12-28 20:31:00", "2026-12-29 08:31:00"]
	assert sc.mismatches(punches, "2026-12-20", "2027-01-04", [], "Gone", {}) == []


def test_days_before_the_ones_shown_are_read_and_not_told():
	punches = ["2026-12-20 20:31:00", "2026-12-21 08:31:00", "2026-12-21 20:31:00", "2026-12-22 08:31:00"]
	got = sc.mismatches(punches, "2026-12-10", "2027-01-04", [], DAY, {DAY: ("08:30:00", "20:30:00")}, since="2026-12-21")
	assert [str(r["date"]) for r in got] == ["2026-12-21"]


def test_it_never_writes_a_shift_a_punch_or_an_attendance():
	"""It tells and changes nothing: a shift given by itself is the fault this
	was asked for after."""
	src = open(os.path.join(os.path.dirname(sc.__file__), "shiftcheck_site.py"), encoding="utf-8").read()
	assert re.findall(r'"doctype": "([^"]+)"', src) == ["Notification Log"]
	for call in ("set_value", "db_set", ".save(", ".submit(", ".cancel(", "delete_doc", "frappe.db.sql"):
		assert call not in src


def test_the_site_tells_hr_every_day():
	src = open(os.path.join(os.path.dirname(sc.__file__), "hooks.py"), encoding="utf-8").read()
	daily = src[src.index('"daily": ['):]
	assert '"manna_hr.shiftcheck_site.warn"' in daily[:daily.index("],")]


class Row(dict):
	__getattr__ = dict.get


NOW = datetime(2026, 12, 30, 9, 40)


@pytest.fixture
def site(monkeypatch):
	"""A stand-in for `frappe` over three people: E1 on a night they do not
	work, E2 on a day they do not work, E3 as they should be."""
	fr = types.ModuleType("frappe")
	fr.told, fr.locked, fr.asked = [], {}, []
	tables = {
		"Employee": [person(1), person(2, "Manna Treads", TREADS), person(3)],
		"Employee Checkin": [
			{"employee": e, "time": datetime.fromisoformat("2026-12-" + t)} for e, t in [
				("E1", "28 08:31"), ("E1", "28 20:33"),
				("E2", "28 20:31"), ("E2", "29 08:31"),
				("E3", "28 08:31"), ("E3", "28 20:33"),
			]
		],
		"Shift Assignment": [{"employee": "E1", "shift_type": NIGHT, "start_date": "2026-12-20", "end_date": None}],
		"Shift Type": [
			{"name": n, "start_time": timedelta(hours=a), "end_time": timedelta(hours=b)}
			for n, a, b in [(DAY, 8.5, 20.5), (NIGHT, 20.5, 8.5), (TREADS, 8.5, 17)]
		],
	}

	def get_all(dt, filters=None, **k):
		fr.asked.append((dt, filters))
		return [Row(r) for r in tables[dt]]

	class Doc(dict):
		def insert(self, ignore_permissions=False):
			fr.told.append(self)

	fr.get_all, fr.get_doc = get_all, Doc
	fr.db = types.SimpleNamespace(commit=lambda: None)
	utils = types.ModuleType("frappe.utils")
	utils.now_datetime = lambda: NOW
	utils.today = lambda: "2026-12-30"
	utils.get_datetime = lambda v: v if isinstance(v, datetime) else datetime.fromisoformat(v)
	utils.add_days = lambda v, n: str(datetime.fromisoformat(v).date() + timedelta(days=n))
	perms = types.ModuleType("frappe.permissions")
	perms.get_user_permissions = lambda user: {"Company": [{"doc": c} for c in fr.locked.get(user, ())]}
	adms_site = types.ModuleType("manna_hr.adms_site")
	adms_site.hr_users = lambda: ["group@x", "rubber@x", "tyres@x"]
	for name, mod in (("frappe", fr), ("frappe.utils", utils), ("frappe.permissions", perms), ("manna_hr.adms_site", adms_site)):
		monkeypatch.setitem(sys.modules, name, mod)
	import manna_hr
	monkeypatch.setattr(manna_hr, "adms_site", adms_site, raising=False)
	monkeypatch.delitem(sys.modules, "manna_hr.shiftcheck_site", raising=False)
	monkeypatch.delattr(manna_hr, "shiftcheck_site", raising=False)
	mod = importlib.import_module("manna_hr.shiftcheck_site")
	yield fr, mod
	sys.modules.pop("manna_hr.shiftcheck_site", None)
	if hasattr(manna_hr, "shiftcheck_site"):
		del manna_hr.shiftcheck_site


def test_the_job_finds_both_kinds_and_leaves_out_whoever_matches(site):
	_, mod = site
	assert [(p["name"], [d["worked"] for d in p["days"]]) for p in mod.find()] == [("E1", ["day"]), ("E2", ["night"])]


def test_a_punch_hr_set_aside_is_not_read(site):
	fr, mod = site
	mod.find()
	filters = dict(fr.asked)["Employee Checkin"]
	assert ["skip_auto_attendance", "=", 0] in filters


def test_each_login_is_told_of_its_own_company_and_no_other(site):
	fr, mod = site
	fr.locked = {"rubber@x": ["Manna Rubber Products"], "tyres@x": ["Manna Tyre Retreads"]}
	mod.warn()
	told = {n["for_user"]: n["subject"] for n in fr.told}
	assert set(told) == {"group@x", "rubber@x"}
	assert "N1" in told["group@x"] and "N2" in told["group@x"]
	assert "N1" in told["rubber@x"] and "N2" not in told["rubber@x"]


def test_nobody_is_told_when_everybody_matches(site):
	fr, mod = site
	mod.find = lambda now=None: []
	mod.warn()
	assert fr.told == []
