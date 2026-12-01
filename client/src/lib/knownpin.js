/* ---------------------------------------------------------------------------
   A machine number HR has said belongs to somebody already on the site
   (asked for 1 December 2026).

   New on the machine lists every pin no Employee carries. Some of those are
   not new people: a second enrolment of somebody already created (Thoufeek,
   121 and 122), a spelling the machine was given (Neelam / NILAM), a leaver
   whose finger was never deleted (Kelment, left 2023). The site cannot tell
   any of them from a stranger — the names do not match, and three different
   SULENDRA ORAONs are on file — so nothing here decides by name. HR says so,
   one card at a time, and the card goes.

   What HR said is a comment on the pin's `Attendance Device User`, latest
   winning, the way the org chart and the resume criteria are kept: that
   doctype is the bridge's and its `employee` field is read-only, filled from
   `Employee.attendance_device_id`.

   Saying so delivers nothing. The pin's punches keep waiting on the site, as
   they did while the card showed — linking a second pin to a person is the
   machine's job (delete the duplicate) or the Employee's (its machine
   number), not this note's.
   --------------------------------------------------------------------------- */

export const KNOWN_HEAD = "Already an employee";

/** The comment HR's choice is saved as; no employee takes the card back. */
export function knownNote(emp) {
	if (!emp) return `${KNOWN_HEAD}: none`;
	const code = emp.employee_number ? ` (${emp.employee_number})` : "";
	return `${KNOWN_HEAD}: ${emp.name}${code} ${emp.employee_name || ""}`.trim();
}

const text = (html) => String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** What one comment says: `{employee, label}` for a note naming somebody,
    `{employee: null}` for one taking it back, `null` for any other comment. */
export function parseKnown(content) {
	const m = text(content).match(new RegExp(`^${KNOWN_HEAD}:\\s*(\\S+)\\s*(.*)$`, "i"));
	if (!m) return null;
	if (/^none$/i.test(m[1])) return { employee: null, label: "" };
	return { employee: m[1], label: m[2].trim() || m[1] };
}

/** The latest note's `{employee, label}`, or null — no note, or taken back.
    @param {{content: string, creation: string}[]} comments */
export function latestKnown(comments) {
	const notes = (comments || [])
		.map((c) => ({ at: String(c.creation || ""), said: parseKnown(c.content) }))
		.filter((c) => c.said)
		.sort((a, b) => b.at.localeCompare(a.at));
	return notes[0]?.said.employee ? notes[0].said : null;
}

const words = (s) => String(s || "").toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);

function distance(a, b) {
	let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const cur = [i];
		for (let j = 1; j <= b.length; j++) {
			cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		}
		prev = cur;
	}
	return prev[b.length];
}

/** Whom HR is most likely pointing at, to start the picker on — a guess HR
    confirms, never one acted on. The same first name, or one spelt within two
    letters of it with the same surname (Neelam / NILAM CHORANTH). A shared
    surname alone is no match: GANESH ORAON is not Gurmit Oraon. */
export function likelyEmployees(nameOnDevice, people) {
	const [first, ...rest] = words(nameOnDevice);
	if (!first) return [];
	const last = rest[rest.length - 1];
	const score = (p) => {
		const [f, ...r] = words(p.employee_name);
		if (!f) return 0;
		const l = r[r.length - 1];
		if (f === first) return last && l === last ? 3 : 2;
		if (last && l === last && first.length >= 4 && distance(f, first) <= 2) return 1;
		return 0;
	};
	return people
		.map((p) => [p, score(p)])
		.filter(([, s]) => s > 0)
		.sort((a, b) => b[1] - a[1] || (b[0].status === "Active") - (a[0].status === "Active"))
		.map(([p]) => p);
}
