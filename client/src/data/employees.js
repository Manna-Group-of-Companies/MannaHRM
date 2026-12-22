/** The four line icons on an employee card, as path data. */
export const EICON = {
  code:  "M3 5h18v14H3zM7 9.5h3.5v3.5H7zM14 10h4M14 14h4",
  role:  "M12 3a3.6 3.6 0 1 0 0 7.2A3.6 3.6 0 0 0 12 3M5 21v-1.2A5.4 5.4 0 0 1 10.4 14h3.2A5.4 5.4 0 0 1 19 19.8V21",
  dept:  "M3 21h18M5 21V4h9v17M14 10h5v11M8 8h3M8 12h3M8 16h3",
  where: "M12 21s6.5-5.7 6.5-10.5a6.5 6.5 0 1 0-13 0C5.5 15.3 12 21 12 21M12 12.5a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4",
  mgr:   "M15 19v-1.2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V19M9 11.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4M17 8l1.7 1.7L22 6.4",
  dev:   "M8 11a4 4 0 0 1 8 0v1.5M12 11v3.5M8.5 15.5c.6-1 .9-2 .9-3.2M15.5 15.2c-.4 1.4-1 2.6-1.8 3.6M5.6 8.2a7.5 7.5 0 0 1 12.8 0M6.4 14.5c.4-.9.6-1.9.6-2.9",
};

/* Factor HR's status filter, dot for dot: green Active, red InActive, blue All.
   A native <select> cannot colour an option, and on this control the colour is
   what gets read — so it is a button and a listbox rather than a dropdown with
   the words alone. The statuses come off the records, so a site that grows a
   fourth one grows a fourth row here without anybody editing this. */
/* Factor HR draws Active and InActive whether or not anybody is in them, and
   so does this: a filter that appears only once somebody has that status is a
   filter nobody knows exists, and *nobody is Inactive* is worth being able to
   ask for and see. Anything else the site holds — Left, Suspended — is appended
   after them, so the control still follows the data rather than a fixed list. */
export const STATUS_ROWS = [["Active","on"],["Inactive","off"]];

/* How many people Employee Master draws before it stops and says so.

   It used to draw 400 in the list and 300 in the cards and say nothing about
   either, which on a group this size is the worst thing a headcount screen can
   do: the heading counted every person loaded and the grid below it drew fewer,
   so the page disagreed with itself and nothing on it admitted the cut. A cap
   is still wanted — every card is a handful of DOM nodes and the first paint is
   what somebody waits for — so it is one number for both views now, disclosed
   in the footer, with the rest one click away. Same bargain the Calendar makes
   with CAL_SHOWN. */
export const EMP_SHOWN = 300;

/* One person's record, grouped the way Factor HR groups its Employee Detail.
   The directory's list call asks for sixteen fields; this page fetches the
   whole document, so a blank here is blank on the site rather than merely
   unfetched — which is the only thing that makes the page worth having. */
export const DETAIL_GROUPS = [
  ["Identity", "🧍", [["employee_number","Employee code"],["employee_name","Name"],
    ["gender","Gender"],["date_of_birth","Date of birth"],["blood_group","Blood group"],
    ["marital_status","Marital status"]]],
  ["Employment", "🏭", [["company","Company"],["department","Department"],
    ["designation","Designation"],["grade","Grade"],["branch","Branch"],
    ["employment_type","Employment type"],["date_of_joining","Joined"],
    ["status","Status"],["relieving_date","Relieved"]]],
  ["Attendance", "🔑", [["attendance_device_id","Device id"],["default_shift","Default shift"],
    ["holiday_list","Holiday list"],["reports_to","Reports to"]]],
  ["Contact", "☎", [["cell_number","Mobile"],["personal_email","Personal email"],
    ["company_email","Work email"],["current_address","Address"],
    ["person_to_be_contacted","Emergency contact"],["emergency_phone_number","Emergency phone"]]],
  ["Statutory and pay", "🏦", [["pan_number","PAN"],["provident_fund_account","PF account"],
    ["salary_mode","Salary mode"],["bank_name","Bank"],["bank_ac_no","Account"],
    ["ctc","CTC"],["salary_currency","Currency"]]],
];

export const DATEISH = /(date|birth)/;

export const ED_SECTIONS = [
	["category",  "Category Detail",       ["department","designation","grade","branch","employment_type"], ""],
	["pf",        "PF / ESIC Detail",      ["provident_fund_account"], ""],
	["salary",    "Salary Master Detail",  ["ctc","salary_currency","salary_mode"], ""],
	["personal",  "Personal Detail",       ["gender","date_of_birth","blood_group","marital_status","cell_number","personal_email"], ""],
	["skills",    "Skill Set Details",     [], "nochild"],
	["identity",  "Identity Detail",       ["pan_number","passport_number","valid_upto"], ""],
	["bank",      "Bank Detail",           ["salary_mode","bank_name","bank_ac_no","iban"], ""],
	["family",    "Family Detail",         ["person_to_be_contacted","relation","emergency_phone_number"], ""],
	["past",      "Past History",          [], "child"],
	["asjoin",    "Show Categories As Per Joining Date", [], "modifier"],
	["qual",      "Qualification Detail",  [], "child"],
	["nominee",   "Nominee Detail",        [], "nochild"],
	["transfer",  "Transfer / Promotion History", [], "child"],
	["separation","Separation",            ["relieving_date","reason_for_leaving","held_on"], ""],
];

/* The three sections that live in a child table *and* have somewhere to live on
   ERPNext's Employee. A list call cannot reach a child table, which is why they
   are out of reach for a report over everybody — but a report of one person is
   a record, the record has already been read whole, and the rows are sitting in
   it. So these three work the moment Particular Employee is set.

   `skills` and `nominee` are not here on purpose: ERPNext's Employee carries no
   child table for either, so no number of reads would find them. That is a gap
   in the model rather than in the request, and the two are told apart on the
   form. */
export const ED_CHILD = {
	past: ["employee_external_work_history", "Past History", [
		["company_name", "Company"], ["designation", "Designation"], ["salary", "Salary"],
		["total_experience", "Experience"],
	]],
	qual: ["employee_education", "Qualification Detail", [
		["school_univ", "Institute"], ["qualification", "Qualification"], ["level", "Level"],
		["year_of_passing", "Year"], ["class_per", "Score"],
	]],
	transfer: ["employee_internal_work_history", "Transfer / Promotion History", [
		["branch", "Branch"], ["department", "Department"], ["designation", "Designation"],
		["from_date", "From"], ["to_date", "To"],
	]],
};

export const ED_WHY = {
	child: "Lives in a child table on the record, so it cannot come from a list call — one document read per person, 161 requests for one report. It worked while this page drew the whole record underneath the form; that view was removed on 31 August 2026 to leave the criteria screen alone, so there is nowhere for these rows to land until Generate Report can carry them.",
	nochild: "Factor HR carries this section; ERPNext's Employee has no child table for it at all, so no number of reads would find it. A gap in the model rather than in the request — it has to be built before it can be reported.",
	modifier: "A modifier on Category Detail rather than a section of its own, and it only means anything once categories are dated.",
};
// Always in the export, ticked or not: a row nobody can identify is not a row.

export const ED_BASE = ["name","employee_number","employee_name","company","status","date_of_joining"];

export const ED_STATUSES = ["Active","Inactive","Suspended","Left"];

/* Prettifying the fieldname is right for most of them and wrong for the few
   that are an acronym, or that would read as something else — `name` holds
   the record id, and a column headed Name beside Employee Name is a column
   nobody can read. */
export const FIELD_LABEL = {name:"Record ID", employee_number:"Employee Code", ctc:"CTC",
	pan_number:"PAN", iban:"IBAN", bank_ac_no:"Bank Account",
	provident_fund_account:"PF Account", valid_upto:"Passport Valid Upto"};

export const DATE_FIELD = /(date|dob|valid_upto|held_on)/;

/* ---------------------------------------------------------------------------
   Create Employee — Factor HR's three-step wizard, plus a fourth step this
   side added on 19 September 2026, drawn in features/employees/CreateEmployee.jsx.

   **The fourth step, Personal, Statutory & Insurance, is not theirs.** Nothing
   about it has been screenshotted; it exists because Aadhaar, UAN, ESIC Number
   and Insurance stopped being fields nothing here could store (see
   CUSTOM_FIELDS in manna_hr/install.py) and asking for them once, on day one,
   beats one Employee Profile pane at a time afterwards. Nothing on it is
   required — none of it is a document hrms refuses without, and a number
   typed from memory because the wizard insisted on it is the same mistake
   Machine Code already avoids.

   **Step 1 is a copy.** Basic Details was screenshotted on 2 September 2026 and
   is reproduced field for field and in its order, red stars included. Steps 2
   and 3 have only been seen as circles on their stepper — the pages behind them
   have not been opened — so what is under those two headings here is *this
   site's* answer to the heading rather than a copy of theirs. That is said on
   the page as well, because a guess presented as a comparison is the one thing
   this repo's screen copies are not allowed to be.

   Every row is a real field on the ERPNext `Employee` doctype, because this
   form's output is one — the exceptions carry an empty `name` and are listed in
   NEW_EMP_NOFIELD with the reason. A control that collects something nothing
   can store is worse than no control.

   A step is a list of **groups**, and a group is a heading and its rows. Step 1
   has one group with no heading, because their screenshot has none — the step
   title is the heading there. Steps 2 and 3 have four each, because twelve
   boxes in a column with nothing dividing them is a form people fill in wrongly
   and a page nobody can scan.

   Step shape:  [key, title, [ [heading, [row, …]], … ] ]
   Row shape:   [fieldname, label, type, required, options-key, span]

     fieldname  what it is called on Employee, or "" when there is no field
     type       text | date | number | select | email | tel | check
     required   1 when the wizard refuses to move on without it. Emp Code,
                First Name, Gender and Date Of Birth carry Factor HR's own red
                star; Date Of Joining, Company and Status carry ERPNext's —
                hrms refuses the document without them, and finding that out
                from a 417 at the end of a three-step form is a cruel way to
                learn it.
     options    which list fills a select. See optionsFor() in CreateEmployee.jsx —
                several are read off the employees already loaded rather than
                off a master, because nothing here loads the masters behind
                them and a list invented here would be a lie.
     span       how many of the grid's 24 columns the field takes.

   **The spans on step 1 are measured off the screenshot**, not chosen. Their
   first row is a wide Emp Code and Machine Code, a *narrow* Title, and a
   medium First Name — 358px, 358px, 110px, 230px across 1090px of form. Those
   are 8, 8, 3 and 5 twenty-fourths, which is why the grid has 24 columns rather
   than the 12 that would otherwise do: a Title box as wide as a name box is the
   single most obvious way a copy of this screen stops looking like it.

   Steps 2 and 3 are not measured off anything, so they are three to a row —
   eight columns each — and a layout that looked more deliberate than that would
   be claiming a precision this does not have.

   **Every fieldname below was probed against the live site on 2 September 2026**
   by asking for it in a list read, the way api/load.js already does: a field the
   doctype does not have answers 417 rather than a blank column. That is how
   `custom_work_location` came off this list — it is read in data/profile.js and
   the site does not have it. A box wired to a field that is not there does not
   fail, it discards.
   --------------------------------------------------------------------------- */
export const NEW_EMP_STEPS = [
	["basic", "Basic Details", [
		/* Asked for on 16 September 2026: the company and how this person will
		   punch are the first two things chosen, because both decide what the
		   rest of the form needs — a machine punch needs a Machine Code, an app
		   punch needs an email to sign in with. Company moved here from Job
		   Organization rather than being asked twice. */
		["Company and punching", [
			["company",             "Company",      "select", 1, "company", 12],
			["custom_punch_method", "Punch Method", "select", 1, "punch",   12],
		]],
		["", [
			["employee_number",      "Emp Code",       "text",   1, "",           8],
			["attendance_device_id", "Machine Code",   "text",   0, "",           8],
			["salutation",           "Title",          "select", 0, "salutation", 3],
			["first_name",           "First Name",     "text",   1, "",           5],
			["middle_name",          "Middle Name",    "text",   0, "",           8],
			["last_name",            "Last Name",      "text",   0, "",           8],
			["gender",               "Gender",         "select", 1, "gender",     8],
			["date_of_birth",        "Date Of Birth",  "date",   1, "",           8],
			["",                     "Short Name",     "text",   0, "",           8],
		]],
	]],

	/* Job Details — the terms of the job, and nothing about where it sits in the
	   group, which is step 3. The split is worth keeping to: these are the fields
	   HR fills in off the appointment letter, and those are the ones filled in off
	   the org chart, and they are usually two different conversations. */
	["job", "Job Details", [
		["The appointment", [
			["date_of_joining", "Date Of Joining", "date",   1, "",                8],
			["employment_type", "Employment Type", "select", 0, "employment_type", 8],
			["grade",           "Grade",           "select", 0, "grade",           8],
		]],
		["Probation and confirmation", [
			["scheduled_confirmation_date", "Confirmation Due",  "date",   0, "",       8],
			["final_confirmation_date",     "Confirmation Date", "date",   0, "",       8],
			["status",                      "Status",            "select", 1, "status", 8],
		]],
		/* Asked for on 24 September 2026. Not a field on Employee — see
		   NEW_EMP_ELSEWHERE — but asked here because the day somebody is hired
		   is the day their leave starts, and a question left for later is a
		   joiner who finds out in their third month that they have none. */
		["Leave", [
			/* Both optional (HR, 2 November 2026). Leave Type left empty is Casual
			   Leave (LEAVE_TYPE_NAME); Leaves A Month left empty is 0, which gives
			   no leave — Give monthly leave on Apply Leave can do it later. */
			["leave_type",     "Leave Type",     "select", 0, "leavetype", 8],
			["leaves_a_month", "Leaves A Month", "number", 0, "",          8],
			/* Ticked on a new form (HR, 17 December 2026): the site refuses
			   Casual Leave to anybody not ticked, and the tick was missed. */
			["custom_casual_leave", "Casual Leave", "check", 0, "", 8],
		]],
		/* Filled in at the start for a fixed-term hire and empty for everybody
		   else. Here rather than on a later screen because a contract that ends is
		   a thing somebody has to know about on day one. */
		["How it ends", [
			["contract_end_date",     "Contract End Date",  "date",   0, "", 8],
			["notice_number_of_days", "Notice (Days)",      "number", 0, "", 8],
			["date_of_retirement",    "Date Of Retirement", "date",   0, "", 8],
		]],
		["Reach", [
			["cell_number",    "Mobile Number",  "tel",   0, "", 8],
			["company_email",  "Company Email",  "email", 0, "", 8],
			["personal_email", "Personal Email", "email", 0, "", 8],
		]],
	]],

	/* Job Organization — where this person sits, who answers for them, and how
	   their punches will be judged. The last two groups are what this whole repo
	   is about: a joiner created without a shift is a joiner nothing generates
	   attendance for, and that is not visible until payroll. */
	["org", "Job Organization", [
		["Where in the group", [
			["branch",     "Branch",     "select", 0, "branch",     12],
			["department", "Department", "select", 0, "department", 12],
		]],
		["Role and reporting", [
			["designation",    "Designation",       "select", 0, "designation", 8],
			["reports_to",     "Reporting Manager", "select", 0, "reports_to",  8],
			["leave_approver", "Approving Manager", "select", 0, "approver",    8],
			/* Asked for by HR, 9 November 2026: a manager is tagged when they
			   are created, and Reporting Manager above offers only the tagged
			   managers of the company being typed in, and nobody else (managerChoices in
			   lib/newemp.js). */
			["custom_is_manager", "Manager", "check", 0, "", 12],
			/* HR, 22 December 2026: everybody tagged is an office employee. */
			["custom_is_office", "Office", "check", 0, "", 12],
		]],
		/* Two to a row rather than three. There is no third field to put beside
		   them — Machine Code is on step 1, where their screenshot puts it — and a
		   two-thirds row with a hole in it reads worse than two wide boxes. */
		["How their attendance is judged", [
			["default_shift", "Default Shift", "select", 0, "shift",   12],
			["holiday_list",  "Holiday List",  "select", 0, "holiday", 12],
			["custom_work_location", "Work Location", "select", 0, "worklocation", 12],
		]],
		["Punching from a phone", [
			["custom_allow_remote_punch", "Punch From Anywhere", "check", 0, "", 24],
		]],
	]],

	/* Personal, Statutory & Insurance — added 19 September 2026, once Aadhaar,
	   UAN, ESIC Number and Insurance stopped being fields nothing here could
	   store (see CUSTOM_FIELDS in manna_hr/install.py). Nothing on this step is
	   required: none of it is a document hrms refuses without, and asking for a
	   PAN or an Aadhaar before somebody has physically produced the card is the
	   same mistake this repo already avoids on Machine Code — a number typed
	   from memory is a number typed wrong. What this step buys is that all of it
	   can be typed once, on day one, instead of one pane at a time on Employee
	   Profile afterwards.

	   No photograph and no document scan here, on purpose: both are file
	   attachments, and Frappe cannot attach a file to a record that does not
	   exist yet. The done screen below this wizard is where they go, the moment
	   after Create has given this person a name to attach one to. */
	["personal", "Personal, Statutory & Insurance", [
		["Identity documents", [
			["custom_pan_no",         "PAN Number",      "text", 0, "", 8],
			["custom_aadhaar_number", "Aadhaar Number",  "text", 0, "", 8],
		]],
		["PF & ESIC", [
			["provident_fund_account", "PF Account",  "text", 0, "", 8],
			["custom_uan",             "UAN",         "text", 0, "", 8],
			["custom_esic_number",     "ESIC Number", "text", 0, "", 8],
		]],
		["Insurance", [
			["custom_insurance_card_no",     "Insurance Card Number", "text", 0, "", 8],
			["custom_insurance_expiry_date", "Insurance Expiry Date", "date", 0, "", 8],
		]],
		["Family", [
			["custom_father_name", "Father's Name", "text", 0, "", 8],
			["custom_mother_name", "Mother's Name", "text", 0, "", 8],
			["custom_spouse_name", "Spouse's Name", "text", 0, "", 8],
		]],
		["Nationality and religion", [
			["custom_nationality", "Nationality", "text", 0, "", 12],
			["custom_religion",    "Religion",    "text", 0, "", 12],
		]],
		["Address", [
			["current_address",   "Current Address",   "text", 0, "", 12],
			["permanent_address", "Permanent Address", "text", 0, "", 12],
		]],
	]],
];

/* Asked on the wizard, stored somewhere other than Employee, and written there
   by CreateEmployee.jsx once the Employee exists — the other document names it,
   so it cannot come first. Kept out of the Employee payload by
   lib/newemp.js: sent to Employee, a field it does not have is silently
   dropped, which is a box that looks saved and is not.

   `leave_type` and `leaves_a_month` become a Leave Policy Assignment on the
   policy for that type and rate — manna_hr/leavepolicy.py, one policy per
   pair. */
export const NEW_EMP_ELSEWHERE = {
	leave_type: "Leave Policy Assignment",
	leaves_a_month: "Leave Policy Assignment",
};

/* A control on their form with nothing behind it here. Drawn anyway — the form
   is a comparison as well as a form, and a field quietly dropped is a field
   nobody ever argues about — but it is disabled and it says why, so nothing is
   typed into a box whose contents go nowhere. Keyed by label, because the
   fieldname is exactly what these do not have. */
export const NEW_EMP_NOFIELD = {
	"Short Name": "No field on ERPNext's Employee, standard or backfilled. `employee_name` is derived "
		+ "from the three name fields and is not a short name. Nothing here would store it, so nothing "
		+ "here collects it.",
};

/* What a field means, when it is not simply a box to fill in — a trap, or a
   consequence somebody should know about before leaving it empty. Keyed by
   label for the same reason NEW_EMP_NOFIELD is.

   **These are tooltips on the label, not text on the page.** They were printed
   under the box and it turned a form somebody fills in twice a month into a
   page of grey reading; the sentences that earn their place are the ones a
   person goes looking for, not the ones sitting there on every visit. Hovering
   the label gets them.

   Still deliberately not on every field. Each of these is either a field that
   decides something downstream, or a field that is not quite what its label
   says. */
/** How a person punches — the options of `Employee.custom_punch_method`, in the
 *  order manna_hr/install.py declares them. */
export const PUNCH_METHODS = ["Fingerprint Machine", "Mobile App", "Both"];

/** Whether a method includes the machine, or the phone. */
export const punchesOnMachine = (m) => m === "Fingerprint Machine" || m === "Both";
export const punchesOnApp = (m) => m === "Mobile App" || m === "Both";

export const NEW_EMP_HINT = {
	"Manager": "Tick for somebody others report to. They are then offered as Reporting Manager "
		+ "to new people in the same company.",
	"Punch Method": "Fingerprint Machine needs a Machine Code, or every punch is dropped. Mobile App "
		+ "needs a Company or Personal Email, which becomes the phone app's login.",
	"Machine Code": "The fingerprint machine's enrolment number, and the join between a punch and a "
		+ "person. Left empty, this person can only punch from a phone.",
	"Leave Type": "Which leave the monthly count below is of. Casual Leave is HR's rule. Any other type "
		+ "must already be earned monthly on the site — this form does not change a type everybody shares.",
	"Leaves A Month": "Leave earned each month, carried forward when not taken. HR's rule is 1; "
		+ "halves are allowed, and 0 gives none. Credited from the month they join, or this month if "
		+ "that is earlier.",
	"Status": "Active is what a new hire is. Anything else here is a record being back-filled.",
	"Confirmation Date": "ERPNext's own field, which this writes. The 25 August backfill put Factor "
		+ "HR's value in a second one, custom_confirmation_date, and that column is history — this "
		+ "form leaves it alone.",
	"Reporting Manager": "Approvals route on this. Left empty, this person's requests reach nobody.",
	"Approving Manager": "The managers of this company who have a login. ERPNext holds this as a "
		+ "User rather than an Employee, so a manager with no login cannot be chosen here.",
	"Default Shift": "What decides whether a punch is late, and which day a night shift belongs to. "
		+ "Left empty, nothing generates attendance for this person.",
	"Work Location": "The gate a phone punch is measured against. Left empty, a mobile punch is "
		+ "recorded but never checked against a distance — see custom_geofence_result on the punch.",
	"Punch From Anywhere": "Lets this person punch from a phone, geofenced. Off is the safe default: "
		+ "a device id that does not start with the trusted prefix is treated as a mobile punch.",
};

export const NEW_EMP_COPIED = new Set(["basic"]);

/* ---------------------------------------------------------------------------
   Employee Master's own tables.

   **Removed on 4 September 2026 and put back the same day.** The page was
   deleted on request and restored on the next one. The note stays rather than
   being tidied away, because it is the only record that this module spent a
   version with no front page — and because the two pages whose only door is
   the menu below, `/employees/new` and `/employees/import`, were nearly
   orphaned by it. If this ever goes again, those are what to check first.
   --------------------------------------------------------------------------- */

/* The caret on Add New Employee — Factor HR's own split button, screenshotted
   2 September 2026: File Import, Week-Off Import, Picture Import.

   Their three, in their order, and each answered honestly rather than copied
   and left inert. An import is a bulk write, and bulk writes on this dashboard
   happen on the site: `target` says which desk route the item opens, and an
   empty one is an item this site has nowhere to send — drawn disabled with
   `why` on it, because a menu entry that silently does nothing is worse than
   one that says what is missing.

   Row shape: [label, icon, target, why]
     target  "page:x"  a page of this module, /employees/x
             "import"  ERPNext's Data Import wizard
             "holiday" the Holiday List master
             ""        nothing here does this; the item is dead and says so

   File Import opened ERPNext's Data Import until 5 October 2026, when HR asked
   for it here: the import page takes the same columns as Create Employee and
   says what each row will do before anything is written. */
export const EMP_IMPORTS = [
	["File Import", "up", "page:upload",
		"New people, and corrections to people on file, from an Excel sheet with the same columns as "
		+ "Create Employee. Matched on Emp Code; nothing is written until you press Apply."],
	/* Their week-off is a column on a person. Here it is not — a week-off comes
	   off the Holiday List somebody is pointed at, so what there is to import is
	   lists, and the per-person half is one column on the File Import above. */
	["Week-Off Import", "up", "holiday",
		"A week-off is a Holiday List on this site rather than a column on a person, so this opens the "
		+ "lists. To set which list somebody follows, use File Import with a holiday_list column."],
	/* No bulk path, and no honest way to fake one. */
	["Picture Import", "pic", "",
		"No bulk path on this site. Employee.image is one attachment per record, so a control here "
		+ "that looked like it took a folder of photos would take none."],
];

/** The two line icons the import menu uses — an upload arrow and a picture. */
export const IMPORT_ICON = {
	up:  "M12 15V4M8 8l4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
	pic: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M9 10a1.3 1.3 0 1 0 0-2.6A1.3 1.3 0 0 0 9 10",
};

/** The ⋯ beside Add New Employee.

    Three items and three destinations, which is the whole of what this table
    encodes: a page here, a record on the site, and a file.

    `[label, icon, doctype, why, page]`. `page` is a subtab on this module and
    wins when it is there; a doctype with no page opens the ERPNext desk; and
    neither means the item does its work on this page.

    Import From Recruitment stays a desk link where Import From Onboarding does
    not, and the difference is not arbitrary. An applicant becomes an employee
    through the *offer* on their record — a form with terms on it that somebody
    signs off — and there is nothing here a list of applicants would let you do.
    Onboarding's hand-over is one act with one decision in it, which is what a
    button on a row can honestly be. */
export const EMP_MORE = [
	["Import From Onboarding", "flow", "Employee Onboarding",
		"Everybody hired and not yet on the payroll, as Factor HR lists them — with the employee code, "
		+ "the joining date and the contact details each candidate arrived with, and Pull Candidate on "
		+ "every row.", "import"],
	["Import From Recruitment", "user", "Job Applicant",
		"Recruitment's own record on this site. An applicant becomes an Employee through the offer "
		+ "on it, which is where this opens."],
	["Export Employees Data", "down", "",
		"The people this page is showing — every filter and the search included — as a CSV."],
];

/** The three line icons the ⋯ menu uses: a link, a person, a download arrow. */
export const MORE_ICON = {
	flow: "M10.5 13.5a4 4 0 0 0 5.7 0l2.3-2.3a4 4 0 0 0-5.7-5.7l-1.3 1.3"
		+ "M13.5 10.5a4 4 0 0 0-5.7 0l-2.3 2.3a4 4 0 0 0 5.7 5.7l1.3-1.3",
	user: "M12 12a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2M4.8 20a7.2 7.2 0 0 1 14.4 0",
	down: "M12 4v10.5M8 11l4 4 4-4M4 20h16",
};

/* ---------------------------------------------------------------------------
   Export Employees Data — the third item on that ⋯ menu, screenshotted
   4 September 2026 and drawn in features/employees/ExportEmployees.jsx.
   --------------------------------------------------------------------------- */

/** The categories behind **Filter By** and **Group By**.

    Their Filter By reads "Select Category" when closed, which is the one thing
    that makes the control knowable at all — the same dropdown on Employee
    Detail has never been screenshotted open and is drawn dead there for exactly
    that reason. A placeholder naming what goes in it is a specification.

    Whether a category can be offered is decided at draw time and not here:
    three of the five are only in the *long* employee read, so a site that
    refused it has no grade, branch or employment type on any row. */
export const EXPORT_CATS = [
	["department", "Department"],
	["designation", "Designation"],
	["grade", "Grade"],
	["branch", "Branch"],
	["employment_type", "Employment Type"],
];

/** The columns the file carries, as `[label, field]` — the eight the cards and
    the list already draw, which is what makes the file checkable against the
    screen it came from. A Group By on something not in this list adds it as the
    first column rather than grouping on a column nobody can see. */
export const EXPORT_COLS = [
	["Employee code", "employee_number"],
	["Name", "employee_name"],
	["Company", "company"],
	["Department", "department"],
	["Designation", "designation"],
	["Status", "status"],
	["Date of joining", "date_of_joining"],
	["Attendance device ID", "attendance_device_id"],
];

/** The two controls on their dialog this site cannot answer, and why. */
export const EXPORT_DEAD = {
	active: "ERPNext's Employee has no Active Date. Factor HR's own Employee Detail carries these two "
		+ "boxes as well and this dashboard draws them dead there too — what they date (reinstatement, "
		+ "confirmation, something else) has never been established, and a date filter guessing at it "
		+ "would quietly leave people out of the file.",
	dot: "Never screenshotted open, so what this selects is unknown. It sits in the same visual language "
		+ "as the status dot on the bar behind this dialog, which suggests it narrows what the box beside "
		+ "it searches — but Employee Status above already asks that, and a second filter invented here "
		+ "would be a guess wired to the file somebody sends out.",
};

/** What a category with nothing in it means. Two answers, and they are opposite
    — the field was never read, or nobody has one. */
export const EXPORT_CAT_WHY = {
	unread: "Not in the employee read that answered. Grade, Branch and Employment Type are only on the "
		+ "longer field list, and this site refused it — so nothing here knows what anybody's is. See "
		+ "EMP_FIELDS in api/load.js.",
	empty: "Read, and empty on everybody the filters have left. Nothing to pick, and grouping on it "
		+ "would put every row in one unnamed group.",
};

/** An untouched Export Employees Data dialog, and the only definition of one.

    `carried` names a filter the page had that this form has nowhere to put:
    their dialog has one Filter By, and Employee Master's bar can narrow by
    department *and* designation at once. Rather than drop the second silently,
    it is named on the dialog. */
export const EXP_BLANK = () => ({
	open: false, status: "", emp: "", empText: "",
	filterBy: "", filterVal: "", groupBy: "", carried: "", msg: "",
	/* Added 24 Sep 2026 with the whole-record file. `sections: null` is every
	   section — kept as null rather than the list, so this file need not import
	   the writer to know what "all" is. */
	company: "", format: "xlsx", sections: null, busy: "",
});

/* ---------------------------------------------------------------------------
   Download Document — the dialog behind Employee Detail's **Download Employee
   Picture / Documents**, screenshotted 4 September 2026 and drawn in
   features/employees/DownloadDocs.jsx.

   A line of instruction, six radio buttons, and two buttons: Generate and
   Generate In Background.
   --------------------------------------------------------------------------- */

/** Their six, in their order.

    `fields` is which `attached_to_field` values on `File` belong to the option;
    `all` takes everything filed against an Employee whatever the field. An
    option with neither is one this site has nothing to download for, and `why`
    is the reason — drawn where they draw it and disabled, the same bargain the
    dead controls on the criteria form above it make.

    **Three of the six are dead and none of the three is an oversight.** They
    are dead because ERPNext has nowhere to put the document, not because this
    dashboard has not got round to reading it — and each says which. A File row
    is filed against a *document* and a *field* (`attached_to_name`,
    `attached_to_field`), so a thing that is not a document on this site cannot
    have an attachment at all: a family member is free text on the Employee
    form, a qualification is a row inside a child table rather than a record of
    its own, and a bank account is four fields on the person. */
export const DL_KINDS = [
	{
		key: "image", label: "Employee Profile Picture", fields: ["image"],
		why: "ERPNext's `image` on Employee — an Attach Image, so the picture is a File and the field "
			+ "holds its URL. This is the one option here that is a picture rather than paperwork.",
	},
	{
		key: "identity", label: "Employee Identity Documents",
		fields: ["passport_number", "custom_pan_no"],
		why: "The scans filed against the two identity numbers this site can hold — passport and PAN. "
			+ "Factor HR's own register is entirely National Id, which this site has no field for under "
			+ "any name; see DOC_KINDS in data/onboard.js.",
	},
	{
		key: "family", label: "Employee Family Member Documents",
		why: "Nothing to attach to. ERPNext keeps next of kin as three free-text fields on the Employee "
			+ "— name, relation, phone — rather than as a record, and a File is filed against a document. "
			+ "A family member has to exist as one before their paperwork can hang off it.",
	},
	{
		key: "qualification", label: "Employee Qualification Documents",
		why: "A qualification here is a row in the `employee_education` child table, not a document of "
			+ "its own. `attached_to_name` names a record and there is no way to name a row inside one, "
			+ "so a certificate has nowhere to be filed even though the qualification itself is stored.",
	},
	{
		key: "all", label: "Employee Documents", all: true,
		why: "Everything filed against an Employee on this site, whatever field it hangs off — the "
			+ "pictures and the identity scans together, and anything an upload adds later.",
	},
	{
		key: "bank", label: "Employee Bank",
		why: "Bank name, account and IBAN are fields on the Employee and this dashboard already reports "
			+ "them. What their option downloads is presumably the cancelled cheque or passbook page "
			+ "behind them, and ERPNext's Employee has no attachment field for either.",
	},
];

/** How many files this page will ask a browser to save in one go.

    A browser saves several files from one gesture and then stops trusting the
    page: Chrome asks once and Firefox refuses past a handful. Twenty-five is
    under every one of those limits and over the size of any one person's
    paperwork, which are the two numbers that matter.

    Past it the dialog writes a manifest instead of firing three hundred saves
    and hoping — see DL_OVER. */
export const DL_CAP = 25;

export const DL_OVER = "More than a browser will save in one gesture. Their own dialog says to use "
	+ "Generate In Background for this, and that needs something running when nobody is watching — a "
	+ "scheduler, not a tab. So this writes the list instead: every file, who it belongs to and a direct "
	+ "link to it, which is the part a page can hand over honestly.";

/** Why Generate In Background is dead, in the same words the button of that
    name on the criteria form above already uses. One gap, one sentence. */
export const DL_BG_DEAD = "Scheduling needs something running when nobody is watching, and this page is a "
	+ "browser tab. The site's own Auto Email Report does it — Schedule Report on the form behind this "
	+ "dialog opens one.";
