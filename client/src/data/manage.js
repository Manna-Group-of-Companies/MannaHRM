/* ---------------------------------------------------------------------------
   **Where each of this app's fifteen record doctypes is managed.**

   Every one now has a page with Factor HR's own control set on it — Add New,
   Search, Generate Report, and a per-row edit and delete — drawn by
   `features/records/RecordList.jsx` from `data/schema.js`, which is generated
   from the doctype JSON the server installs.

   They sit in the module that owns them rather than in a settings screen of
   their own. A person adding a letter type is doing letter work, and a screen
   called "Doctypes" is a developer's model of the system rather than an HR
   one — Factor HR puts each of these on the menu it belongs to, and so does
   this.

   `note` is what the page says under the table: what the records are for and
   what nothing here can do about them. Several are the difference between a
   master somebody may edit freely and one that decides money.
   --------------------------------------------------------------------------- */

export const MANAGED = [
	/* ---- On Board ---- */
	["onboard", "lettertypes", "Letter Types", "Letter Type",
		"Factor HR's own first On Board menu item. Seventeen formats are loaded; the merge that "
		+ "renders one against a person's record is lib/letter.js. A type is named by its own title, "
		+ "so renaming one renames every letter that points at it."],
	["onboard", "doctypes", "Document Type", "Employee Document Type",
		"The list of documents this company keeps track of — passport, licence, contract. Document "
		+ "Entry files a scan against one of these, so a type deleted here is a filing cabinet with "
		+ "papers still in it; the site refuses while any exist."],
	["onboard", "docs", "Employee Documents", "Employee Document",
		"One filed document per row, with its issue and expiry dates. The scan itself is a private "
		+ "File on the site — never public, because a document scan is somebody's passport and a "
		+ "public file on the site is served to anyone who guesses the URL."],
	["onboard", "assetassign", "Asset Assignment", "Asset Assignment",
		"Who is holding which asset. Ours rather than stock, because the site's Asset Movement has "
		+ "nowhere to keep the condition and the acknowledgement Factor HR's form carries."],

	/* ---- Attendance ---- */
	["attendance", "overtime", "Overtime Entries", "Employee Overtime",
		"Every day of overtime HR has granted, one row per person per day. This is the only OT the "
		+ "attendance reports show — a late punch-out is hours worked until a row here says otherwise. "
		+ "Usually entered by clicking a day on Attendance Regularization."],

	/* ---- Payroll ---- */
	["payroll", "actualsalary", "Actual Salary", "Employee Actual Salary",
		"Each person's actual salary from a date. Kept apart from payroll: the salary slip, PF and "
		+ "ESI come from the salary structure assignment, never from here."],

	/* ---- Employees ---- */
	["employees", "cattypes", "Category Types", "Employee Category Type",
		"Factor HR's Categories: the master lists an employee record is filed against. Adding a "
		+ "type here adds a column somebody can group and filter by everywhere else."],
	["employees", "changes", "Profile Change Requests", "Employee Profile Change Request",
		"What an employee has asked to have changed on their own record, and what an approver did "
		+ "about it. The row-level permission on this doctype is the reason manna_hr/permissions.py "
		+ "exists — a request is visible to the person who made it and to HR, and to nobody else."],
	["employees", "letters", "Employee Letters", "Employee Letter",
		"Every letter issued, as its text was stored. A letter that was issued exists whether or not "
		+ "this row does, which is why it is not deleted from here — if one was issued in error, the "
		+ "answer is a second letter."],

	/* ---- Attendance ---- */
	["attendance", "locations", "Work Locations", "Work Location",
		"The geofence: a coordinate and a radius per site. This is what a mobile punch is measured "
		+ "against, so a radius typed too wide is a punch accepted from the next town — and one "
		+ "typed too narrow refuses somebody standing at the gate, which CLAUDE.md §4 calls the "
		+ "expensive mistake."],
	["attendance", "corrections", "Attendance Regularization", "Employee Attendance Regularization",
		"The correction queue as records rather than as a queue. **Ours is the long name**: "
		+ "`Attendance Regularization` on this site belongs to the sales system next door, keyed to "
		+ "Sales Person, and writing to the short name puts an HR correction into a sales queue "
		+ "nobody reads."],

	/* ---- Loans ---- */
	["loans", "types", "Loan Types", "Employee Loan Type",
		"Salary advance, education loan, and what each may be lent against. The interest and the "
		+ "instalment rules live on the application, not here — see docs/DOCTYPES.md."],
	["loans", "apps", "Loan Applications", "Employee Loan Application",
		"On this site's design **the application is the loan**. Deleting one erases what has already "
		+ "been recovered from somebody's salary, so it is not deleted from here."],
	["loans", "repayments", "Loan Repayments", "Employee Loan Repayment",
		"A recovery that has happened. Deleting one makes the balance owed go up, silently, for a "
		+ "payment somebody actually made."],

	/* ---- Dashboard ---- */
	["dashboard", "notices", "Announcements & CEO Speak", "Manna Announcement",
		"The two panels on Factor HR's Welcome page, and **the only thing in this app read by people "
		+ "who did not go looking for it** — a published notice is in front of every employee who "
		+ "signs in and cannot be taken back from the ones who have read it. So Published is off "
		+ "until somebody means it, and the server refuses a notice with no body or a window that "
		+ "ends before it begins."],

	/* ---- Survey ---- */
	["survey", "surveys", "Surveys", "Employee Survey",
		"The questions, and whether answering is anonymous. **An anonymous survey is only anonymous "
		+ "if the server strips the name**, and on this site the controllers do not run — see "
		+ "CLAUDE.md §7. Do not promise anonymity from this screen until they do."],
	["survey", "responses", "Survey Responses", "Employee Survey Response",
		"What people answered. Read this beside the note on Surveys: the stripping that makes an "
		+ "anonymous response anonymous is a controller, and controllers are inert on a custom "
		+ "doctype."],
];

/* ---------------------------------------------------------------------------
   **Record doctypes with a page of their own instead of a generic list.**

   Same shape as MANAGED. A doctype goes here when the generic form cannot do
   the one thing the record is for — `features/records/` creates, edits and
   deletes, and never submits or cancels, because on every other doctype of
   ours that is the approver's step on the desk.

   `Attendance Submission` is nothing *but* submit and cancel: submitting is
   the month freeze, cancelling reopens it. A generic list beside Submit
   Attendance would offer New and Edit on a record whose whole meaning is its
   docstatus, and would be a second place to close a month that says nothing
   about what closing it does.
   --------------------------------------------------------------------------- */

export const OWN_PAGES = [
	["attendance", "policy", "Attendance Policy", "Manna Attendance Policy",
		"What a day's punches mean for that day's pay. Its page edits the two tables a policy is mostly "
		+ "made of — who it applies to and the shifts it sets — which the generic form does not draw. "
		+ "The rules are manna_hr/attpolicy.py, on the server."],
	["attendance", "submit", "Submit Attendance", "Attendance Submission",
		"One company's month, closed. Submitting it is the freeze — from then on the site refuses any "
		+ "attendance, approved leave or approved correction that would change a day in it — and "
		+ "reopening it is refused once salary has been processed from the month. manna_hr/freeze.py."],
];

/* Installed, and deliberately given no page of its own. Each says why, because
   the test that every doctype is managed somewhere reads this as the one
   allowed exception.

   `Machine Command` had a list at Attendance → Machine Commands until 24
   September 2026, removed on request: the commands are left by the "on
   machine" buttons (components/OnMachine.jsx) and answered by the bridge, so a
   page of them was a log nobody needed to edit. The doctype stays — the bridge
   reads it.

   `Attendance Device` and `Attendance Device User` lost Attendance → Attendance
   Devices and Machine Users the same day, also on request. Both doctypes stay:
   the bridge writes the roster and the punch validation reads the devices'
   trusted prefix. RELATED below still describes a device's form, so putting
   the page back is its MANAGED row and nothing else. */
export const NO_PAGE = [
	["Machine Command", "Written by OnMachine.jsx and answered by the bridge; not edited by hand."],
	["Attendance Device", "Hidden on request, 24 Sep 2026. Registered on the site; a renamed device "
		+ "id turns its punches into mobile ones (CLAUDE.md §5), so it is not a page to edit casually."],
	["Attendance Device User", "Hidden on request, 24 Sep 2026. Written by the bridge from each "
		+ "machine's own user list; read on the site."],
	["Attendance Device Punch", "Written by ADMS (manna_hr/adms_site.py) as each machine pushes; "
		+ "a waiting punch delivers by itself once its reason is fixed, so there is nothing to edit."],
	["Employee Festival Bonus", "Its page was folded into Payroll → Increments on request, 29 Oct 2026: "
		+ "the upload, the bank sheet and the list are drawn there."],
];

/* ---------------------------------------------------------------------------
   Records drawn on another record's form, beneath its own fields.

   `match` is `[field on the open record, field on the related one]`. The
   people on a machine are matched by `device_id` and not by the Link to
   `Attendance Device`: the bridge reads a machine's users whether or not
   anybody has registered it, and a register filled in later would otherwise
   show a machine with nobody on it until the next write.
   --------------------------------------------------------------------------- */
export const RELATED = {
	"Attendance Device": {
		doctype: "Attendance Device User",
		title: "Enrolled on this machine",
		match: ["device_id", "device_id"],
		empty: "Nobody has been read off this machine yet. The bridge lists a machine's users on "
			+ "every pass once the Attendance Device User doctype is on the site.",
		/* Newest enrolment first, because the question somebody opens this with
		   is "did the person enrolled this morning come through". */
		sort: (a, b) => String(b.enrolled_at || "").localeCompare(String(a.enrolled_at || ""))
			|| Number(b.on_device) - Number(a.on_device)
			|| Number(a.device_user_id) - Number(b.device_user_id),
		summary: (rows) => {
			const on = rows.filter((r) => Number(r.on_device));
			const unlinked = on.filter((r) => !r.employee).length;
			return `${on.length} enrolled`
				+ (unlinked ? ` · ${unlinked} not linked to an employee` : "")
				+ (rows.length > on.length ? ` · ${rows.length - on.length} removed` : "");
		},
	},
};

/** The doctype managed at one address, or "". */
export const managedAt = (section, subtab) =>
	(MANAGED.find((m) => m[0] === section && m[1] === subtab) || [])[3] || "";
