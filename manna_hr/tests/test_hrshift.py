"""HR's dated shift is never swapped for the default (manna_hr/hrshift.py)."""

import ast
import pathlib
from datetime import datetime, timedelta

from manna_hr.hrshift import foreign_absent, settle

DAY, NIGHT, EIGHT = "Production12hrshift1", "Production12hrshift2", "Production8hrshift1"
H = lambda h, m=0: timedelta(hours=h, minutes=m)
WINDOWS = {
	DAY: (H(8, 30), H(20, 30), 210, 90),
	NIGHT: (H(20, 30), H(8, 30), 210, 90),
	EIGHT: (H(8, 30), H(16, 30), 210, 300),
}
NIGHTS = [{"shift_type": NIGHT, "start_date": "2026-12-14", "end_date": "2026-12-19"}]


def at(d, h, m=0):
	return datetime(2026, 12, d, h, m)


def test_a_late_out_on_a_night_week_stays_on_that_night_not_the_default_day():
	assert settle(at(16, 10, 10), DAY, at(16, 8, 30), NIGHTS, WINDOWS) == (NIGHT, at(15, 20, 30))


def test_the_first_nights_in_belongs_to_the_night():
	assert settle(at(14, 20, 21), DAY, at(14, 8, 30), NIGHTS, WINDOWS) == (NIGHT, at(14, 20, 30))


def test_the_last_nights_out_belongs_to_the_night_though_the_dates_have_ended():
	assert settle(at(20, 8, 39), DAY, at(20, 8, 30), NIGHTS, WINDOWS) == (NIGHT, at(19, 20, 30))


def test_after_the_last_date_hr_gave_the_default_shift_stands():
	assert settle(at(21, 8, 22), DAY, at(21, 8, 30), NIGHTS, WINDOWS) is None
	assert settle(at(20, 20, 30), DAY, at(20, 8, 30), NIGHTS, WINDOWS) is None


def test_the_day_before_the_first_night_stays_on_the_default():
	assert settle(at(13, 17, 2), DAY, at(13, 8, 30), NIGHTS, WINDOWS) is None


def test_a_punch_already_on_hrs_shift_is_left_alone():
	assert settle(at(15, 20, 22), NIGHT, at(15, 20, 30), NIGHTS, WINDOWS) is None


def test_an_open_ended_shift_holds_every_later_date():
	open_ended = [{"shift_type": NIGHT, "start_date": "2026-12-20", "end_date": None}]
	assert settle(at(22, 10, 13), DAY, at(22, 8, 30), open_ended, WINDOWS) == (NIGHT, at(21, 20, 30))


def test_a_twelve_hour_day_is_not_read_as_the_default_eight():
	days = [{"shift_type": DAY, "start_date": "2026-12-14", "end_date": "2026-12-19"}]
	assert settle(at(15, 8, 28), EIGHT, at(15, 8, 30), days, WINDOWS) == (DAY, at(15, 8, 30))


def test_a_day_really_worked_on_the_date_nights_begin_is_not_split():
	change = [
		{"shift_type": DAY, "start_date": "2026-12-14", "end_date": "2026-12-19"},
		{"shift_type": NIGHT, "start_date": "2026-12-20", "end_date": None},
	]
	assert settle(at(20, 8, 26), DAY, at(20, 8, 30), change, WINDOWS) is None
	assert settle(at(20, 17, 5), DAY, at(20, 8, 30), change, WINDOWS, beside=True) is None


def test_a_punch_hours_from_any_shift_hr_gave_stays_where_it_is():
	assert settle(at(16, 14, 0), DAY, at(16, 8, 30), NIGHTS, WINDOWS) is None


def test_two_shifts_hr_gave_back_to_back_are_hrs_to_choose_between():
	change = NIGHTS + [{"shift_type": DAY, "start_date": "2026-12-20", "end_date": None}]
	assert settle(at(20, 8, 31), DAY, at(20, 8, 30), change, WINDOWS) is None


def test_nobody_with_no_dated_shift_or_unknown_hours_is_moved():
	assert settle(at(16, 10, 10), DAY, at(16, 8, 30), [], WINDOWS) is None
	assert settle(at(16, 10, 10), DAY, at(16, 8, 30), NIGHTS, {}) is None
	assert settle(at(16, 10, 10), None, None, NIGHTS, WINDOWS) is None


def test_an_absent_on_the_default_shift_is_refused_only_where_hr_gave_another():
	assert foreign_absent("Absent", DAY, "2026-12-14", NIGHTS) is True
	assert foreign_absent("Absent", NIGHT, "2026-12-14", NIGHTS) is False
	assert foreign_absent("Absent", DAY, "2026-12-21", NIGHTS) is False
	assert foreign_absent("Present", DAY, "2026-12-14", NIGHTS) is False


def _tree(name):
	return ast.parse((pathlib.Path(__file__).resolve().parents[1] / name).read_text(encoding="utf-8"))


def test_the_refusal_is_one_the_shift_job_steps_over():
	cls = next(n for n in _tree("hrshift_site.py").body if isinstance(n, ast.ClassDef))
	assert [b.id for b in cls.bases] == ["DuplicateAttendanceError"]


def test_every_way_a_punch_gets_its_shift_goes_through_hrs_shift():
	events = next(
		ast.literal_eval(n.value) for n in _tree("hooks.py").body
		if isinstance(n, ast.Assign) and any(getattr(t, "id", None) == "doc_events" for t in n.targets)
	)
	assert events["Employee Checkin"]["validate"] == "manna_hr.hrshift_site.keep"
	assert "manna_hr.hrshift_site.guard_absent" in events["Attendance"]["validate"]
	source = (pathlib.Path(__file__).resolve().parents[1] / "reprocess_site.py").read_text(encoding="utf-8")
	assert "hrshift_site.timings(" in source
	assert source.index("doc.fetch_shift()") < source.index("hrshift_site.keep(doc)")
