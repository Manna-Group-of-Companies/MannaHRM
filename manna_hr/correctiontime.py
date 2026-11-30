"""What an approved correction does to the day's other punches, and which
times a correction may ask for at all.

HR, 30 November 2026: "when Approve is clicked it should change to the time
they suggested". It did not for Paul Sunny's 30 November: the time asked for
was written, and the day still read his own 12:01 punch-in. Factor HR replaces
the day's In and Out with the regularized ones; so does this, by setting the
punches they replace aside (`skip_auto_attendance`) — never deleting one, which
is evidence and may be the last copy of it (CLAUDE.md §5).

The same correction asked for 21:30 at 15:15. Nobody can have punched at a time
that has not come yet; 9:30 PM for 9:30 AM is a slip on a 12-hour dial, and an
approved future punch is a day built from a guess. It is refused.

Pure — no `frappe` — so both rules can be argued about without a site
(CLAUDE.md §3). `regularization.py` and the controller are the plumbing. The
dashboard's copy of the first rule is `supersededBy` in
`client/src/lib/punchedit.js`; the two are held to the same cases by their
tests.
"""

from datetime import datetime, timedelta

#: Two punches the same way this close together are one finger read twice —
#: the window the day's pairing uses too (`day.dart` pair, `lib/roster.js`).
DOUBLE_READ = timedelta(minutes=10)

#: Machines that are one direction each: the machine, not the key pressed,
#: says whether a punch is an arrival or a leaving — Manna Tyre Retreads' 692
#: (in) and 688 (out), whose keys are not to be believed. The same table as
#: `BY_MACHINE` in client/src/lib/direction.js and `kByMachine` in the phone
#: app's day.dart; a test reads both so they cannot drift.
BY_MACHINE = {"BIO-6426150300692": "IN", "BIO-6426150300688": "OUT"}

#: How far past the site's clock a requested time may be. A phone's idea of the
#: site's clock drifts a little, and a time asked for this minute is not a
#: guess; anything beyond is.
FUTURE_GRACE = timedelta(minutes=5)


def _stamp(value):
	"""`YYYY-MM-DD HH:MM:SS`, from a datetime or the site's string. "" for none."""
	if not value:
		return ""
	if isinstance(value, datetime):
		return value.strftime("%Y-%m-%d %H:%M:%S")
	return str(value).replace("T", " ")[:19]


def _at(stamp):
	try:
		return datetime.strptime(stamp, "%Y-%m-%d %H:%M:%S")
	except (TypeError, ValueError):
		return None


def _is_out(punch):
	"""Which way a punch goes: its machine's way for a one-direction machine."""
	kind = BY_MACHINE.get(punch.get("device_id") or "") or punch.get("log_type") or ""
	return str(kind).upper() == "OUT"


def _set_aside(punch):
	return punch.get("skip_auto_attendance") in (1, True, "1")


def replaced_by_correction(punches, requested_in, requested_out, keep=()):
	"""The names of the punches an approved correction replaces.

	**The time asked for becomes the day's.** So these are set aside:

	- every IN before the requested In, and every OUT after the requested Out —
	  read by the earliest IN and the latest OUT, they would still win;
	- the day's own arrival when it is *later* than the In asked for — the punch
	  the request is correcting (12:01, asked as 09:30). Left live, a reading
	  that pairs the first punch with the last calls it the punch-out. Only the
	  arrival: an IN with an OUT before it (back from lunch) is part of the day;
	- the day's own leaving when it is *earlier* than the Out asked for, the
	  same way round;
	- and the second read of either, within [DOUBLE_READ].

	A side the correction leaves empty replaces nothing: that is a missed punch
	being added, not a time being moved. An OUT before the day's first arrival
	is the night before's leaving, not this day's, and is left alone.

	`punches`  the day's punches: `name`, `time`, `log_type`, `device_id`,
	           `skip_auto_attendance`
	`keep`     names never to set aside — the punches the correction itself wrote
	"""
	want_in = _stamp(requested_in)
	want_out = _stamp(requested_out)
	keep = set(keep or ())
	live = sorted(
		(
			p for p in (punches or ())
			if not _set_aside(p)
			and p.get("name") not in keep
			and _stamp(p.get("time")) not in ("", want_in, want_out)
		),
		key=lambda p: _stamp(p.get("time")),
	)
	t = lambda p: _stamp(p.get("time"))  # noqa: E731
	replaced = []

	def take(p):
		if p["name"] not in replaced:
			replaced.append(p["name"])

	def take_twin_reads(first, rest):
		for p in rest:
			if _is_out(p) != _is_out(first):
				break
			a, b = _at(t(first)), _at(t(p))
			if a is None or b is None or abs(b - a) > DOUBLE_READ:
				break
			take(p)

	if want_in:
		for p in live:
			if not _is_out(p) and t(p) < want_in:
				take(p)
		later = [p for p in live if t(p) > want_in and t(p)[:10] == want_in[:10]]
		if want_out:
			later = [p for p in later if t(p) < want_out]
		if later and not _is_out(later[0]):
			take(later[0])
			take_twin_reads(later[0], later[1:])

	if want_out:
		# Where this day starts: its first arrival — the In asked for or the
		# day's own first IN, whichever is earlier. An OUT before it, with no
		# arrival ahead of it that day, is the night before's leaving.
		day_of = (want_in or want_out)[:10]
		first_in = next((t(p) for p in live if not _is_out(p) and t(p)[:10] == day_of and t(p) < want_out), "")
		start = min([x for x in (want_in, first_in) if x] or [""])
		for p in live:
			if not _is_out(p) or (start and t(p) < start):
				continue
			# A night shift's Out lands on the next day: every OUT on an earlier
			# calendar day than it is this day's own, and is replaced too.
			if t(p) > want_out or (start and t(p)[:10] < want_out[:10]):
				take(p)
		# The day's own leaving, earlier than asked — only with a start to
		# measure from, so a day with no arrival never loses last night's OUT.
		earlier = [p for p in live if start and start < t(p) < want_out]
		if earlier and _is_out(earlier[-1]):
			take(earlier[-1])
			take_twin_reads(earlier[-1], list(reversed(earlier[:-1])))

	order = {p["name"]: i for i, p in enumerate(live)}
	return sorted(replaced, key=order.get)


def _clock(at):
	hour = at.hour % 12 or 12
	return "{0}:{1:02d} {2}".format(hour, at.minute, "PM" if at.hour >= 12 else "AM")


def not_yet_happened(requested_in, requested_out, now, grace=FUTURE_GRACE):
	"""Why a correction may not ask for these times yet, or "".

	A time later than now on the site's clock has not happened. The sentence
	names the likely slip — 9:30 PM for 9:30 AM — because that is what a
	person standing in front of the refusal needs to fix it.
	"""
	for label, value in (("punch-in", requested_in), ("punch-out", requested_out)):
		at = _at(_stamp(value))
		if at is None or at <= now + grace:
			continue
		said = "The {0} time {1} on {2} has not come yet.".format(
			label, _clock(at), at.strftime("%d-%m-%Y"))
		morning = at - timedelta(hours=12)
		if at.hour >= 12 and morning <= now + grace:
			said += " Did you mean {0}?".format(_clock(morning))
		return said
	return ""


#: A night shift's leaving the next morning is that night's until this hour —
#: the phone app's `kNextDayHours`. Past it, nobody is still leaving last night.
NIGHT_OUT_UNTIL_HOUR = 14


def day_window(attendance_date, requested_out=None):
	"""The punches a correction for `attendance_date` is weighed against.

	The calendar day; and when its Out lands on the next morning (a night
	shift), that morning too, up to [NIGHT_OUT_UNTIL_HOUR]. Returns
	`(start, end)` as the site's `YYYY-MM-DD HH:MM:SS`.
	"""
	day = str(attendance_date)[:10]
	out = _stamp(requested_out)
	if out and out[:10] > day:
		return "{0} 00:00:00".format(day), "{0} {1:02d}:00:00".format(out[:10], NIGHT_OUT_UNTIL_HOUR)
	return "{0} 00:00:00".format(day), "{0} 23:59:59".format(day)
