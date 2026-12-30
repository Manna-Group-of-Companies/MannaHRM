/* ---------------------------------------------------------------------------
   Whose punches do not match the shift on record: working days on a night
   shift, or nights on a day shift (HR, 30 December 2026).

   The same rule as `manna_hr/shiftcheck.py`, whose header says why it reads
   punches in runs and not one at a time. Written here too because the site's
   copy tells HR once a day and only once it is deployed, and this draws the
   list. `shared/fixtures/shift_check.json` holds the two together.

   Times are the site's own `YYYY-MM-DD HH:MM:SS`, read with no time zone in
   them: a dashboard opened abroad must find the same nights.
   --------------------------------------------------------------------------- */

const HOUR = 3600000;
const REST = 20 * HOUR;
const SAME = 5 * HOUR;
/* The longest a run's shifts may average before they are the hours somebody
   spent at home between two punches. */
const LONGEST = { day: 15 * HOUR, night: 14 * HOUR };
const LONG_SHIFT = 16 * 60;

/** How many days HR is shown, and how many more are read before them: the
    start of a run decides it, and may be days before the first one shown. */
export const SHOWN_DAYS = 7;
export const READ_BEFORE = 8;

const text = (v) => {
	const s = String(v).slice(0, 19);
	return s.length === 10 ? `${s} 00:00:00` : s;
};
const ms = (v) => Date.parse(`${text(v).replace(" ", "T")}Z`);

const clock = (v) => {
	const m = /^(\d{1,2}):(\d{2})/.exec(String(v ?? "").trim());
	return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** `"day"`, `"night"`, or null for a shift that is neither: 14:00 to 22:00,
    or Manna Tyre Retreads' 22 hours. Nobody on one is ever named. */
export function shiftKind(window) {
	const start = clock(window?.start_time);
	const end = clock(window?.end_time);
	if (start == null || end == null) return null;
	const crosses = end <= start;
	if (end - start + (crosses ? 1440 : 0) > LONG_SHIFT) return null;
	if (crosses) return start >= 15 * 60 ? "night" : null;
	return start < 12 * 60 ? "day" : null;
}

/* The punches as [side, first, last], side "am" or "pm". Noon to 15:00 is on
   neither side; midnight to 04:00 is somebody leaving, so it is the other side
   from the punch before it. */
function sides(times, upto) {
	const out = [];
	for (const t of times.map(text).sort()) {
		if (ms(t) > upto) break;
		const last = out[out.length - 1];
		const gap = last ? ms(t) - ms(last[2]) : Infinity;
		const h = Number(t.slice(11, 13));
		let side;
		if (h < 4) {
			if (gap > REST) continue;
			side = last[0] === "am" && gap > SAME ? "pm" : "am";
		} else if (h < 12) side = "am";
		else if (h >= 15) side = "pm";
		else continue;
		if (last && last[0] === side && gap <= SAME) last[2] = t;
		else out.push([side, t, t]);
	}
	return out;
}

/** What somebody worked, as `{ kind, in, out }`, read off their punches
    alone. An end of a run within a rest of either end of the read cannot be
    seen; one end is enough, and two that disagree are a missed punch. */
export function worked(times, readFrom, readTo) {
	const from = ms(readFrom);
	const to = ms(readTo);
	const runs = [];
	for (const s of sides(times, to)) {
		const run = runs[runs.length - 1];
		const last = run?.[run.length - 1];
		if (last && last[0] !== s[0] && ms(s[1]) - ms(last[2]) <= REST) run.push(s);
		else runs.push([s]);
	}
	const out = [];
	for (const run of runs) {
		const first = run[0];
		const last = run[run.length - 1];
		const said = new Set();
		if (ms(first[1]) - from > REST) said.add(first[0] === "am" ? "day" : "night");
		if (to - ms(last[2]) > REST) said.add(last[0] === "pm" ? "day" : "night");
		if (said.size !== 1) continue;
		const [kind] = said;
		const shifts = [];
		for (let i = first[0] === (kind === "day" ? "am" : "pm") ? 0 : 1; i + 1 < run.length; i += 2) {
			shifts.push({ kind, in: run[i][1], out: run[i + 1][2] });
		}
		const total = shifts.reduce((n, x) => n + ms(x.out) - ms(x.in), 0);
		if (shifts.length && total <= LONGEST[kind] * shifts.length) out.push(...shifts);
	}
	return out;
}

/** One row for each day this person worked the other side of the clock from
    the shift on record for it, oldest first. `windows` is
    `{ shift: { start_time, end_time } }`. */
export function mismatches({ times, readFrom, readTo, assignments, defaultShift, windows, since = "" }) {
	const rows = [];
	for (const w of worked(times, readFrom, readTo)) {
		const date = w.in.slice(0, 10);
		if (date < since) continue;
		const dated = (assignments || [])
			.filter((a) => String(a.start_date) <= date && (!a.end_date || date <= String(a.end_date)))
			.sort((x, y) => String(y.start_date).localeCompare(String(x.start_date)));
		const names = dated.length ? dated.map((a) => a.shift_type) : [defaultShift].filter(Boolean);
		const kinds = names.map((n) => shiftKind((windows || {})[n]));
		if (!names.length || kinds.includes(null) || kinds.includes(w.kind)) continue;
		rows.push({ date, shift: names[0], worked: w.kind, in: w.in, out: w.out });
	}
	return rows;
}
