import { apiCreate, apiWrite, listAll } from "@/api/client";
import { load, REG_DOCTYPE } from "@/api/load";
import { getState, set } from "@/store";
import { dmy } from "@/lib/format";
import { endsNextDay, nextDay, ownPunches, supersededBy } from "@/lib/punchedit";
import { byMachine } from "@/lib/direction";
import { officeRefusal, queueScope, whyNotDecide } from "@/lib/correctionscope";
import { afterCorrection, giveBack } from "@/api/absencerule";

/* ---------------------------------------------------------------------------
   Deciding one time correction — the tick and the cross on a card.

   **Approving writes the missing punch, never `Attendance`.** Attendance is
   generated from `Employee Checkin` by the shift job; a hand-written row is
   invisible to the thing that would have created it (CLAUDE.md §5). So an
   approval here is two writes: the request's status, then the punches.

   ## Why the site goes first

   The status is written before any punch, because the status write is where
   the site gets its say. Frappe checks the person's roles on it, and — once
   `manna_hr` is installed — the approval workflow's routing and self-approval
   rules, and `regularization.on_update` writes the punches itself, in the same
   transaction. Writing punches first would put a refused approval's punches on
   the record anyway, which is the client deciding.

   ## Why this page then writes whatever the site did not

   Today the site keeps this doctype as `custom: 1`, and a custom doctype's
   controller does not run (CLAUDE.md §7). Approving there flips the status and
   nothing else: a request that says Approved, on a day that is still missing
   its punch, is the worst of the three outcomes because it looks handled. So
   after the status, the day's punches are read back and any requested one the
   site does not hold is written from here — as the approver, under the
   approver's own permission on `Employee Checkin`.

   On a site where the hook did run, that read finds its punches and nothing is
   written twice. The read is the same check that makes a retry safe.

   ## If a punch is refused

   The status goes back to Pending Approval, so the request stays in the queue
   rather than leaving it half done. A punch that did land stays — a punch is
   evidence and this app never deletes one — and the next attempt finds it and
   skips it.
   --------------------------------------------------------------------------- */

export const OPEN = "Pending Approval";
export const APPROVED = "Approved";
export const REJECTED = "Rejected";

/** `device_id` on a punch written for a correction. The prefix is what
    `checkin.py` reads to call it a regularization — not geofenced and not
    stamped with the server's clock, because recording a time other than now is
    the point of it. The same spelling `regularization.apply` uses. */
export const regDevice = (user) => "REG-" + (user || "dashboard");

/**
 * A requested time as the datetime a punch carries.
 *
 * The doctype's two fields are Datetimes, but a row can come back as a bare
 * clock time — `"16:10:00"` — and that is pinned to the day the request is
 * about. Cut to the second, because Frappe may add microseconds and an exact
 * match against an existing punch is how a retry avoids writing it twice.
 */
export function punchTime(day, v) {
	const s = String(v == null ? "" : v).trim();
	if (!s) return "";
	const bare = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
	if (bare) return `${day} ${bare[1].padStart(2, "0")}:${bare[2]}:${bare[3] || "00"}`;
	return s.replace("T", " ").slice(0, 19);
}

/** The punches an approval of `r` records, in order. */
export function punchesFor(r) {
	const day = String(r.attendance_date || "").slice(0, 10);
	return [["IN", r.requested_in], ["OUT", r.requested_out]]
		.map(([log_type, v]) => ({ log_type, time: punchTime(day, v) }))
		.filter((p) => p.time);
}

/** The punches still to write, given what the site already holds.
    Matched on the second alone: two punches for one person at the same second
    add nothing to how a day pairs, and a retry of this page's own write is the
    case this exists for. */
export function missingPunches(wanted, existing) {
	const have = new Set((existing || []).map((c) => String(c.time || "").slice(0, 19)));
	return wanted.filter((p) => !have.has(p.time));
}

/**
 * The logins that may decide a correction they raised themselves.
 *
 * Only the HR office's own login (IT, 4 December 2026). HR enters corrections
 * for other people — a missed punch, a machine that was down — and is also the
 * desk that decides them, so the second-person rule left its own entries stuck
 * in the queue with nobody else to clear them. Every other login still needs
 * somebody else to decide what it raised. Spelled in lower case; the check
 * lower-cases the signed-in user.
 */
export const DECIDES_WHAT_IT_RAISES = new Set(["hr@mannarubber.com"]);

/**
 * Why the signed-in person may not decide this one, or "".
 *
 * Both halves of the workflow's rule, said here so the refusal is a sentence
 * rather than a Frappe error — the site still checks, once it can. Raising a
 * request and deciding it is one person agreeing with themselves; so is
 * deciding a request about your own attendance, whoever raised it.
 *
 * `DECIDES_WHAT_IT_RAISES` lifts the first half only. The second is lifted for
 * nobody: a correction about the login's own attendance still goes to
 * somebody else, and the site refuses it too (`regularization.py`).
 */
export function notYours(r, user, myEmployee) {
	if (!user) return "";
	if (r.owner && r.owner === user && !DECIDES_WHAT_IT_RAISES.has(String(user).toLowerCase())) {
		return "You raised this correction, so deciding it is somebody else's job.";
	}
	if (myEmployee && myEmployee === r.employee) {
		return "This is your own attendance. It goes to HR, not to you.";
	}
	return "";
}

/** Now, as the site writes a datetime — `YYYY-MM-DD HH:MM:SS` on the browser's
    own clock. Local rather than ISO: the site stores naive times in its own
    zone, Asia/Kolkata, and an ISO string would land five and a half hours out. */
export function localStamp(d = new Date()) {
	const p = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} `
		+ `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const said = (p) => `${p.log_type} ${p.time.slice(11, 16)}`;

/** Drop what Attendance Regularization read before this decision. Its month and
    register are cached by key, so without this an approved time stays hidden
    behind the old punch until somebody presses Refresh — which reads as the
    approval not having worked. Emptying `state` makes the next visit read again. */
export function forgetAttendanceReads() {
	const s = getState();
	set({ regMonth: { ...s.regMonth, state: "" }, regGrid: { ...s.regGrid, state: "" } });
}

/**
 * After a decision the site has taken: the request leaves its queue on screen
 * now, and the dashboard reads the site again in the background.
 *
 * **Not awaited** (26 November 2026). The dialog used to wait on `load()` —
 * every employee, every queue, and until then every Attendance row, 182 reads
 * on the live site — and sat on "Saving…" for minutes after the decision had
 * already landed. What the reload brings back is the queue as the site now has
 * it, which this has already drawn.
 *
 * @param {"attendance"|"leave"} queue
 * @param {string} name the request just decided
 */
export function afterDecision(queue, name, { reload = true } = {}) {
	const cur = getState().approvals || {};
	set({ approvals: { ...cur, [queue]: (cur[queue] || []).filter((x) => x.name !== name) } });
	forgetAttendanceReads();
	/* A bulk decision reads the site back once, after the last row, not once a row. */
	if (reload) void load().catch(() => {});
}

/**
 * Approve or reject one correction, and read the queue back.
 *
 * @param {object} r the request as the queue holds it
 * @param {"Approve"|"Reject"} action
 * @param {string} [note] the decision note, shown back to the employee
 * @param {{reload?: boolean}} [opts] `reload: false` leaves reading the queue back to the caller
 * @returns {Promise<{ok: boolean, msg: string, persisted: boolean}>}
 */
export async function decideCorrection(r, action, note, { reload = true } = {}) {
	const s = getState();
	const dt = s.regDoctype || REG_DOCTYPE;
	const user = s.user || "";
	const approve = action === "Approve";
	const verb = approve ? "approve" : "reject";
	const fail = (msg, persisted = false) => ({ ok: false, msg, persisted });

	if (!r || !r.name) return fail("This request has no document behind it, so there is nothing to decide.");
	if (r.status !== OPEN) return fail(`${r.name} is ${r.status || "not open"} — only a pending request is decided.`);
	/* Group HR and the employee's own company decide (HR, 30 November 2026):
	   the site's scope, or the companies this login reads where the site has
	   not said. A sentence before the write; the site still decides. */
	const no = whyNotDecide(queueScope(s.regScope, s.companies), r, s.byName)
		|| officeRefusal(user, (s.byName || {})[r.employee]);
	if (no) return fail(no);

	const wanted = punchesFor(r);
	if (approve && !wanted.length) {
		return fail(`${r.name} has neither a punch-in nor a punch-out time, so approving it would record nothing.`);
	}

	/* A failed lookup lets the decision through rather than blocking every
	   approver on a read — the site's own permissions still stand behind it. */
	const mine = user
		? await listAll("Employee", ["name"], [["user_id", "=", user]])
			.then((rows) => (rows && rows[0] ? rows[0].name : ""))
			.catch(() => "")
		: "";
	const why = notYours(r, user, mine);
	if (why) return fail(why);

	const res = await apiWrite(dt, r.name, {
		status: approve ? APPROVED : REJECTED,
		decided_by: user || null,
		decided_on: localStamp(),
		decision_note: String(note || "").trim() || null,
	});
	if (!res.ok) return fail(`The site refused to ${verb} ${r.name}: ${res.error || "no reason given"}.`);

	if (!approve) {
		afterDecision("attendance", r.name, { reload });
		return { ok: true, persisted: true, msg: `${r.name} rejected. Nothing was written to attendance.` };
	}

	const day = String(r.attendance_date || "").slice(0, 10);
	const undo = async (why) => {
		const back = await apiWrite(dt, r.name, { status: OPEN, decided_by: null, decided_on: null });
		// Still in the queue on screen; the site is read again behind the message.
		void load().catch(() => {});
		return fail(back.ok
			? `${r.name} is back to Pending Approval: ${why}`
			: `${r.name} is marked Approved but its punches are not all written, and putting it back to `
				+ `Pending failed too (${back.error}). ${why} HR has to finish this one on the desk.`,
		back.ok ? false : true);
	};

	const w = await writeCorrection(r, user);
	if (!w.ok) return undo(w.error);

	afterDecision("attendance", r.name, { reload });
	return { ok: true, persisted: true, msg: `${r.name} approved. ${correctionSummary(w, day)}` };
}

/**
 * Decide several requests one after another — Bulk Approve / Reject on the
 * Leave and Attendance tabs (HR, 9 December 2026).
 *
 * Each goes through `decideOne` — the same call the card's tick or cross
 * makes — so the site checks each one on its own and each says what it wrote.
 * A refusal stops nothing: the rest are still decided, and every refusal is
 * named with its reason. The queues are read back once, after the last one.
 *
 * @param {(r: object, action: string, note: string, opts: {reload: boolean}) => Promise<{ok: boolean, msg: string}>} decideOne
 * @param {object[]} rows
 * @param {"Approve"|"Reject"} action
 * @param {string} [note] one note, for every one
 * @param {(done: number, total: number) => void} [progress]
 * @param {string} [noun] what one of them is called, for the summary
 * @returns {Promise<{done: string[], failed: {name: string, who: string, msg: string}[], msg: string}>}
 */
export async function decideMany(decideOne, rows, action, note, progress, noun = "request") {
	const list = (rows || []).filter(Boolean);
	const done = [];
	const failed = [];
	for (let i = 0; i < list.length; i++) {
		const r = list[i];
		const res = await decideOne(r, action, note, { reload: false });
		if (res.ok) done.push(r.name);
		else failed.push({ name: r.name || "", who: r.employee_name || r.employee || "", msg: res.msg });
		if (progress) progress(i + 1, list.length);
	}
	if (done.length) {
		forgetAttendanceReads();
		void load().catch(() => {});
	}
	const verb = action === "Approve" ? "approved" : "rejected";
	const msg = (done.length ? `${done.length} ${noun}${done.length === 1 ? "" : "s"} ${verb}. ` : "")
		+ (failed.length
			? `${failed.length} not ${verb}: ` + failed.map((f) => `${f.who || f.name} — ${f.msg}`).join(" ")
			: "")
		+ (!list.length ? `Nothing selected — tick the ${noun}s first.` : "");
	return { done, failed, msg: msg.trim() };
}

/** Bulk Approve / Reject on the Attendance tab: each correction as its own tick would. */
export const decideCorrections = (rows, action, note, progress) =>
	decideMany(decideCorrection, rows, action, note, progress, "attendance correction");

/**
 * Write the punches a decided correction records, and set aside the ones they
 * replace. Shared by Approve and by saving a time straight from Attendance
 * Regularization (17 September 2026), so the two can never write a day
 * differently.
 *
 * **Approving writes the missing punch, never `Attendance`**, and a punch is
 * never deleted — the one replaced is marked `skip_auto_attendance`.
 *
 * @param {object} r  the correction: `employee`, `attendance_date`, `requested_in`, `requested_out`
 * @param {string} user  who decided it, for the punch's `device_id`
 * @param {{night?: boolean}} [opts] `night`: the person's shift ends the next day — read from
 *        their shift when not given (`nightShiftOf`)
 * @returns {Promise<{ok: boolean, error?: string, made: object[], kept: object[], setAside: object[], stuck: string[], marked: object[], leave: object|null}>}
 */
export async function writeCorrection(r, user, opts = {}) {
	const day = String(r.attendance_date || "").slice(0, 10);
	const wanted = punchesFor(r);
	const made = [];
	const restored = [];
	const none = { made, restored, kept: [], setAside: [], stuck: [], marked: [], leave: null };
	if (!wanted.length) return { ...none, ok: false, error: "there is neither a punch-in nor a punch-out time to record." };

	/* The office absence rule's leave for this day goes back before any punch
	   is written, as regularization.apply does on the site: while it stands,
	   hrms builds the corrected day as On Leave whatever the punches say, and
	   sets them aside. A leave that cannot be given back stops the correction
	   here, with nothing written. */
	const back = await giveBack(r.employee, day);
	if (!back.ok) return { ...none, ok: false, error: `${back.error}. No punch was written — try again.` };

	let existing;
	try {
		existing = await listAll("Employee Checkin", ["name", "time", "log_type", "skip_auto_attendance"],
			[["employee", "=", r.employee], ["time", "in", wanted.map((p) => p.time)]]);
	} catch (e) {
		return { ...none, ok: false, error: `the day's punches could not be read, so writing them could have doubled one (${e.message}).` };
	}

	/* **A punch set aside is not a punch on the day.** Counting it as "already on
	   the site" left a time HR saved twice hidden for good: saved once, set aside
	   by a later save, then skipped on the third as present (17 September 2026,
	   07-Sep-2026 showed its old times after "Already on the site: IN 08:22").
	   Such a punch is put back rather than written a second time. */
	const live = existing.filter((c) => !Number(c.skip_auto_attendance));
	const todo = [];
	for (const p of missingPunches(wanted, live)) {
		const aside = existing.find((c) => Number(c.skip_auto_attendance)
			&& String(c.time || "").slice(0, 19) === p.time
			&& (c.log_type === "OUT") === (p.log_type === "OUT"));
		if (aside && (await apiWrite("Employee Checkin", aside.name, { skip_auto_attendance: 0 })).ok) restored.push(p);
		else todo.push(p);
	}

	for (const p of todo) {
		try {
			await apiCreate("Employee Checkin", {
				employee: r.employee,
				time: p.time,
				log_type: p.log_type,
				device_id: regDevice(user),
				// The shift job must see these. A written punch it skips changes nothing.
				skip_auto_attendance: 0,
			});
			made.push(p);
		} catch (e) {
			return { ...none, ok: false, error: `the site refused the ${said(p)} punch (${e.message}).`
				+ (made.length ? ` ${made.map(said).join(", ")} did land and will be skipped next time.` : "") };
		}
	}

	/* The punches the new times replace, set aside rather than deleted —
	   without this, a later Time In changes nothing, because the earlier punch
	   still wins the day. Only after every new punch landed, so a day is never
	   left with neither. A failure here does not undo anything: the new punches
	   are right, and the old one is named for HR. */
	const inAt = (wanted.find((p) => p.log_type === "IN") || {}).time || "";
	const outAt = (wanted.find((p) => p.log_type === "OUT") || {}).time || "";
	/* The work day's own punches (lib/punchedit.js `ownPunches`, 9 December
	   2026): on a night, the evening of the day and the next morning — never
	   the morning of the day, which is the night before's leaving. Reading the
	   calendar date set that one aside, and the day before lost its out. */
	const night = opts.night ?? nightShiftOf(r.employee);
	const dayPunches = await listAll("Employee Checkin", ["name", "time", "log_type", "skip_auto_attendance", "device_id"],
		[["employee", "=", r.employee], ["time", ">=", day + " 00:00:00"],
			["time", "<=", (night || outAt.slice(0, 10) > day ? nextDay(day) : day) + " 23:59:59"]])
		.then(byMachine)
		.then((rows) => ownPunches(day, rows, inAt, night))
		.catch(() => null);
	const setAside = [];
	const stuck = [];
	/* Said, not swallowed: a read that fails here leaves the old punch winning
	   the day, which looks exactly like the save not working. */
	if (!dayPunches) stuck.push("the day's other punches (they could not be read), so an old time may still show — save again");
	for (const c of supersededBy(dayPunches || [], inAt, outAt)) {
		const w = await apiWrite("Employee Checkin", c.name, { skip_auto_attendance: 1 });
		const p = { log_type: c.log_type, time: String(c.time).slice(0, 19) };
		if (w.ok) setAside.push(p);
		else stuck.push(`${c.name} (${said(p)}): ${w.error}`);
	}

	/* The office absence rule: the leave this day gave back (above) goes to
	   the month's next absence, if it has one. */
	// Two reads that need nothing from each other, asked for together.
	const [after, marked] = await Promise.all([
		afterCorrection(r.employee, day),
		listAll("Attendance", ["name", "status"],
			[["employee", "=", r.employee], ["attendance_date", "=", day], ["docstatus", "=", 1]])
			.catch(() => []),
	]);
	const leave = back.returned.length || after
		? { given: [], refused: [], waiting: [], ...(after || {}), returned: [...back.returned, ...((after && after.returned) || [])] }
		: null;

	/* `marked`: `hrms` will not rebuild a day it has already marked — it returns
	   quietly when a row exists. Cancelling it is `regularization.py`'s job, on
	   the server; this page never writes Attendance, so it says so instead. */

	return { ok: true, made, restored, kept: wanted.filter((p) => !made.includes(p) && !restored.includes(p)), setAside, stuck, marked, leave };
}

/** Whether `employee`'s shift ends the next day — a night shift — as far as
    the shift windows read so far say. Unknown is a day shift: the calendar
    date, as before 9 December 2026. */
export function nightShiftOf(employee) {
	const s = getState();
	const shift = ((s.byName || {})[employee] || {}).default_shift || "";
	return endsNextDay((s.shiftWindows || {})[shift] || null);
}

/** What the office absence rule did after a correction, as one sentence, or "". */
export function leaveSummary(leave) {
	if (!leave) return "";
	const back = leave.returned.map((x) => dmy(x.day)).join(", ");
	const given = leave.given.map((x) => dmy(x.day)).join(", ");
	const refused = leave.refused.map((x) => `${dmy(x.day)} (${x.error})`).join("; ");
	return (back ? `The Casual Leave the month's first absence took on ${back} is given back. ` : "")
		+ (given && back ? `${given}, the next absence, takes it instead. ` : "")
		+ (given && !back ? `${given} is taken as this month's Casual Leave, the first absence. ` : "")
		+ (refused ? `The office absence rule could not finish: ${refused}. ` : "")
		+ (!given && (leave.waiting || []).length
			? `${leave.waiting.map((x) => dmy(x.day)).join(", ")} stays Absent: no Casual Leave left to give. ` : "");
}

/** What `writeCorrection` did, in the sentences the page shows. */
export function correctionSummary(w, day) {
	return (w.made.length ? `Punches written for ${dmy(day)}: ${w.made.map(said).join(", ")}. ` : "")
		+ ((w.restored || []).length ? `Put back from set aside: ${w.restored.map(said).join(", ")}. ` : "")
		+ leaveSummary(w.leave)
		+ (w.kept.length ? `Already on the site: ${w.kept.map(said).join(", ")}. ` : "")
		+ (w.setAside.length ? `Set aside, kept on record: ${w.setAside.map(said).join(", ")}. ` : "")
		+ (w.stuck.length ? `Could not set aside ${w.stuck.join("; ")} — mark it Skip Auto Attendance on the desk. ` : "")
		+ (w.marked.length
			? `${w.marked[0].name} already marks the day ${w.marked[0].status || "decided"}, and the shift job `
				+ "will not rebuild it until that row is cancelled on the desk."
			: "Attendance for the day is built from these when the shift job next runs.");
}
