"""Whose punches do not match the shift on record: working days on a night
shift, or nights on a day shift.

Asked for by HR on 30 December 2026. The dashboard had been bringing an ended
night shift back by itself, so eight people at Manna Rubber Products came in at
08:30 on Monday 28 December to a night the site still had them on. Nothing said
so: the punches were all there, and the days read 0 hours. The first run of
this rule found thirteen people at Manna Treads the same way that week, most of
them working nights on a day shift, and more than half of such days in December
reading "Present, 0 hours".

**It tells, and changes nothing.** Which of the two is wrong — the shift or a
punch — is HR's to say, and no shift is ever given from a punch again
(rota.NIGHT_FROM_PUNCH).

**How a day is told from a night.** Not by one punch: 08:30 is a day worker
coming and a night worker going, and a 12-hour day and a 12-hour night make
exactly the same clock times all week. What differs is the ends of the run.
After a rest, a day worker's first punch is a morning and their last is an
evening; a night worker's is the other way round. So punches are read in runs,
broken where nothing was punched for `REST`, and a run is a day or a night by
the end or ends of it that can be seen.

**A run it cannot read says nothing.** Both ends the same — morning to morning
— is somebody who missed a punch, which the MSP Report already lists. So is a
"night" that averages over `LONGEST`: gone home at 18:30, back at 09:30.

Written twice: `client/src/lib/shiftcheck.js` draws the list, because the site's
copy arrives only with a deploy. `shared/fixtures/shift_check.json` holds the
two together. Pure; `shiftcheck_site.py` is the site half.
"""

from datetime import date, datetime, timedelta


#: Nothing punched for this long ends a run. A 12-hour shift leaves 12 hours
#: between punches and an 8-hour one leaves 16; one missed punch leaves 24.
REST = timedelta(hours=20)

#: Two punches on the same side of the day this close are one arrival or one
#: leaving: a second press, or out and back in for lunch.
SAME = timedelta(hours=5)

#: The longest a run's shifts may average and still be work rather than the
#: hours somebody spent at home between two punches. An office worker is at home
#: 15 hours from 17:30, and somebody on an 8-hour night is at home 16 from
#: 04:30. A day has the hour more because long ones are really worked: 05:58 to
#: 20:38 on 28 December 2026.
LONGEST = {"day": timedelta(hours=15), "night": timedelta(hours=14)}

#: A shift longer than this has no day or night of its own. Manna Tyre
#: Retreads' 22- and 24-hour shifts start and end the same morning.
LONG_SHIFT = timedelta(hours=16)

#: How many days back HR is told about, and how many more are read before them:
#: the start of a run decides it, and may be days before the first one shown.
SHOWN_DAYS = 7
READ_BEFORE = 8


def _at(v):
	return v if isinstance(v, datetime) else datetime.fromisoformat(str(v)[:19])


def _day(v):
	if isinstance(v, datetime):
		return v.date()
	return v if isinstance(v, date) else date.fromisoformat(str(v)[:10])


def _clock(v):
	"""A Shift Type's Time — "8:30:00", or the timedelta frappe reads it as."""
	if v is None or v == "":
		return None
	if isinstance(v, timedelta):
		return v
	h, m = str(v).split(":")[:2]
	return timedelta(hours=int(h), minutes=int(m))


def shift_kind(start, end):
	"""`"day"`, `"night"`, or None for a shift that is neither.

	A night ends the morning after it started. A shift from 14:00 to 22:00, or
	one of 22 hours, is not read either way and nobody on it is ever named."""
	start, end = _clock(start), _clock(end)
	if start is None or end is None:
		return None
	crosses = end <= start
	if (end - start) + timedelta(days=1 if crosses else 0) > LONG_SHIFT:
		return None
	if crosses:
		return "night" if start >= timedelta(hours=15) else None
	return "day" if start < timedelta(hours=12) else None


def _sides(times, upto):
	"""The punches as a list of [side, first, last], side "am" or "pm".

	A punch between noon and 15:00 is on neither side and is left out: it is
	the 14:00 end of a cook's morning as often as anything. One between midnight
	and 04:00 is somebody leaving, so it is the other side from the punch before
	it — "am" for the 17:00 to 01:00 shift, "pm" for a day that ran very late."""
	out = []
	for t in sorted(_at(t) for t in times):
		if t > upto:
			break
		last = out[-1] if out else None
		if t.hour < 4:
			if not last or t - last[2] > REST:
				continue
			side = "pm" if last[0] == "am" and t - last[2] > SAME else "am"
		elif t.hour < 12:
			side = "am"
		elif t.hour >= 15:
			side = "pm"
		else:
			continue
		if last and last[0] == side and t - last[2] <= SAME:
			last[2] = t
		else:
			out.append([side, t, t])
	return out


def worked(times, read_from, read_to):
	"""What somebody worked, as `(kind, in, out)`, read off their punches alone.

	`times` is every punch between `read_from` and `read_to`. An end of a run
	within `REST` of either is not one that can be seen: there may be a punch
	just past it. One end is enough; two that disagree are a missed punch."""
	read_from, read_to = _at(read_from), _at(read_to)
	runs = []
	for s in _sides(times, read_to):
		last = runs[-1][-1] if runs else None
		if last and last[0] != s[0] and s[1] - last[2] <= REST:
			runs[-1].append(s)
		else:
			runs.append([s])

	out = []
	for run in runs:
		said = set()
		if run[0][1] - read_from > REST:
			said.add("day" if run[0][0] == "am" else "night")
		if read_to - run[-1][2] > REST:
			said.add("day" if run[-1][0] == "pm" else "night")
		if len(said) != 1:
			continue
		kind = said.pop()
		first = 0 if run[0][0] == ("am" if kind == "day" else "pm") else 1
		shifts = [(kind, run[i][1], run[i + 1][2]) for i in range(first, len(run) - 1, 2)]
		if shifts and sum((b - a for _, a, b in shifts), timedelta()) <= LONGEST[kind] * len(shifts):
			out.extend(shifts)
	return out


def mismatches(times, read_from, read_to, assignments, default_shift, windows, since=None):
	"""One row for each day this person worked the other side of the clock from
	the shift on record for it, oldest first.

	`assignments` are their active, submitted Shift Assignments and `windows` is
	{shift: (start, end)}. The shift on record is the dated one covering the
	day the work started, else the default. Where two cover it, either being
	right is enough. Nobody is named for a day with no shift on record, or on a
	shift that is neither a day nor a night."""
	rows = []
	for kind, came, left in worked(times, read_from, read_to):
		on = came.date()
		if since and on < _day(since):
			continue
		dated = sorted(
			(a for a in assignments or ()
			 if _day(a["start_date"]) <= on and (not a.get("end_date") or on <= _day(a["end_date"]))),
			key=lambda a: _day(a["start_date"]), reverse=True,
		)
		names = [a["shift_type"] for a in dated] or ([default_shift] if default_shift else [])
		kinds = [shift_kind(*(windows.get(n) or (None, None))) for n in names]
		if not names or None in kinds or kind in kinds:
			continue
		rows.append({"date": on, "shift": names[0], "worked": kind, "in": came, "out": left})
	return rows


def subject(people, shown=8):
	"""HR's daily notification: who, and where to put it right."""
	names = ["{0} ({1})".format(p.get("employee_name") or p.get("name"), p.get("employee_number") or p.get("name"))
	         for p in people]
	listed = ", ".join(names[:shown])
	if len(names) > shown:
		listed += " and {0} more".format(len(names) - shown)
	who = "1 person's punches do" if len(names) == 1 else "{0} people's punches do".format(len(names))
	return "{0} not match their shift: {1}. See Reports, Shift Check.".format(who, listed)
