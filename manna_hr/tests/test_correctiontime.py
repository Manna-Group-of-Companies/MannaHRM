"""An approved correction's time becomes the day's; a time not yet come is refused.

HR, 30 November 2026: Paul Sunny's correction was approved and the day kept his
own 12:01 punch-in. And it asked for 21:30 at 15:15 — 9:30 PM for 9:30 AM.
"""

from datetime import datetime

from manna_hr.correctiontime import not_yet_happened, replaced_by_correction

D = "2026-11-28"
NEXT = "2026-11-29"


def punch(name, time, log_type, skip=0):
	return {"name": name, "time": time, "log_type": log_type, "skip_auto_attendance": skip}


# ------------------------------------------------- the time asked for wins ---


def test_an_earlier_in_asked_for_replaces_the_late_arrival_it_corrects():
	# Paul's day: in at 12:01 on the phone, asked for 09:30. Left live, a
	# pairing of first and last punch reads 12:01 as the punch-out.
	day = [punch("P1", f"{D} 12:01:00", "IN")]
	assert replaced_by_correction(day, f"{D} 09:30:00", "") == ["P1"]


def test_every_in_before_the_requested_in_is_replaced():
	day = [punch("P1", f"{D} 08:55:00", "IN"), punch("P2", f"{D} 18:00:00", "OUT")]
	assert replaced_by_correction(day, f"{D} 09:30:00", "") == ["P1"]


def test_an_arrivals_second_read_goes_with_it():
	day = [punch("P1", f"{D} 12:01:00", "IN"), punch("P2", f"{D} 12:04:00", "IN")]
	assert replaced_by_correction(day, f"{D} 09:30:00", "") == ["P1", "P2"]


def test_an_in_back_from_lunch_is_part_of_the_day_and_stays():
	# Missed the morning punch, punched lunch out and back: the 13:45 IN is
	# not the arrival being corrected.
	day = [
		punch("P1", f"{D} 13:00:00", "OUT"),
		punch("P2", f"{D} 13:45:00", "IN"),
		punch("P3", f"{D} 18:00:00", "OUT"),
	]
	assert replaced_by_correction(day, f"{D} 09:00:00", "") == []


def test_a_later_out_than_asked_is_replaced():
	day = [punch("P1", f"{D} 09:00:00", "IN"), punch("P2", f"{D} 19:00:00", "OUT")]
	assert replaced_by_correction(day, "", f"{D} 18:00:00") == ["P2"]


def test_an_earlier_leaving_than_asked_is_replaced():
	day = [punch("P1", f"{D} 09:00:00", "IN"), punch("P2", f"{D} 17:00:00", "OUT")]
	assert replaced_by_correction(day, "", f"{D} 18:00:00") == ["P2"]


def test_a_missed_punch_out_replaces_nothing():
	day = [punch("P1", f"{D} 09:00:00", "IN")]
	assert replaced_by_correction(day, "", f"{D} 18:00:00") == []


def test_a_side_the_correction_leaves_empty_is_not_touched():
	day = [punch("P1", f"{D} 09:00:00", "IN"), punch("P2", f"{D} 17:00:00", "OUT")]
	assert replaced_by_correction(day, f"{D} 08:30:00", "") == ["P1"]


def test_both_sides_moved_replace_the_arrival_and_the_leaving():
	day = [punch("P1", f"{D} 12:01:00", "IN"), punch("P2", f"{D} 17:00:00", "OUT")]
	assert replaced_by_correction(day, f"{D} 09:30:00", f"{D} 18:00:00") == ["P1", "P2"]


def test_a_night_shift_correction_never_touches_the_night_befores_leaving():
	day = [
		punch("LASTNIGHT", f"{D} 07:00:00", "OUT"),
		punch("ARRIVAL", f"{D} 20:30:00", "IN"),
		punch("LEAVING", f"{NEXT} 07:30:00", "OUT"),
	]
	got = replaced_by_correction(day, f"{D} 20:00:00", f"{NEXT} 08:00:00")
	assert got == ["ARRIVAL", "LEAVING"]


def test_a_punch_already_set_aside_is_left_as_it_is():
	day = [punch("P1", f"{D} 12:01:00", "IN", skip=1)]
	assert replaced_by_correction(day, f"{D} 09:30:00", "") == []


def test_the_corrections_own_punch_is_never_replaced():
	day = [punch("REG1", f"{D} 09:30:00", "IN"), punch("OLD", f"{D} 09:10:00", "IN")]
	assert replaced_by_correction(day, f"{D} 09:30:00", "", keep=["REG1"]) == ["OLD"]


def test_a_datetime_from_the_site_reads_the_same_as_its_string():
	day = [punch("P1", datetime(2026, 11, 28, 12, 1), "IN")]
	assert replaced_by_correction(day, datetime(2026, 11, 28, 9, 30), None) == ["P1"]


# --------------------------------------------- a time that has not come yet ---

NOW = datetime(2026, 11, 30, 15, 15)


def test_a_time_later_than_now_is_refused_and_names_the_morning_it_meant():
	said = not_yet_happened("2026-11-30 21:30:00", None, NOW)
	assert "9:30 PM" in said
	assert "Did you mean 9:30 AM?" in said


def test_a_time_already_past_today_is_taken():
	assert not_yet_happened("2026-11-30 09:30:00", "2026-11-30 15:00:00", NOW) == ""


def test_a_time_a_minute_or_two_ahead_is_taken_for_a_drifting_clock():
	assert not_yet_happened("2026-11-30 15:18:00", None, NOW) == ""


def test_an_evening_on_a_past_day_is_taken():
	assert not_yet_happened("2026-11-28 21:30:00", None, NOW) == ""


def test_a_punch_out_not_yet_come_is_refused_too():
	assert "punch-out" in not_yet_happened("2026-11-30 09:00:00", "2026-11-30 18:00:00", NOW)


def test_a_morning_still_to_come_is_not_offered_as_the_meaning():
	early = datetime(2026, 11, 30, 10, 0)
	said = not_yet_happened("2026-11-30 23:00:00", None, early)
	assert said and "Did you mean" not in said


# ------------------------------------------------- the one-direction machines ---


def test_an_arrival_on_the_in_machine_keyed_out_is_an_arrival():
	# 692 stores some arrivals keyed OUT; read by the key it would be "the
	# leaving earlier than asked" and set aside as one.
	day = [
		{"name": "P1", "time": f"{D} 12:01:00", "log_type": "OUT", "device_id": "BIO-6426150300692",
			"skip_auto_attendance": 0},
	]
	assert replaced_by_correction(day, f"{D} 09:30:00", "") == ["P1"]


def test_the_machine_table_is_the_dashboards_and_the_phone_apps():
	import re
	from pathlib import Path

	from manna_hr.correctiontime import BY_MACHINE

	root = Path(__file__).resolve().parents[2]
	js = (root / "client/src/lib/direction.js").read_text(encoding="utf-8")
	dart = (root / "app/lib/core/day.dart").read_text(encoding="utf-8")
	block = js[js.index("BY_MACHINE = new Map("):]
	block = block[: block.index("]);")]
	assert dict(re.findall(r'\["([^"]+)", "(IN|OUT)"\]', block)) == BY_MACHINE
	line = next(l for l in dart.splitlines() if l.startswith("const kByMachine"))
	assert dict(re.findall(r"'([^']+)': '(IN|OUT)'", line)) == BY_MACHINE


# ------------------------------------------------------------------ the day ---


def test_a_day_correction_is_weighed_against_that_calendar_day():
	from manna_hr.correctiontime import day_window

	assert day_window("2026-11-28", "2026-11-28 18:00:00") == ("2026-11-28 00:00:00", "2026-11-28 23:59:59")


def test_a_night_shifts_correction_reaches_into_the_next_morning_and_no_further():
	from manna_hr.correctiontime import day_window

	assert day_window("2026-11-28", "2026-11-29 08:00:00") == ("2026-11-28 00:00:00", "2026-11-29 14:00:00")


def test_a_day_retimed_as_a_night_shift_sets_aside_that_days_own_earlier_punches():
	# The dashboard's own case (client/tests/companydash.test.js): HR says the
	# day was 20:00 to 08:00 the next morning, so everything before it goes.
	day = [
		punch("c1", f"{D} 08:05:00", "IN"),
		punch("c2", f"{D} 13:00:00", "OUT"),
		punch("c3", f"{D} 13:30:00", "IN"),
		punch("c4", f"{D} 17:40:00", "OUT"),
	]
	assert replaced_by_correction(day, f"{D} 20:00:00", f"{NEXT} 08:00:00") == ["c1", "c2", "c3", "c4"]
	assert replaced_by_correction(day, f"{D} 08:05:00", f"{D} 17:40:00") == []
