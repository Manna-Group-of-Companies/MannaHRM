import { listAll } from "@/api/client";
import { byMachine } from "@/lib/direction";
import { dayAfter, dayBefore, workDateOf, workDayPunches } from "@/lib/roster";

/* The punches a time-correction card shows beside what the correction asks
   for (IT, 4 December 2026).

   A card used to show only the requested times, so a missed punch-out read
   "In —" even when the person had punched in that morning, and HR decided an
   18:30 leaving without seeing when the day began. The card now shows what the
   site already holds for the day too: the side the correction leaves alone is
   filled from the record, and Working is measured over the two together.

   Read from the day before to the next noon, as the register reads a month: a
   night shift's leaving is the next morning, and a 24-hour shift's arrival the
   day before can own this morning's punch (lib/direction.js). Asked once per
   person and day, until somebody presses Refresh. */

const FIELDS = ["name", "employee", "time", "log_type", "device_id", "skip_auto_attendance"];
/* What the register falls back to when a login is refused the fuller read. */
const PLAIN = ["name", "employee", "time", "log_type"];

const asked = new Map();
let version = 0;
const listeners = new Set();

/** The punches around `day` for `employee`, each machine's direction settled,
    or null when the site would not say — the card then says so rather than
    drawing an empty day that reads as a fact. */
export function punchesAround(employee, day) {
	const key = `${employee}|${day}`;
	if (!asked.has(key)) {
		const filters = [["employee", "=", employee],
			["time", ">=", `${dayBefore(day)} 00:00:00`], ["time", "<=", `${dayAfter(day)} 11:59:59`]];
		asked.set(key, listAll("Employee Checkin", FIELDS, filters, 200)
			.catch(() => listAll("Employee Checkin", PLAIN, filters, 200))
			.then(byMachine)
			.catch(() => {
				asked.delete(key); // a refused read is asked again next time the card draws
				return null;
			}));
	}
	return asked.get(key);
}

/** The first In and last Out on record for the work day `day`, out of
    `punchesAround`'s rows. A punch set aside by an earlier correction is not
    on the day; `shiftOn(iso)` is the person's Shift Type window, or null. */
export function onRecord(rows, day, shiftOn) {
	return workDayPunches((rows || []).filter((c) => workDateOf(c, shiftOn) === day), day);
}

/** Forget every answer, and have every card on screen ask again. Refresh. */
export function forgetCardPunches() {
	asked.clear();
	version += 1;
	listeners.forEach((f) => f());
}

/** For `useSyncExternalStore`: how many times the answers were forgotten, and
    a subscription to the next time. */
export const cardPunchesVersion = () => version;
export function onForgetCardPunches(f) {
	listeners.add(f);
	return () => listeners.delete(f);
}
