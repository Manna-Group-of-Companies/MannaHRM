import { api, apiCall, listAll, whoami } from "@/api/client";
import { knownNote, latestKnown } from "@/lib/knownpin";

/* The site half of lib/knownpin.js: which waiting pins HR has said are
   somebody already on file, and saying so. A comment on the pin's
   `Attendance Device User`, written as the signed-in person. */

const key = (device, pin) => `${device}|${String(pin).trim()}`;

/** `attendance_device|pin` → {user, said}: the pin's Attendance Device
    User and its latest note's `{employee, label}` (null for none). A pin whose
    notes cannot be read counts as unsaid, so its card stays — a card shown
    once too often costs a glance, one hidden by mistake costs somebody's
    punches. */
export async function readKnown(rows) {
	if (!rows.length) return {};
	const users = await listAll("Attendance Device User", ["name", "attendance_device", "device_user_id"],
		[["device_user_id", "in", [...new Set(rows.map((r) => String(r.pin).trim()))]]], 500);
	const out = {};
	await Promise.all(users.map(async (u) => {
		const k = key(u.attendance_device, u.device_user_id);
		if (!rows.some((r) => key(r.attendance_device, r.pin) === k)) return;
		let said = null;
		try {
			const r = await api("/api/method/frappe.desk.form.load.getdoc", { doctype: "Attendance Device User", name: u.name });
			said = latestKnown(r?.docinfo?.comments);
		} catch { /* unsaid — see above */ }
		out[k] = { user: u.name, said };
	}));
	return out;
}

export const knownKey = key;

/** Everybody a pin could belong to, leavers included — Kelment left in 2023
    and his finger is still on MRP Gate 1. */
export const everyEmployee = () =>
	listAll("Employee", ["name", "employee_number", "employee_name", "company", "status", "attendance_device_id"], null, 5000);

/** Say the pin is `emp` (an Employee row), or take that back with null. */
export async function sayKnown(user, emp) {
	const me = await whoami();
	await apiCall("frappe.desk.form.utils.add_comment", {
		reference_doctype: "Attendance Device User", reference_name: user,
		content: knownNote(emp), comment_email: me, comment_by: me,
	});
}
