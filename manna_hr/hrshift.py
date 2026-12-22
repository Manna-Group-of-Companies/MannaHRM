"""The shift HR gave for a date is the shift: hrms may not swap in the default.

hrms gives each punch a shift as it is saved, and falls back to the person's
default shift whenever the dated one does not hold the minute. For somebody on
a week of nights whose default is the day shift that happened three ways, all
read off Manna Rubber Products' days on 22 December 2026:

- **outside the night's window** — out at 10:10 on a night that closes at
  10:00 (AVINASH EKKA, 16 December): the punch made a day-shift Present beside
  the night's own row;
- **the first night's in** — 20:21 for 20:30. hrms trims the night's early
  margin back to where the "previous" shift ends, and the previous shift it
  finds is the default day, ending 20:30;
- **the last night's out** — 08:39 for 08:30, the same trim at the other end.

And the shift job marks an Absent on the default shift for the first night's
date, because at 08:30 that morning no dated shift has begun yet.

`settle` is the decision for a punch and `foreign_absent` the one for an
Absent. Pure; `hrshift_site.py` is the site half.

**Only the default is ever overruled.** A punch hrms put on a shift HR dated
for that day stays where it is, and so does one on a date HR gave no shift for,
unless it falls inside a dated shift's own window. A date after the last one
HR gave is on the default shift, as HR's end date says.

**A day really worked is not split.** On Sunday 20 December 2026 six people
whose nights HR had started that date came at 08:28 and left at 17:05. Neither
punch is part of a night: the in is twelve hours from one, and giving the
night the out, which is just inside its margin, would take the end off the day
they worked. So a punch further than `NEAR` from HR's shift stays where hrms
put it, and a punch whose earlier one stayed (`beside`) stays with it.
"""

from datetime import date, datetime, timedelta


#: How far outside a dated shift's hours a punch may be and still be its own.
NEAR = timedelta(hours=3)


def _day(v):
	if isinstance(v, datetime):
		return v.date()
	return v if isinstance(v, date) else date.fromisoformat(str(v)[:10])


def covers(a, d):
	"""Does this Shift Assignment hold the date `d`?"""
	return _day(a["start_date"]) <= d and (not a.get("end_date") or d <= _day(a["end_date"]))


def _occurrence(a, d, windows):
	"""The assignment's shift on the date `d`, or None when its hours are unknown.

	`windows` is {shift: (start, end, minutes before, minutes after)}, the
	first two as timedeltas from midnight. An end not after the start is the
	next morning's."""
	w = windows.get(a["shift_type"])
	if not w:
		return None
	begin, finish, before, after = w
	midnight = datetime(d.year, d.month, d.day)
	start, end = midnight + begin, midnight + finish
	if end <= start:
		end += timedelta(days=1)
	return {
		"shift": a["shift_type"], "start": start, "end": end,
		"opens": start - timedelta(minutes=before or 0), "closes": end + timedelta(minutes=after or 0),
	}


def _away(at, o):
	"""How far outside the shift's own hours the punch is; nothing when inside."""
	return max(o["start"] - at, at - o["end"], timedelta(0))


def settle(at, shift, start, assignments, windows, beside=False):
	"""(shift, start) this punch belongs to when hrms chose wrongly, else None.

	`shift` and `start` are what hrms chose; `assignments` the person's active,
	submitted Shift Assignments near the punch; `beside` says an earlier punch of
	theirs stands on the shift hrms chose."""
	if not shift or not start or not assignments or beside:
		return None
	on = _day(start)
	if any(a["shift_type"] == shift and covers(a, on) for a in assignments):
		return None
	near = [
		_occurrence(a, d, windows)
		for d in (on - timedelta(days=1), on, on + timedelta(days=1))
		for a in assignments if covers(a, d)
	]
	near = [o for o in near if o]
	held = [o for o in near if o["opens"] <= at <= o["closes"]]
	if not held and not any(covers(a, on) for a in assignments):
		return None
	near = held or [o for o in near if _away(at, o) <= NEAR]
	best = min(near, key=lambda o: _away(at, o), default=None)
	return (best["shift"], best["start"]) if best else None


def foreign_absent(status, shift, on, assignments):
	"""True for an Absent on a shift HR did not give, on a date HR gave another."""
	if status != "Absent" or not shift:
		return False
	given = {a["shift_type"] for a in assignments if covers(a, _day(on))}
	return bool(given) and shift not in given
