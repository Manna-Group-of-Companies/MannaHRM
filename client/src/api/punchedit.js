import { apiCreate, apiUpload, apiWrite, listAll } from "@/api/client";
import { REG_DOCTYPE } from "@/api/load";
import { getState, set } from "@/store";
import { dmy, nowStamp } from "@/lib/format";
import { OT_APPROVED, OT_REJECTED, otLimitMinutes } from "@/lib/overtime";
import { editPlan, nextDay } from "@/lib/punchedit";
import { byMachine } from "@/lib/direction";
import { needsOfficeApproval } from "@/lib/correctionscope";
import { correctionSummary, localStamp, writeCorrection } from "@/features/approvals/decide";

/* The write behind an edited day. What an edit is allowed to be, and why, is
   lib/punchedit.js; this is only what the site hears.

   **Saving changes the time now** (17 September 2026, asked for by HR). It
   raised a request for hr@mannarubber.com to approve from the morning of the
   same day, and HR asked for the time to go in at once instead. So Save writes
   the correction as Approved, decided by whoever saved it, and then the punch —
   through `writeCorrection`, the same function Approve uses, so a saved day and
   an approved one are written identically.

   **Except for somebody tagged Office** (HR, 23 December 2026): any login but
   the HR office's own raises a Pending Approval correction and writes no
   punch, and the day changes when hr@mannarubber.com approves it. A cleared
   time has no correction to wait on, so that login is the one to clear it.

   What that gives up is a second pair of eyes on somebody's wages. What it
   keeps is the trail: the correction, who saved it and when, the reason, the
   punch marked REG-<user>, and the machine's punch set aside rather than
   deleted.

   **Clearing a time** (22 October 2026, asked for by HR) sets that side's
   punches aside the same way and writes none. A correction carries times, not
   the absence of one — the site refuses one with neither — so a cleared side
   leaves its trail as a comment on each punch it set aside: who, when, why.

   **An attachment goes on the correction** (4 December 2026, Factor HR's form
   has one): uploaded after the correction is saved, private, as a file on that
   record — the doctype has no field for it, and needs none. */

const REG_FIELDS = ["name", "status", "owner"];

/**
 * Save one edited day's Time In / Time Out: an Approved correction, then the punches.
 *
 * @param {object} emp  the Employee row
 * @param {string} day  `YYYY-MM-DD`
 * @param {{in: string, out: string, outDay?: string, reason: string, file?: File|null}} next
 *        `outDay` is the Punch Out Date (lib/punchedit.js); `file` is put on the correction
 * @returns {Promise<{ok: boolean, msg: string}>}
 */
export async function saveDayEdit(emp, day, next) {
	const s = getState();
	const dt = s.regDoctype || REG_DOCTYPE;
	const user = s.user || "";
	/* Optional since 17 September 2026: requiring one kept Save grey with nothing
	   saying why, which HR read as Save not working. Blank still leaves a trail —
	   who changed it is on the correction, and on the punch as REG-<user>. */
	const reason = String(next.reason || "").trim()
		|| `Changed on Attendance Regularization by ${user || "the dashboard"}`;

	let punches;
	let open;
	try {
		[punches, open] = await Promise.all([
			listAll("Employee Checkin",
				["name", "time", "log_type", "skip_auto_attendance", "device_id"],
				/* The next day too: a night's out is the next morning's, and the
				   plan keeps to the day's own punches (lib/punchedit.js `ownPunches`). */
				[["employee", "=", emp.name], ["time", ">=", day + " 00:00:00"], ["time", "<=", nextDay(day) + " 23:59:59"]])
				.then(byMachine),
			listAll(dt, REG_FIELDS,
				[["employee", "=", emp.name], ["attendance_date", "=", day], ["status", "in", ["Draft", "Pending Approval"]]]),
		]);
	} catch (e) {
		return { ok: false, msg: `The day could not be read, so nothing was saved (${e.message}).` };
	}

	const plan = editPlan(day, punches, next);
	if (!plan.ok) return { ok: false, msg: plan.why };
	const times = Boolean(plan.requestedIn || plan.requestedOut);
	const ask = needsOfficeApproval(user, emp);
	if (ask && (plan.cleared.in || plan.cleared.out)) {
		return { ok: false, msg: `${emp.employee_name || emp.name} is office staff, so only hr@mannarubber.com can clear a time. Nothing was saved.` };
	}
	/* Refused before anything is written: a clear alone makes no correction,
	   so there would be nothing to put the file on. */
	if (next.file && !times) {
		return { ok: false, msg: "An attachment goes on a correction, so it needs a Punch In or a Punch Out time." };
	}
	const said = [];
	if (times) {
		const r = await saveTimes(emp, day, plan, reason, open, dt, user, ask);
		if (!r.ok) return r;
		said.push(r.msg);
		if (next.file) said.push(await attachFile(next.file, r.regName, dt));
	}
	if (plan.cleared.in || plan.cleared.out) said.push(await clearSides(emp, day, plan, reason, user));
	return { ok: true, msg: said.join(" ") };
}

/**
 * One file onto one correction. A refusal does not undo the time: the
 * correction and its punches are right, and the sentence says the file is
 * not on it — opening the day again and choosing the file adds it then.
 *
 * @returns {Promise<string>} what happened, as the page says it
 */
export async function attachFile(file, regName, dt = getState().regDoctype || REG_DOCTYPE) {
	if (!regName) return "The attachment was not added: the correction has no name.";
	try {
		await apiUpload(file, { doctype: dt, name: regName });
		return `${file.name || "The file"} is attached to ${regName}.`;
	} catch (e) {
		return `The attachment was not added to ${regName} (${e.message}) — open the day again and choose the file.`;
	}
}

/** The punches of each cleared side, set aside and each given a comment.
    @returns {Promise<string>} what happened, as the page says it */
async function clearSides(emp, day, plan, reason, user) {
	/* By the side the plan set it aside for, not its key: a leaving punched as
	   IN is cleared with Time Out. */
	const sides = plan.skip.filter((c) => (c.side === "out" ? plan.cleared.out : plan.cleared.in));
	const done = [];
	const stuck = [];
	for (const c of sides) {
		const p = `${c.log_type === "OUT" ? "OUT" : "IN"} ${String(c.time).slice(11, 16)}`;
		const w = await apiWrite("Employee Checkin", c.name, { skip_auto_attendance: 1 });
		if (!w.ok) { stuck.push(`${p} (${w.error})`); continue; }
		done.push(p);
		/* The trail. A comment that does not land leaves the punch set aside and
		   the change in the punch's own history, so it is not worth failing on. */
		await apiCreate("Comment", {
			comment_type: "Comment", reference_doctype: "Employee Checkin", reference_name: c.name,
			content: `Cleared from ${dmy(day)} on Attendance Regularization by ${user || "the dashboard"}: ${reason}`,
		}).catch(() => null);
	}
	const marked = await listAll("Attendance", ["name", "status"],
		[["employee", "=", emp.name], ["attendance_date", "=", day], ["docstatus", "=", 1]]).catch(() => []);
	const which = [plan.cleared.in && "Time In", plan.cleared.out && "Time Out"].filter(Boolean).join(" and ");
	return `${dmy(day)}: ${which} cleared.`
		+ (done.length ? ` Set aside, kept on record: ${done.join(", ")}.` : "")
		+ (stuck.length ? ` Could not set aside ${stuck.join("; ")} — mark it Skip Auto Attendance on the site.` : "")
		+ (marked.length ? ` ${marked[0].name} already marks the day ${marked[0].status || "decided"}, and the shift job will not rebuild it until that row is cancelled on the site.` : "");
}

/** The new times: an Approved correction, then the punches. `ask` raises the
    correction for approval instead, and writes no punch. */
async function saveTimes(emp, day, plan, reason, open, dt, user, ask) {
	const times = {
		requested_in: plan.requestedIn || null,
		requested_out: plan.requestedOut || null,
		reason,
	};
	const decided = ask ? { status: "Pending Approval" }
		: { status: "Approved", decided_by: user || null, decided_on: localStamp() };
	/* A next-morning out says its date, or "Out 06:00" reads as that morning's. */
	const outOn = plan.requestedOut && plan.requestedOut.slice(0, 10) !== day ? ` on ${dmy(plan.requestedOut)}` : "";
	const said = [plan.requestedIn && `In ${plan.requestedIn.slice(11, 16)}`, plan.requestedOut && `Out ${plan.requestedOut.slice(11, 16)}${outOn}`]
		.filter(Boolean).join(", ");

	/* One correction per person per day. A request still waiting from before
	   Save changed the time directly is the one this saves, rather than leaving
	   it in the queue to be approved a second time on top. */
	const waiting = (open || [])[0];
	let regName;
	if (waiting) {
		const r = await apiWrite(dt, waiting.name, { ...times, ...decided });
		if (!r.ok) return { ok: false, msg: `The site refused to change ${waiting.name}, so nothing was saved: ${r.error}` };
		regName = waiting.name;
	} else {
		try {
			const reg = await apiCreate(dt, {
				employee: emp.name,
				employee_name: emp.employee_name,
				company: emp.company,
				attendance_date: day,
				...times,
				approver_type: "HR",
				...decided,
			});
			regName = (reg && reg.name) || "";
		} catch (e) {
			return { ok: false, msg: `The site refused the correction, so nothing was saved: ${e.message}` };
		}
	}

	if (ask) {
		return { ok: true, regName, msg: `${dmy(day)} (${said}) is sent to hr@mannarubber.com for approval. The day changes when it is approved.` };
	}

	const w = await writeCorrection({ employee: emp.name, attendance_date: day, ...times }, user,
		plan.night == null ? {} : { night: plan.night });
	if (!w.ok) {
		/* Approved with its punch missing looks handled and is not. Put back to
		   Pending, where Dashboard → Approvals lists it to be finished, and say so. */
		const back = regName
			? await apiWrite(dt, regName, { status: "Pending Approval", decided_by: null, decided_on: null })
			: { ok: false, error: "the correction has no name" };
		return {
			ok: false,
			msg: `The time was not saved: ${w.error} `
				+ (back.ok
					? `${regName} is left pending on Dashboard → Approvals to try again.`
					: `${regName || "The correction"} still says Approved (${back.error}) — fix it on the site.`),
		};
	}

	if (regName) {
		const cur = getState().approvals;
		set({ approvals: { ...cur, attendance: (cur.attendance || []).filter((r) => r.name !== regName) } });
	}

	return {
		ok: true,
		regName,
		msg: `${dmy(day)} saved${said ? ` (${said})` : ""}${regName ? ` — ${regName}` : ""}. ${correctionSummary(w, day)}`,
	};
}

/* ---------------------------------------------------------------------------
   Overtime HR grants for one person and one day — Employee Overtime.

   Since 16 September 2026 this row is the only OT anywhere in the app. One row
   per person per day: the day's existing row is read first and changed rather
   than a second one added (the doctype's controller refuses a second once the
   app is installed; until then this read is what stops a day being paid twice).

   Since 18 November 2026 OT needs approval (lib/overtime.js), and HR typing
   hours here is that approval — so the row is written Approved, with who and
   when. Zero hours on a day that has a row rejects it rather than deleting it:
   a deleted row would bring the punches' OT straight back as pending on Daily
   Detail.
   --------------------------------------------------------------------------- */
export async function saveOvertime(emp, day, hours, reason, weekOff = false) {
	/* Six places: the OT clock has seconds, and two places is 36 of them. */
	const h = Math.round(Number(hours) * 1e6) / 1e6;
	const limit = otLimitMinutes(weekOff) / 60;
	if (!isFinite(h) || h < 0 || h > limit) return { ok: false, msg: `OT hours must be between 0 and ${limit}.` };
	let rows;
	try {
		rows = await listAll("Employee Overtime", ["name", "hours"], [["employee", "=", emp.name], ["ot_date", "=", day]]);
	} catch (e) {
		return { ok: false, msg: `The day's overtime could not be read, so nothing was changed (${e.message}).` };
	}
	const cur = rows[0];
	try {
		if (!h && !cur) return { ok: true, msg: "" };
		const user = getState().user || null;
		const doc = {
			hours: h, reason: String(reason || "").trim() || null, entered_by: user,
			status: h ? OT_APPROVED : OT_REJECTED, approved_by: user, approved_on: nowStamp() + ":00",
		};
		if (!h) {
			const r = await apiWrite("Employee Overtime", cur.name, doc);
			if (!r.ok) return { ok: false, msg: `The site refused the OT change: ${r.error}` };
			return { ok: true, msg: `OT for ${dmy(day)} removed.` };
		}
		if (cur) {
			const r = await apiWrite("Employee Overtime", cur.name, doc);
			if (!r.ok) return { ok: false, msg: `The site refused the OT change: ${r.error}` };
			return { ok: true, msg: `OT for ${dmy(day)} is now ${h} hrs.` };
		}
		await apiCreate("Employee Overtime", {
			...doc, employee: emp.name, employee_name: emp.employee_name, company: emp.company, ot_date: day,
		});
		return { ok: true, msg: `${h} hrs OT added for ${dmy(day)}.` };
	} catch (e) {
		return { ok: false, msg: `The site refused the OT: ${e.message}` };
	}
}
