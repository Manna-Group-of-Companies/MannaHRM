import { NEW_EMP_ELSEWHERE, NEW_EMP_STEPS, punchesOnApp, punchesOnMachine } from "../data/employees.js";
import { ageOn, todayIso } from "./format.js";
import { CASUAL_LEAVE_FIELD, LEAVE_TYPE_NAME, notMonthly, perMonthProblem } from "./monthlyleave.js";

/* ---------------------------------------------------------------------------
   What the Create Employee wizard will send, and what it refuses to send,
   worked out without a browser.

   Everything here is a pure function of what somebody typed, so the two checks
   that actually matter — a duplicate Emp Code and a duplicate Machine Code —
   can be argued about in `tests/newemp.test.js` with no site and no React. The
   posting itself is `api/employee.js`; this is only what it will do, and
   `features/employees/CreateEmployee.jsx` is only how it is asked.

   Relative imports, not the `@` alias, for exactly that reason: `npm test` runs
   these files in Node, where the alias does not exist. Same rule as
   `lib/salary.js` and `routes/paths.js`. CLAUDE.md §2.

   **None of this is enforcement.** It runs in a browser, and a rule enforced in
   a client is a suggestion to anyone holding curl — CLAUDE.md §1. The site is
   what actually validates the document. What these functions buy is the class
   of mistake the site does *not* catch, which is the machine code one below.
   --------------------------------------------------------------------------- */

/** An untouched wizard, and the only definition of what one is.

    `status` is seeded rather than left empty because a new hire is Active, and
    that is true of every record this form will ever create — a required box
    whose answer is never in doubt is a click charged for nothing. `leave_type`
    is seeded for the same reason — Casual Leave is HR's rule for everybody
    (24 September 2026) — and so is how many a month, at the policy's one
    (HR, 17 December 2026): left empty, it was skipped, and a person created
    with no leave reads "No leave has been given" until somebody notices. A
    string, because that is what the number box hands back, and `isBlank`
    compares as text. HR can still type another number, or 0 for none.
    Nothing else is: a default on a name, a code or a date would be a guess, and a guess
    pre-filled into a form is a guess that gets saved.

    The store holds one of these and the page resets to another, which is why it
    is a function rather than an object — two screens sharing one mutable
    literal is how a cleared form comes back holding the last hire's typing. */
export const NEW_EMP_BLANK = () => ({
	step: 0, f: { status: "Active", leave_type: LEAVE_TYPE_NAME, leaves_a_month: "1", [CASUAL_LEAVE_FIELD]: 1 }, busy: "", done: null, err: "",
});

/** Whether nothing has been typed yet, seeded values not counting as typing.

    What it decides is whether the page offers to clear itself and whether it
    warns that leaving keeps the draft — both of which are noise over a form
    nobody has touched. */
export function isBlank(f) {
	const seed = NEW_EMP_BLANK().f;
	return Object.keys({ ...seed, ...f })
		.every((k) => String(f[k] ?? "").trim() === String(seed[k] ?? ""));
}

/** The rows of one step, with its groups flattened away.

    A step is groups of fields and only the page cares about that: what is
    required, what will be sent and what clashes are all questions about fields.
    So the shape is unwrapped here, once, rather than at each of the four places
    that ask. */
export const fieldsOf = (step) => (NEW_EMP_STEPS[step]?.[2] || []).flatMap((g) => g[1]);

/** Every field the wizard knows how to store, flattened out of the step table.

    Built from the table rather than listed again, so a field added to a step
    reaches the payload without a second edit — the drift a second list
    guarantees. Rows with no fieldname are the ones this site has nowhere to
    put; see NEW_EMP_NOFIELD. Rows stored on another document are left out
    too; see NEW_EMP_ELSEWHERE. */
export const NEW_EMP_FIELDS = NEW_EMP_STEPS
	.flatMap((_, i) => fieldsOf(i))
	.filter((r) => r[0] && !NEW_EMP_ELSEWHERE[r[0]])
	.map((r) => r[0]);

/** What is typed, as ERPNext wants it: trimmed, and blanks left out entirely.

    Left out rather than sent empty, because an empty string is a value on a
    Link field and ERPNext validates it as one — `department: ""` is a request
    to link to a Department named "", which fails, where sending nothing at all
    simply leaves the field unset.

    Not sent at all: `employee_name`. hrms builds it from the three name fields
    on validate, and a value sent here would be overwritten on the way in. A
    field that looks set and is not is worse than one that is plainly derived. */
/** Who Reporting Manager offers: the active people of `pool` ticked as a
    Manager, and nobody else (18 November 2026 — the earlier fallback to
    everybody, for a company with nobody tagged, put the whole shop floor in
    the list). `tagged` is false when that leaves nobody, so the form can say
    why the list is empty rather than look broken. Pure. */
export function managerChoices(pool) {
	const active = (pool || []).filter((e) => e.status === "Active");
	const tagged = active.filter((e) => Number(e.custom_is_manager) === 1);
	return { list: tagged, tagged: tagged.length > 0 };
}

/** Who Approving Manager offers: the same people as Reporting Manager, but
    only those with a login, as `[user_id, label]`. `leave_approver` is a Link
    to User, so a manager with no login is not a value the site would take
    (asked for 18 November 2026). Pure. */
export function approverChoices(pool) {
	return managerChoices(pool).list
		.filter((e) => e.user_id)
		.map((e) => [e.user_id, e.employee_name + (e.designation ? ` · ${e.designation}` : "")]);
}

export function employeeDoc(f) {
	const doc = {};
	for (const k of NEW_EMP_FIELDS) {
		const v = typeof f[k] === "string" ? f[k].trim() : f[k];
		if (v !== "" && v != null) doc[k] = v;
	}
	/* Casual Leave a month typed on the wizard is HR saying this person gets
	   it, so the record is ticked for it as it is made — the site refuses the
	   leave to anybody not ticked (manna_hr/casualleave.py). The box on the
	   form is ticked by default; a form without it (older drafts) still ticks. */
	if (f[CASUAL_LEAVE_FIELD] === undefined
		&& (f.leave_type || LEAVE_TYPE_NAME) === LEAVE_TYPE_NAME && Number(f.leaves_a_month) > 0) {
		doc[CASUAL_LEAVE_FIELD] = 1;
	}
	return doc;
}

/** The required fields of one step that are still empty, by their label.

    By label rather than by fieldname because the only thing this answer is used
    for is telling somebody what to go and fill in, and `final_confirmation_date`
    is not what the box over it says. */
export function missing(step, f) {
	const rows = fieldsOf(step);
	const out = rows
		.filter((r) => r[3] && r[0] && !String(f[r[0]] ?? "").trim())
		.map((r) => r[1]);
	return out.concat([...punchGaps(f), ...managerGap(f)].filter((g) => rows.some((r) => r[0] === g.on)).map((g) => g.label));
}

/** Reporting Manager is required (26 November 2026, asked for by HR: "manager
    tag and reporting manager are a must"), except for somebody ticked as a
    Manager themselves — the MD and the top of each company report to nobody
    here. Only on this form: the bridge's people from a punch and the imports
    have no manager to give, and the site does not refuse them. */
export function managerGap(f) {
	if (typed(f.reports_to) || Number(f.custom_is_manager) === 1) return [];
	return [{ on: "reports_to", label: "Reporting Manager (or tick Manager for somebody who reports to nobody)" }];
}

const typed = (v) => String(v ?? "").trim() !== "";

/** What the chosen Punch Method needs that is not filled in yet, with the field
    each gap belongs on so `missing` can report it on the step that holds it.

    A machine punch with no Machine Code is dropped by the bridge without a
    word (docs/NEW_EMPLOYEE.md). An app punch needs a login, and the login is
    matched to the Employee on its email (tools/setup_phone_punch.py) — so a
    phone user with no email is a phone user who can never sign in. */
export function punchGaps(f) {
	const m = f.custom_punch_method;
	const out = [];
	if (punchesOnMachine(m) && !typed(f.attendance_device_id)) {
		out.push({ on: "attendance_device_id", label: "Machine Code (needed for Fingerprint Machine)" });
	}
	/* No email needed for the phone (HR, 27 November 2026): the login is made
	   by the site with the Emp Code as its user name and, with no email, a
	   stand-in address that never receives mail (manna_hr/appaccess.py). */
	return out;
}

/* ---------------------------------------------------------------------------
   The app login, made with the Employee (22 October 2026, asked for by HR):
   when somebody punches on the phone, Create Employee takes a login and a
   password there and then, rather than leaving a login to be made on the desk
   and joined up by tools/setup_phone_punch.py afterwards.

   **The password is never part of the form `f`.** That object is the Employee
   draft and the import sheet's columns; the login and password are the page's
   own and go to the site's User, nowhere else. An empty password is an
   answer: no login now, the old way.
   --------------------------------------------------------------------------- */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The first password, when HR types none: the date of birth as DDMMYYYY
    (asked for by HR, 10 November 2026) — 24-03-2005 is "24032005". "" when
    there is no birth date to make one from.

    **It is a first password only.** A birthday is a thing colleagues know, and
    the app records the punches pay is made from, so the phone app makes the
    person choose their own the first time they sign in with it
    (app/lib/core/first_password.dart). The same DDMMYYYY rule is there; the
    two are pinned together by tests/applogin.test.jsx. */
export function dobPassword(iso) {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
	return m ? m[3] + m[2] + m[1] : "";
}

/** The login to offer: the email the matching tool would have joined on. */
export const appLoginDefault = (f) => String(f.company_email || f.personal_email || "").trim();

/** The email the site names a new phone login by when App email is left empty:
    manna_hr/appaccess.py `email_of`, same fields, same order. */
export const recordEmail = (f) =>
	["company_email", "personal_email", "prefered_email"]
		.map((k) => String(f[k] || "").trim().toLowerCase())
		.find((v) => v.includes("@")) || "";

/** Why the phone login would have no email the app can sign in with, or "".

    The phone app from 2.1.5 signs in with an email and password and nothing
    else, and refuses any `.invalid` address — which is what the site would
    otherwise name a login by for somebody with no email. The site refuses
    the same (appaccess.NO_APP_EMAIL); this is the early, kind copy. */
export function appEmailProblem(f) {
	const email = String(f.app_email || "").trim().toLowerCase() || recordEmail(f);
	if (!email) return "Type an App email: the Manna HR app signs in with an email and password.";
	if (!EMAIL.test(email)) return `${email} is not an email address.`;
	if (/\.invalid$/.test(email)) return `${email} never receives mail, and the Manna HR app does not sign in with it.`;
	return "";
}

/** Whether this form makes a login: the phone is how they punch, and a
    password was typed. */
export const makesAppLogin = (f, login) => punchesOnApp(f.custom_punch_method) && typed(login?.password);

/** What is wrong with the login and password, or "". Only once a password is
    typed — before that there is nothing to check. The site has the last word
    on how strong a password must be. */
export function appLoginProblem(f, login) {
	if (!makesAppLogin(f, login)) return "";
	if (!EMAIL.test(String(login.email || "").trim())) return "Login email has to be an email address.";
	if (String(login.password).length < 8) return "The app password needs at least 8 characters.";
	return "";
}

/** The User a phone login is. The Employee role is all the app needs; the
    site's own `create_user_permission` on the Employee then keeps the login to
    that one record. No welcome email: the password was just given to them.

    **`username` is the Emp Code** (10 November 2026), so the phone app signs in
    with it instead of an email — which works once the site's System Settings
    allow login by user name (tools/setup_phone_punch.py reports whether they
    do). The email stays: a Frappe User is named by it. */
export function appUserDoc(emp, login) {
	const [first, ...rest] = String(emp.employee_name || emp.first_name || login.email).trim().split(/\s+/);
	const code = String(emp.employee_number || "").trim();
	return {
		email: String(login.email).trim().toLowerCase(),
		...(code ? { username: code } : {}),
		first_name: first,
		last_name: rest.join(" ") || undefined,
		enabled: 1,
		user_type: "System User",
		send_welcome_email: 0,
		new_password: login.password,
		roles: [{ role: "Employee" }],
	};
}

/** The dates that cannot all be true at once.

    Only impossibilities are listed, never anything merely unusual. A joining
    date in the future is a normal thing to type — people are hired before they
    start — and a form that argues with that is a form people learn to click
    past, which is how the real refusals stop being read. */
export function dateProblems(f) {
	const out = [];
	const dob = f.date_of_birth;
	const doj = f.date_of_joining;
	const conf = f.final_confirmation_date;

	if (dob && dob > todayIso()) out.push("Date Of Birth is in the future.");
	if (dob && doj && dob >= doj) out.push("Date Of Birth is on or after Date Of Joining.");
	/* Fourteen rather than eighteen. The floor is here to catch a mistyped year
	   — 2005 for 1905 — not to enforce employment law, which is the site's job
	   and HR's. A number set at the legal age would refuse apprentices, and
	   refusing somebody who is really there is the expensive mistake.

	   `ageOn` answers null for a pair it cannot read, and null is not a young
	   employee. Tested explicitly, because `null < 14` is true and that is the
	   shape this check would otherwise have. */
	const age = ageOn(dob, doj);
	if (age != null && age < 14) {
		out.push(`That is ${age} years old on the joining date — check the year.`);
	}
	if (conf && doj && conf < doj) out.push("Confirmation Date is before Date Of Joining.");
	return out;
}

/** Whom this record would collide with, on the two fields where a collision is
    silent. One sentence per clash, or an empty array.

    Both are checked against the employees the page already holds rather than
    against the site, which is a real limit and worth knowing: a record created
    in another tab since this page loaded will not be seen here.

    That limit is acceptable for Emp Code, where the site has its own unique
    constraint and would refuse the duplicate anyway. It is the whole point for
    **Machine Code**: `attendance_device_id` has no unique index on it, so the
    site accepts a duplicate without a word, and what happens next is that every
    punch on that finger lands on whichever of the two people the join finds
    first. Nothing downstream reports it as an error — it reports it as one
    person present and another absent. CLAUDE.md §5. */
export function clashes(f, employees) {
	const out = [];
	const rows = employees || [];
	const code = String(f.employee_number || "").trim();
	const dev = String(f.attendance_device_id || "").trim();

	if (code) {
		const twin = rows.find((e) => String(e.employee_number || "").trim() === code);
		if (twin) out.push(`Emp Code ${code} is already ${twin.employee_name} (${twin.name}).`);
	}
	if (dev) {
		/* Active only. A machine code freed by somebody who has left is a code
		   that can be issued again — refusing it would leave the numbers on a
		   fingerprint machine permanently spent, and these machines have few. */
		const twin = rows.find(
			(e) => e.status === "Active" && String(e.attendance_device_id || "").trim() === dev,
		);
		if (twin) {
			out.push(
				`Machine Code ${dev} is already on ${twin.employee_name} (${twin.name}), who is Active. `
				+ "Two active people on one code means every punch on it lands on whichever of them is "
				+ "found first.",
			);
		}
	}
	return out;
}

/** What is wrong with the leave once something is typed in it. Empty is a
    gap, not a mistake — `missing` reports that one. A type that is not
    monthly matters only when some leave is asked for: 0 of it writes nothing.

    Casual Leave is not judged by designation any more (25 November 2026):
    typing some is HR ticking the person for it — see `employeeDoc`. */
export function leaveProblems(f, leaveTypes) {
	if (!typed(f.leaves_a_month)) return [];
	const p = perMonthProblem(f.leaves_a_month);
	if (p) return [p];
	if (!(Number(f.leaves_a_month) > 0)) return [];
	if ((f.leave_type || LEAVE_TYPE_NAME) === LEAVE_TYPE_NAME && f[CASUAL_LEAVE_FIELD] !== undefined && f[CASUAL_LEAVE_FIELD] !== 1) {
		return ["Casual Leave is not ticked — tick it, or make Leaves A Month 0."];
	}
	const t = notMonthly(f.leave_type, leaveTypes);
	return t ? [t] : [];
}

/** Everything wrong with the form as it stands, whatever step it is on.

    One function across all three steps, so the last one cannot show a live
    Create button over a required field left empty on the first.

    `gaps` is what is merely unfinished and `bad` is what is wrong, kept apart
    because they are answered differently: an empty field is filled in, and a
    duplicate machine code means somebody has to go and find out which of two
    people owns it. */
export function problemsOf(f, employees, leaveTypes) {
	return {
		gaps: NEW_EMP_STEPS.flatMap((_, i) => missing(i, f)),
		bad: dateProblems(f).concat(clashes(f, employees), leaveProblems(f, leaveTypes)),
	};
}
