import { thisMonth, todayIso } from "@/lib/format";
import { NEW_EMP_BLANK } from "@/lib/newemp";
import { ONB_BLANK } from "@/data/candidates";
import { SCHED_BLANK } from "@/data/schedule";
import { SREP_BLANK, SREP_LIST_BLANK } from "@/data/schedreport";
import { SHW_BLANK } from "@/data/shiftwizard";
import { CT_BLANK, CT_DLG_BLANK } from "@/data/categorytype";
import { EXP_BLANK } from "@/data/employees";
import { CAL_NEW_BLANK } from "@/data/masters";
import { storedRail } from "@/lib/rail";
import { storedLayout } from "@/lib/homelayout";
import { storedMode } from "@/lib/mode";

/* ---------------------------------------------------------------------------
   The shape of the store, and the only place it is written down.

   Split out of `store/index.js` on the Redux Toolkit migration so that the
   literal and the machinery around it are two files rather than one seven
   hundred line one. Nothing about the *shape* changed in that move: this is the
   same object, key for key and comment for comment, and every screen still
   reads it flat off `useApp()`.

   It is exported as a factory as well as a value because a slice needs one
   object and a test needs a fresh one — two callers sharing a mutable literal
   is how a test that ran second sees the first test's typing.
   --------------------------------------------------------------------------- */

/** One bucket per approval queue, all seven present from the start. A tab whose
    bucket is missing would render as an error rather than as an empty queue,
    and an empty queue is the honest answer for five of them. */
export const NO_APPROVALS = () => ({
	attendance: [], leave: [], profile: [], onboarding: [],
	transfer: [], letter: [], other: [],
	/* Not a queue: office staff's open leave, on a login that may only look at
	   it — see splitLeave in lib/correctionscope.js. */
	leaveView: [],
});

/* The whole of it, in one literal. Every key is listed here even when it starts
   empty: a screen reading a key this object has never mentioned is a typo that
   renders as "undefined" rather than as an error, and this is the only place
   that can be checked by reading. */
const initial = {
	/* ---- what the site answered ---- */
	employees: [],
	byName: {},
	checkins: [],
	companies: [],
	counts: {},
	approvals: NO_APPROVALS(),
	letterTypes: [],
	letters: [],
	/** Whether the letter read got all seven columns or only the four that have
	    always been on the doctype. False until a load says otherwise, so the
	    register never claims a column it has not read. See LETTER_FIELDS. */
	letterCols: false,
	holidayLists: [],
	holidays: {},
	/** Leave Type names, not only how many there are. Apply Leave fills its type
	    dropdown from this — a list built from a count would be invented. */
	leaveTypes: [],
	/** Shift Type names, for the same reason plus one: Manage Shift lists Factor
	    HR's shifts, and whether a row of theirs exists here yet is the difference
	    between a control that can open it and one that has nothing to open. */
	shiftTypes: [],
	/** Whether the site's Shift Type has our `custom_company` field — true,
	    false, or null until the load has asked. See api/shifttype.js. */
	shiftCo: null,
	/* The two masters behind Category Type. Only their counts were kept before,
	   which was enough for a tile and not enough for the screen behind View
	   Category — that one lists them by name. */
	departments: [],
	designations: [],
	/** The gates a punch is judged against — `manna_hr/geo.py`'s `Work Location`.
	    Employee Profile's Work Location box picks from this; Create Employee's
	    does too. Active only: a location switched off is a gate that closed,
	    and offering it here would let somebody be assigned to one the site's
	    own geofence check has already stopped honouring. */
	workLocations: [],
	/** The correction doctype that answered, or "" when none did — it decides
	    where a decision would later be written, and the desk links read it.
	    `Attendance Regularization` (no prefix) is the sales system's and is
	    never written to from here. See pendingRegularizations. */
	regDoctype: "Employee Attendance Regularization",
	/* The site's reason when the approval queue could not be read at all. */
	regQueueErr: "",
	/** Whose corrections this login decides, from the site — see
	    lib/correctionscope.js. `null` when the site has not said. */
	regScope: null,

	/* ---- connection ---- */
	conn: "connecting…",
	connState: "",
	/** Where the desk is — for the controls that open a form over there. This
	    origin in production, where the site serves this page; `VITE_DESK_URL` in
	    development. Empty when the install names no desk, and those controls
	    then say so rather than opening a tab that goes nowhere. */
	site: "",
	/** Who is signed in. `null` until the session has been asked, "" for
	    nobody (the sign-in screen), otherwise the ERPNext user id. */
	user: null,
	/** Whether `user` is an admin, as the site answered it — see `isAdmin` in
	    api/client.js and USER_ONLY in data/menus.js. `null` until it answers. */
	admin: null,
	/** The signed-in person as their User record names them — `{first_name,
	    full_name, user_image}` — for the account button. `null` until it
	    answers, and the button shows the login meanwhile (api/client.js whoIs). */
	me: null,
	/** Documents: the folder `/documents/folder` shows (a File name). */
	docFolder: "",
	/** News: the post `/news/item` and `/news/edit` show. */
	newsId: "",
	/** Payslips: what the find box starts with — the header's Payslip link
	    puts the signed-in person's own code here. Read once and cleared. */
	slipFind: "",
	/** The reference's toast at the foot of the screen (components/kit/overlay). */
	kitToast: null,
	/** The front page (features/dashboard/Home.jsx): which of the reference's two
	    layouts, remembered per browser (lib/homelayout.js); the figures only it
	    reads, per company (api/home.js); and attendance by month for its chart. */
	homeLayout: storedLayout(),
	home: null,
	homeAtt: null,
	/** Employee Attendance: whose days it shows. Team Attendance sets it. */
	attEmp: "",
	/** Every leave application this login may read, any status (api/leavelist.js). */
	lvAll: { state: "", rows: [] },
	/** Recruitment: every opening and applicant (api/jobs.js), and the job and applicant open. */
	rec: { state: "", jobs: [], apps: [], criteria: false, detail: false, err: "" },
	recJob: "",
	recApp: "",
	/** Checklist: the signed-in person's to-dos, onboarding and separations, and what is open. */
	todos: { state: "", rows: [] },
	boarding: { state: "", Onboarding: [], Offboarding: [] },
	chkTodo: "",
	chkList: null,
	chkTpl: null,
	/** Notifications: the site's Notification Log for this login. */
	notes: { state: "", rows: [] },
	/** A record a notification asked to open, `{doctype, name}`: the records
	    page for that doctype opens its form once its rows are read, then
	    clears this. */
	openRecord: null,
	/** Whether this login is shown Employee Profile → Apps & access: the
	    site's answer (manna_hr.appaccess_site.can_manage), null until asked. */
	accessAdmin: null,
	/** Settings → Security's rules as the site holds them — the same object
	    data/sections.js is obeying, here so a menu redraws when they change.
	    See api/pagerules.js. The state is "" before a sign-in, then "loading",
	    and "ok", "nofield" (the site has nowhere to keep them) or "unread". */
	pageRules: {},
	pageRulesState: "",
	/** Security's Employee fields: which fields a login may only read, or is
	    not shown, on Create Employee and Employee Profile — lib/fieldaccess.js.
	    Read with the page rules, and in the same states. */
	fieldAccess: {},
	fieldAccessState: "",

	/* ---- chrome ---- */
	section: "dashboard",
	subtab: "overview",
	company: "",
	q: "",

	/** How wide the rail is: "wide" or "slim". Seeded from the browser rather
	    than from a literal, so somebody who collapsed it last week opens on the
	    rail they left — see lib/rail.js, which owns the remembering. The shell,
	    the collapse control and the header's hamburger all read this one key,
	    which is why it is here and not a `useState` in the shell. */
	rail: storedRail(),
	/** Light, dark, or whatever the machine asks for. Three states rather than
	    two: `system` is a real answer and not the absence of one, and it keeps
	    following the machine — so somebody who has never touched the control
	    gets a light app at nine and a dark one at seven. See lib/mode.js. */
	mode: storedMode(),

	/** Whether the rail is open *over* the page, which is a different question
	    from how wide it is and only has an answer below 900px — see the tablet
	    block in styles/index.css.

	    Two keys rather than a third value on `rail`, because they are two
	    controls with two lifetimes: how wide the rail is, is a preference that
	    outlives the tab, and whether a drawer is open is a moment. Folding them
	    into one key is what made a tablet open on a menu over a grey screen —
	    the remembered "wide" was read at a width where wide means "covering the
	    page". */
	drawer: false,

	/** The two menus that hang off the header: the bell and the avatar. Booleans
	    beside every other menu flag in this store, and closed by the same
	    document handler in App.jsx — a menu that closes differently from the ten
	    others is a menu people leave open. */
	tbnotif: false,
	tbme: false,

	/** Go to a page — the Ctrl+K search, layout/GoTo.jsx. A moment, not a
	    preference, so it is never stored and always starts shut. */
	palette: false,

	/* Employee Detail reads one whole record at a time and keeps what it read:
	   the same person is re-rendered on every keystroke elsewhere, and
	   re-fetching them each time would be a request per keypress. */
	empDoc: {},
	empSel: "",
	/* The company whose flow chart Employees → Hierarchy Chart opened; "" is the head office. */
	hcCompany: "",
	/* Which of the profile's thirteen panes is open. Kept here rather than in
	   the page so that stepping between two people compares the same pane —
	   which is the whole reason somebody opens two records in a row. */
	proftab: "about",
	/** Which of the sidebar's caret groups are open. Empty is Factor HR's own
	    resting state — Personal Details is shut until somebody opens it. */
	profopen: [],
	/** Whether the profile is being edited. One flag for the whole record, not
	    one per pane: the thirteen panes are one document, and a draft that
	    emptied itself every time somebody looked at another pane would lose an
	    edit to a click that reads as navigation. */
	profedit: false,
	/** Fieldname → what was typed, for the fields that differ from the record.
	    A box typed back to what the site says drops out of here again, so the
	    count on the bar is what Save would actually write. */
	profdraft: {},
	/** The employee `profdraft` belongs to: a draft is only ever drawn on the
	    record it was typed on. */
	profFor: "",
	/** The session ended by itself, so the sign-in form says the work is kept. */
	signedOut: false,
	/** What the last save said. The site's own words on a refusal — a Link that
	    names nothing, a permission — because those are the half of a failure
	    somebody can act on. */
	profmsg: "",
	profsaving: false,
	/** The photograph on the header card: `busy` while it uploads, and what the
	    last one said. Its own key rather than `profmsg`, because a photograph is
	    saved the moment it is picked and has nothing to do with the Save bar —
	    and in the store rather than the header because the record is read back
	    afterwards, which unmounts the header and would take a local message with
	    it. */
	profpic: { busy: false, msg: "", bad: false },

	/* The calendar screen's own state: which month, which holiday list, which
	   days have been expanded past "+ N more…", and the search box Factor HR
	   puts in its toolbar. */
	/* `mk` is the New screen — Factor HR's create calendar, which replaces this
	   one rather than opening over it. Nested inside `cal` rather than beside
	   it because it shares the month: paging to October while picking days is
	   the same control as paging to October while reading them. */
	cal: { month: "", list: "", find: "", search: false, open: {}, mk: CAL_NEW_BLANK() },

	/** Delete, on the calendar toolbar. `calDel` is the calendar being removed
	    while the request is in flight — a name rather than a boolean, so a
	    second toolbar cannot claim to be deleting a different one. `calMsg` is
	    what happened, and `calBad` is whether it was a refusal: the site's
	    refusal names how many records are in the way and is the useful half of
	    this control, so it is drawn as a finding rather than as an error. */
	calDel: "", calMsg: "", calBad: false,

	/** Whether this login may change the calendar on screen — the site's answer
	    to a write check on `Holiday List`, keyed by user and list so a sign-in
	    as somebody else is never drawn with the last person's editor. `ok` is
	    null until the site has answered, and is treated as no. */
	calCan: { key: "", ok: null },

	/** The ⭳ Data Import caret on the calendar toolbar. Its own flag rather
	    than sharing Categories' `catimp`: two menus on two screens that can
	    never be open at once still must not be able to open each other, and a
	    shared flag is a bug waiting for somebody to render both. */
	calimp: false,

	/* Factor HR's regularization screen is one person at a time, so who is
	   picked is state rather than a scroll position. Opens on Active people
	   (asked for 28 October 2026): somebody who left is a row of A nobody
	   needs; the status dot still offers InActive and All. */
	reg: { cycle: "", emp: "", q: "", cat: "", status: "Active", menu: false },

	/** One person's month, behind Attendance Regularization — the punches, the
	    leave and the corrections for whoever is picked, in whichever cycle.

	    Keyed `employee|YYYY-MM` and cached on it: paging back to a month already
	    read costs nothing, and the Refresh icon passes `force`. Read on demand
	    rather than on load, because a month of punches for the whole group would
	    be tens of thousands of rows nobody asked for — see api/attendance.js.

	    `err` names which of the three reads the site would not answer, because
	    "nobody punched" and "the punches could not be read" are opposite
	    findings on a screen about whether somebody was paid. */
	regMonth: { key: "", state: "", err: "", punches: [], leave: [], ar: [] },

	/** `Shift Type` start and end times, by name — what makes a roster row read
	    `Office Shift (08:30-17:30)` rather than just `Office Shift`. The first
	    load reads only the names; this is the second, on-demand half.
	    `shiftWindowState` is "" | loading | ok | none, and `none` is a real
	    answer: a site whose Shift Type has no such fields refuses the whole
	    read, and the roster then draws the shift by name alone. */
	shiftWindows: {}, shiftWindowState: "",


	/* The Daily Detail report panel. `run` is the whole of Factor HR's model:
	   nothing is listed until Generate is pressed, and changing a filter puts
	   it back to false rather than leaving a stale report up. */
	dda: {
		emp: "", q: "", dept: "", status: "Active", by: "", period: "date", from: "", to: "",
		tab: "criteria", layout: { logo: true }, more: false, run: false,
		msg: "", menu: false,
		/* The Advance tab, all four controls of it. `dow` holds weekday numbers
		   the way `Date.getDay` gives them, so a filter written here and a date
		   read there cannot disagree about which day Sunday is. */
		gby: "", dow: [], cats: 0, punch: "",
		/* The two split buttons on the bar: which export the left one runs, and
		   whether either list is open. */
		fmt: "Excel", fmenu: false, gmenu: false,
	},
	/** The rendered report, held while Preview is open — the same document
	    Print, PDF and Word are handed. */
	ddaDoc: "",
	/** Shift Check: the punches and dated shifts of one range (api/shiftcheck.js). */
	shiftCheck: { key: "", state: "", err: "", at: 0, readFrom: "", readTo: "", punches: [], assignments: [] },
	/** Shift Assignments touching a range, for the days with no shift written yet. */
	datedShifts: { key: "", state: "", err: "", rows: [] },
	/** Daily Detail's range, as read on Generate — see api/attendance.js loadDda. */
	ddaData: { key: "", state: "", err: "", attendance: [], punches: [], leave: [], overtime: [], corrections: [] },

	/* Factor HR's Salary Master is one person at a time, like their
	   regularization screen — who is picked is state, not a scroll position.
	   `list` is their List of Employees panel, which is a second way into the
	   same choice rather than a different screen. */
	/* Leave → Leave Balance Report: employee, status, leave type, As On Date,
	   and the file type Download writes. Rebuilt 24 Sep 2026 without Factor
	   HR's toolbar — see LeaveBalances.jsx.

	   `ason` rather than a range, because a balance is a position on a date and
	   not a total over a period. Empty means today; it is resolved at render so
	   the page does not go stale sitting open overnight. */
	lvb: { emp: "", dept: "", status: "Active", ltype: "", ason: "", fmt: "Excel" },
	/** Approved leave applications, read once when the report is first opened.
	    `lvbState` guards the read; `lvbErr` is why it failed, if it did. */
	lvbRows: [],
	/** The leave ledger, read with them — what each person was allocated.
	    `null` when it has not been read or the site refused it. */
	lvbLedger: null,
	lvbState: "",
	lvbErr: "",

	/* Leave → Leave Monthly Availed: the Leave Balance form with a month where
	   the As On Date was. It reads the same applications and ledger (`lvb*`
	   above), so opening both reports asks the site once. `month` empty means
	   this month, resolved at render like `lvb.ason`. `emps` is who is listed —
   only the people picked, and nobody until somebody is. See LeaveMonthly.jsx. */
	lvm: { emps: [], dept: "", status: "Active", ltype: "", month: "", fmt: "Excel" },

	sal: { emp: "", q: "", status: "", menu: false, list: false },

	/* Salary Master → List of Employees, their paged table. See
	   features/employees/EmployeeList.jsx and EMP_LIST_COLS.

	   Its own slice rather than more keys on `sal`, because the panel is a way
	   of *choosing* somebody and `sal` is who was chosen: a filter left on here
	   must survive picking a person and coming back, and a person picked must
	   not reset the filter that found them.

	   `f` is the row of boxes under the headings, keyed by column. `type` and
	   `cat` are their two-step CATEGORY TYPE / CATEGORY pair — the first picks
	   which field is being filtered, the second a value of it. */
	elist: { page: 1, sort: "", dir: 1, f: {}, type: "", cat: "", status: "" },

	/* Salary Master → the form their + opens. `open` is whether it is up, `msg`
	   is the answer a button gave, and `by` holds what has been typed.

	   **Keyed by employee rather than held as one draft**, and that is the whole
	   reason it is in the store at all. What is typed here is only as safe as
	   this object until SAVE writes it, and SAVE can be refused by the site — so
	   until it lands this is the only copy. A single draft
	   would be wiped by picking
	   a second person to look at, which is a thing anybody filling one of these
	   in does constantly, and it would be wiped silently. Per-person, both
	   drafts survive and the export is still there to get the work out.

	   `by[employee] = { on, cells: { [wage type]: { amt, basis, man, ref } } }`.
	   Absent means untouched, which is why nothing pre-seeds it.

	   `busy`, `done` and `err` are the save. It writes two drafts onto the site
	   (see api/salary.js), which takes a few seconds and several round trips —
	   so which step it is on is shown rather than a spinner, and the report it
	   comes back with is kept until something else is typed. `later` is what the
	   second button found and did not rewrite. */
	rev: { open: false, by: {}, msg: "", busy: "", done: null, err: "", later: null },

	/* Employee Master → Add New Employee, the three-step wizard on
	   features/employees/CreateEmployee.jsx.

	   Here rather than in the page for the reason `rev` is here: until Create
	   writes it, this object is the only copy of what somebody has typed, and a
	   page that keeps its own state loses all three steps of it to a stray click
	   on the rail. It survives leaving the screen deliberately — coming back to a
	   half-filled form is the behaviour somebody interrupted mid-hire needs.

	   `step` is the index into NEW_EMP_STEPS, `f` is field-name → typed value,
	   and `err` / `busy` / `done` are the write. `done` holds the created record
	   so the page can link to it on the site rather than only saying "saved".

	   Built by NEW_EMP_BLANK rather than written out here, because "an empty
	   form" is a thing the page also has to be able to go back to, and two
	   spellings of it would drift. */
	newemp: NEW_EMP_BLANK(),

	/* Payroll → Salary Process, photographed 29 Aug 2026. Their year, their
	   payroll type, their PROCESS FOR, and which of the twelve month chips is
	   picked.

	   `year` and `month` empty mean the payroll year and month today falls in,
	   resolved at render for the same reason `psl.year` is: a default computed at
	   module load is a default that goes stale under somebody who left the tab
	   open across a month end — and this is the one screen where the month
	   decides what everybody is paid. */
	sp: {
		year: "", month: "", ptype: "Monthly", pfor: "All Employees",
		remarks: "", gear: false, more: false,
		/* The run's two buttons: which one is busy, which is waiting on its
		   confirm, and what the site said. */
		busy: "", confirm: "", msg: "", err: "",
	},
	/** Payroll as the site holds it, one period at a time — api/payroll.js,
	    keyed by company, first day and last day. Each is `{state, entries,
	    slips, assignments, details, err}`; `details` is the slips' Salary
	    Detail rows, read only by the screens that print lines. */
	pay: {},
	/** `relieving_date`, read once when this screen is first opened. A probe
	    rather than a field on EMP_FIELDS, on the same terms as the payslip's
	    address read: a field this site does not carry would fail the load that
	    draws the whole dashboard, and their −13 tile is exactly the question
	    of whether it is carried. "absent" means the read was refused, which is a
	    different finding from nobody having left. */
	spLeft: null,
	spLeftState: "",

	/* Payroll → Salary Payslip. Factor HR's own form, photographed 29 Aug 2026:
	   the report chrome the attendance and leave reports carry, plus PERIOD TYPE
	   which none of them has, and then BASIC / ADVANCE rather than Report
	   Criteria / Advance.

	   `year` empty means the payroll year today falls in, resolved at render for
	   the same reason `lvb.ason` is — a form left open across 31 March would
	   otherwise still be offering last year's months.

	   The three checkboxes start in the states their capture had them in, not in
	   the states that would be convenient here. See PSL_FLAGS. */
	psl: {
		emp: "", q: "", status: "", by: "", period: "Single Period",
		tab: "basic", ptype: "Monthly", year: "", month: "", output: "PDF",
		format: "Format 7", noemail: false, zero: true, itstat: false,
		run: false, msg: "", menu: false, gmenu: false,
	},
	/** The address fields, read once when Generate is first pressed — a probe,
	    not part of the page load, because whether `Employee` even carries them
	    on this site is one of the answers this screen is after. "absent" is an
	    answer; it means the read was refused, which is different from everybody
	    having no address. */
	pslMail: null,
	pslMailState: "",
	/** The rendered payslips, held while Preview is open — the same document
	    Print, PDF and Word are handed. */
	pslDoc: "",

	/* Payroll → Salary Register, photographed 29 Aug 2026. Their payslip form's
	   near-twin: the same report chrome, the same Payroll Type / Year / Month,
	   and then two of its own — Output Currency and Group By — with the three
	   checkboxes replaced by one chip box, OTHER OPTIONS.

	   `year` empty means the payroll year today falls in, resolved at render for
	   the same reason `psl.year` is. `month` empty is deliberate and is theirs:
	   their MONTH box was empty in the capture, and a register with no month on
	   it is the whole financial year — which is a different report and is said
	   to be one on the form.

	   `opts` starts with all five ticked because all five were ticked in the
	   capture. Three of them cannot do anything here; they are still drawn and
	   still removable, and each says which kind of nothing it does. */
	sreg: {
		emp: "", q: "", status: "", by: "", tab: "basic",
		ptype: "Monthly", year: "", month: "", currency: "Default", gby: "",
		opts: { master: true, oldcode: true, zerocols: true, zeroemps: true, bank: true },
		run: false, msg: "", menu: false, gmenu: false,
	},

	/* Payroll → Final Settlement. Their screen is three numbered stages over one
	   list, and two toolbars over that; `tab` is which stage, and the rest is
	   the two bars, control for control.

	   `range` is their radio pair — a date of leaving, or a settlement date.
	   Only one of the two can be answered on this site, and the other is kept
	   rather than dropped because *which one somebody reached for* is the
	   finding: a settlement date is a date no doctype here holds.

	   `sel` is an array rather than a Set because the whole of it is written on
	   every tick anyway, and an array survives being spread into the store
	   without a caller having to remember it is a Set. */
	fnf: {
		tab: "settlement", scope: "n:50", range: "dol", year: "", status: "notdone",
		dot: "", q: "", find: "", from: "", till: "", sel: [], menu: false,
	},
	/** The exit fields off `Employee`, read the first time somebody opens Final
	    Settlement. `sepState` is "", "loading", "ok" or the reason it failed —
	    an empty queue and a queue that could not be read are opposite findings
	    on this page, and it is the one that decides whether anybody is owed
	    money. */
	seps: [], sepState: "",

	/* Payroll → Bank Transfer, both tabs, off the capture of 29 August 2026.

	   `tab` is their two; `open` is which of the three filter groups is
	   expanded. All three start shut because all three are shut in the capture,
	   and that is worth copying rather than improving on: their screen opens as
	   a preview panel with nothing in it, which is what makes Preview the thing
	   somebody presses first.

	   `year`, `month` and `paydate` are empty and resolved at render, the same
	   way the payslip's and the register's are — a payment date seeded at module
	   load is a value date that goes stale overnight, and this is the one form
	   where that field is the day money leaves an account.

	   `amounts` is their Show Amounts, off to start. `run` is Preview: nothing
	   is listed until it is pressed, and touching a filter puts the last run
	   away rather than leaving one list under another list's criteria. */
	bt: {
		tab: "regular", open: [], find: "",
		ptype: "Monthly", year: "", month: "", paydate: "",
		status: "Active", q: "", by: "",
		mode: "All", bankname: "", format: "",
		amounts: false, run: false, msg: "",
	},
	/** The bank half of `Employee`, read the first time somebody opens this
	    screen — a probe, on the same terms as Final Settlement's and the
	    payslip's. Not four more fields on the load every page pays for: a field
	    this site does not carry fails the whole read, and *whether these are
	    carried and filled* is most of what this screen is for.

	    "absent" means the read was refused, which is a different finding from
	    nobody having an account number — and on this page the difference is
	    whether anybody could be paid at all. */
	btBank: null, btBankState: "",

	/* Payroll → Adhoc Payments/Deductions. Their screen draws its component table
	   whether or not anybody is picked, so `emp` is not a gate here the way it is
	   on Salary Master — it only says whose row an amount would be typed against,
	   and nothing on this side can type one. `find` is the magnifier in their
	   title bar, which is a search over the descriptions rather than over people:
	   the bar already has an employee search on it. */
	adhoc: {
		emp: "", q: "", status: "", menu: false,
		year: "", process: "Salary", ptype: "", day: "",
		find: "", search: false,
	},

	/* Payroll → Prof. Tax Statement, control for control off the capture of
	   29 Aug 2026. Their defaults are kept as their defaults — Salary, Detail,
	   Monthly, All, Excel, With Logo ticked and the other two clear — because a
	   form redrawn with somebody else’s defaults is a form that answers a
	   different question on open.

	   `year` empty means the fiscal year today falls in, resolved at render
	   rather than seeded here, so a tab left open across an April does not sit
	   on last year’s return. `status` is a list because theirs is: it read
	   "Active, Inactive, Suspended", three ticks rather than one choice. */
	pt: {
		process: "Salary", type: "Detail", year: "", ptype: "Monthly",
		from: "", till: "", state: "All", status: ["Active", "Inactive", "Suspended"],
		emp: "", pick: false, by: "", gby: "", output: "Excel",
		logo: true, split: false, zero: false,
	},
	ptRun: false, ptMsg: "",

	/* Payroll → IT Declarations, photographed 29 Aug 2026. Their screen is one
	   person at a time — the same model as Salary Master and Adhoc — and the
	   history under it is one row per financial year. `opt` is the Select
	   Options list beside the search: never opened, so it holds nothing here
	   either.

	   `itdPan` is on none of their screen. It is here because the finding that
	   decides this page is a PAN count, and that costs a read — so it is guarded
	   by `itdPanState` and happens once, when somebody asks for it rather than
	   on open. "" is unasked, then "loading", "ok", or "absent" when the field
	   is not on this site at all, which is an answer rather than an error. */
	itd: { emp: "", q: "", status: "", menu: false, opt: "" },
	itdPan: null, itdPanState: "",

	/* Payroll → Bonus Working Report, control for control off the capture of
	   29 Aug 2026, and their defaults kept as theirs: Active and Suspended
	   ticked, Default currency, Excel, With Logo clear.

	   `from` and `till` are months rather than dates because theirs are — Apr-23
	   to Mar-27 in the capture — and empty means the accounting year today falls
	   in, resolved at render for the same reason `pt.year` is: a tab left open
	   across an April must not still be working last year's bonus. */
	bon: {
		from: "", till: "", status: ["Active", "Suspended"], emp: "", pick: false,
		by: "", currency: "Default", output: "Excel", logo: false,
	},
	bonRun: false, bonMsg: "",

	/* Loans → Loan Register, control for control off the criteria panel captured
	   29 Aug 2026, and their defaults kept as theirs: three statuses ticked, both
	   loan types ticked, Month Wise Recovery, Exclude Zero Balance Loans clear.

	   `from` and `till` are empty here and resolved at render, the way `pt.year`
	   is. Their capture read 01-Apr-2025 to 31-Aug-2026 — the start of the fiscal
	   year before last, to the end of the current month — and that reading is
	   what the empty values mean, so a tab left open overnight does not sit on
	   yesterday's range. */
	lreg: {
		/* Every status ticked, which filters nobody out. Their capture had three
		   of the four and a fourth clipped off the edge of the control, and that
		   was the default here until it was pointed out that it was a default read
		   off a photograph. See LP_STATUSES. */
		status: ["Active", "Inactive", "Suspended", "Left"], emp: "", pick: false, from: "", till: "",
		types: ["Salary Advance", "Tour Advance"], by: "", gby: "",
		type: "Month Wise Recovery", zero: false,
	},
	lregRun: false, lregMsg: "",
	/** The rendered report, held while Preview is open — the same document Print,
	    PDF and Word are handed. */
	bonDoc: "",

	/* Loans → Loan Projection, control for control off the capture of 29 Aug
	   2026 — the first Loans screen anybody has seen past the menu.

	   The layout is theirs; the values in it are this site's. `status` is the
	   four `Employee.status` holds, all ticked, so nobody is filtered out — their
	   three-plus-a-clipped-fourth was the default here until 7 September 2026,
	   and a default read off a photograph is a decision nobody made. `from` and
	   `till` are empty rather than a literal 01-Apr-2025 / 31-Aug-2026: a date
	   typed into a page in August 2026 is a stale default by October. Empty
	   resolves at render to the payroll year's April and the end of this month.

	   `types` starts with both ticked because those two names are the best
	   evidence anybody here holds about whether Manna lends or only advances. */
	lp: {
		status: ["Active", "Inactive", "Suspended", "Left"], emp: "", q: "", pick: false,
		from: "", till: "", types: ["Salary Advance", "Tour Advance"], by: "",
		principal: true, interest: false,
		run: false, msg: "",
	},

	/* Loans → Loan Application, control for control off the capture of 29 Aug
	   2026. Every field on their form is here and every one starts empty, the
	   way a new record does over there — including the four they shade yellow,
	   which is how that form marks a mandatory field.

	   The last four keys are **ours and not on their form**, and they are kept
	   apart on the screen for that reason. A schedule needs a rate and a term,
	   and neither is on this form: over there they come off the Loan Type
	   master, which is also where ERPNext keeps them. `perk` is the State Bank
	   rate the perquisite is valued at — a notification, like the minimum wage
	   the bonus working needs, and held nowhere on this site either. */
	la: {
		no: "", emp: "", q: "", pick: false, type: "", requested: "", sanctioned: "",
		purpose: "", date: "", start: "", pay: "", required: "", status: "", account: "",
		done: false, noauto: false, doneOn: "",
		interest: "free", rate: "", months: "", perk: "",
		tab: "application", run: false, msg: "",
	},

	/* Employee Master's own view state. The filters live here rather than in the
	   DOM so that switching between the card and list views does not silently
	   drop them — and the two menus on its bar have a key each rather than
	   sharing one, because they open over each other and a shared flag would
	   make opening either close the other.

	   All of this went with the page on 4 September 2026 and came back with it
	   the same day; `empSel` never left, because four other screens read it. */
	empview: "list",
	/* Active, not All (3 October 2026): a deactivated person is off the cards
	   until somebody asks for InActive on the status filter. */
	empstatus: "Active",
	/* Only the records the bridge made from a fingerprint punch and HR has
	   not completed yet — lib/scope.js needsDetails. */
	empneeds: false,
	empmenu: false,
	empnew: false,
	empmore: false,
	empfilters: false,
	empdept: "",
	empdesig: "",
	/** The reference's Filter drawer adds two more: company and employment type. */
	empco: [],
	emptype: [],
	/* The tags ticked there — Manager, Office, Head Office — by field name. */
	emptag: [],
	empdev: "",
	/* Whether the master is drawing everybody or the first EMP_SHOWN of them.
	   Here rather than in the component so that opening a person and coming
	   back does not quietly cut the list again under somebody who had asked for
	   all of it. */
	empall: false,

	/** Employee Master → ⋯ → Export Employees Data — Factor HR's own dialog.
	    See features/employees/ExportEmployees.jsx.

	    Held in the store rather than in the component so that the criteria
	    survive the re-render every keystroke in it causes, and so that opening
	    it can seed the page's filters into it from outside — which is what
	    keeps pressing Generate Report straight away equivalent to the button
	    this dialog replaced. */
	exp: EXP_BLANK(),


	/* Manage Shift's own toolbar. Search and Show act on their table — those rows
	   are Factor HR's, read off a photograph, so there is nothing to fetch and
	   nothing to page through on the site.

	   `shMaster` is the selector in the middle of that bar, and it is the whole
	   reason the screen's title has an "&" in it: one screen, two masters. Their
	   Work Pattern has never been opened, so what is drawn under it is ours — the
	   Shift Assignment rows, which are the same question asked our way: who is
	   measured against which shift, and between which dates. */
	shq: "", shper: 20, shMaster: "shift",
	/** Shift Assignment, read the first time somebody opens Work Pattern rather
	    than on every page load — the site has a daily compute limit and most
	    visits never come here. `shAssignState` is "", "loading", "ok" or an error
	    string, because "nothing is assigned" and "the read failed" are opposite
	    findings on this page. */
	shAssign: [], shAssignState: "",

	/** Which category type was last created, so the list can say which row is
	    new. It named the open value list until 5 September 2026, when View
	    Category was removed from that screen — see the note over
	    `FhCategoryType`. Kept because `createCategoryType` still sets it and the
	    row it names is still worth pointing at.

	    `catfind` and `catpage` went with the value list: they were that list's
	    own search and pager, and there is no list left for them to page. */
	catopen: "",
	/** Their search box, which filters the five rows that have been photographed.
	    It cannot reach the three that have not — see the pager. */
	catq: "",

	/** Their ⓘ and ✎ on a Category Type row — one dialog in two modes, so the
	    read-only copy of that form cannot fall a field behind the editable one.
	    See features/employees/CategoryTypeDialog.jsx.

	    `rcdopen` is in here rather than in the component because the document
	    handler in App.jsx is what closes the Report Category Display list, the
	    same as every other menu on this dashboard. */
	catdlg: CT_DLG_BLANK(),


	/* Employee Detail is a report screen in Factor HR, so it has a form's worth
	   of state. `edStatus` is null until the form is first drawn, then the
	   ticked statuses. */
	edStatus: null,
	edSections: ["category"],
	edJoinA: "", edJoinB: "", edSepA: "", edSepB: "", edDobA: "", edDobB: "",
	edAgeA: "", edAgeB: "", edAgeOn: todayIso(), edMgr: "",
	edReport: null,
	edBusy: false,
	edMsg: "",
	edBad: false,

	/* Monthly Basic Attendance. Both layout chips start on because both are on
	   in Factor HR's own screen. */
	mb: {
		emp: "", dept: "", status: "Active", tab: "criteria", from: "", till: "", by: "",
		logo: true, shift: true, weekoff: false, when: "", count: 0, busy: false, err: "",
		/* The Advance tab, and the two split buttons on the bar. Same two Advance
		   controls as the other two attendance reports — see MonthlyBasic.jsx,
		   where the one thing not carried across is the claim to have seen them
		   on this report's own tab. */
		gby: "", cats: 0, fmt: "Excel", fmenu: false, gmenu: false,
	},
	/** The rendered grid, held while Preview is open — the same document Print,
	    PDF and Word are handed. */
	mbDoc: "",
	/* Monthly Summary Attendance — one row per person per month. See
	   MonthlySummary.jsx and lib/monthlysummary.js. */
	msum: {
		emp: "", dept: "", status: "Active", from: "", till: "", when: "", busy: false, err: "", msg: "",
	},
	/** The generated grid, keyed `employee|YYYY-MM-DD` to the Attendance status
	    that day carries. The status, not the row: the grid draws one letter per
	    cell, and holding the whole document would invite a second opinion about
	    what the day was worth. */
	mbRows: {},

	/* The CTC / Earnings report form. Factor HR generates on demand rather than
	   on open, and that is copied. */
	ctc: {
		by: "", status: "All", from: "", till: "", emp: "", wef: "",
		unit: "Yearly", attdays: false, hidegroup: false, incr: false,
		/* The five under More options, photographed expanded on 31 August 2026.
		   See CTC_MORE — none can be honoured and each says why when ticked. */
		catcode: false, grouptotal: false, qual: false, exp: false, rating: false,
	},
	/* `ctcMenu` is their CTC Rating Data Import dropdown, which is two items
	   rather than the one button this page used to draw. */
	ctcRun: false, ctcMsg: "", ctcPick: false, ctcMenu: false,

	/* The In / Out Activity report. Its date range is the one control on this
	   page that has to reach the site — everything else filters what came back
	   — so a range other than today is fetched when it is picked. Today is
	   answered from the punches the dashboard already loaded. */
	io: {
		emp: "", dept: "", status: "Active", by: "", period: "Date Wise", from: "", till: "",
		t1: "00:00", t2: "23:59", selfie: true, logo: true, logtype: "", stream: "",
		tab: "criteria", more: false, menu: false,
		/* The Advance tab. Two controls here, not Daily Detail's four: this
		   report's rows are punches, and a day-of-week or punch-type filter on a
		   punch list is what the criteria tab's own filters already do. */
		gby: "", cats: 0,
		/* Which export the split button runs, and whether its list is open. The
		   chosen format sticks, the way it does on their screen: somebody who
		   prints this report prints it every week. */
		fmt: "Excel", fmenu: false,
		/* Every punch, or "day": one row per person per day, first and last. */
		view: "",
		/* Generate is a split button here too, and gmenu is its list. */
		gmenu: false,
	},
	ioRows: null, ioState: "", ioMsg: "", ioRan: "",

	/* App Punches — the phone app's own stream, sliced out of the same doctype
	   In / Out Activities Report reads. See features/attendance/AppPunches. */
	ap: { from: "", till: "", view: "" },
	apRows: null, apState: "", apMsg: "", apRan: "",
	/** The punch whose map is open — `{lat, lng, who, when, where}` — or null.
	    One for the whole app: see components/PunchMap.jsx. */
	punchMap: null,
	/** The punch whose photo is open — `{src, who, when}` — or null. See
	    components/PunchPhoto.jsx. */
	punchPhoto: null,
	/** Surveyed places, for "35 m from Main Gate". See loadWorkLocations. */
	workLocs: [], workLocState: "",
	/** The rendered report, held while Preview is open. It is the same document
	    Print, PDF and Word are handed — a preview showing anything else would be
	    a preview of nothing. */
	ioDoc: "",

	/** Create Schedule Report — Factor HR's newer wizard chrome, two numbered
	    steps rather than Employee Detail's one long form. See
	    features/attendance/ScheduleReport.jsx, and data/schedreport.js for what
	    each of its controls has behind it.

	    **One object for two reports.** In / Out Activity and Daily Detail
	    Attendance carry the same Generate menu and open the same wizard, and
	    `for` is which of them it was last opened for. A second slice would be a
	    second copy of a form that is identical apart from its title, and the
	    guard that matters — a wizard opened for the other report starts empty —
	    is in `openSchedule`, once, rather than on each page.

	    In the store rather than in the component for the reason `sched` is: the
	    wizard is a dozen boxes and an address list across two steps, and a
	    re-render caused by a keystroke in one of them must not be able to lose
	    the rest — least of all the half that is not on screen. */
	srep: SREP_BLANK(),

	/** View Scheduled Reports — their DataTables screen, and the read behind it.
	    Keyed by report the same way, and for the same reason.

	    `rows` is `null` until something has been asked, which is a different
	    state from `[]`: "nothing asked yet" and "nothing there" are two of the
	    three empty states that dialog exists to keep apart. See
	    features/attendance/ScheduleList.jsx. */
	sreplist: SREP_LIST_BLANK(),

	/** SHIFT & WORK PATTERN → the ✎ on a row — Factor HR's three-step shift
	    wizard. See features/attendance/ShiftWizard.jsx, and data/shiftwizard.js
	    for what each of its controls has behind it.

	    In the store rather than in the component for the reason the schedulers
	    are: it is three steps of one form, and a re-render caused by a keystroke
	    on one of them must not be able to lose the two that are not on screen.
	    It also holds the answer to a read — whether this site has a Shift Type
	    of that name — which decides what Save is able to do. */
	shw: SHW_BLANK(),

	/* The statutory report form. Its Report Type list is ours, not theirs:
	   their dropdown has never been opened, so what it offers is still unknown
	   and nothing is invented in its place. */
	sr: {
		mode: "month", month: new Date().getMonth(), year: new Date().getFullYear(),
		from: "", till: "", type: "", status: "Active", emp: "", by: "",
		output: "Excel", code: false, hidehdr: false, pick: false,
	},
	srRun: false, srMsg: "",
	/** Keyed by employee name — the two statutory identifiers, once probed. */
	srExtra: null,
	srExtraState: "",

	/* Apply Leave. Factor HR opens this page as an empty form and keeps nothing
	   until Apply is pressed, so none of it is seeded — except the dates, which
	   are seeded once below for the same reason the calendar month is. */
	/* Apply Leave, in the shape their form asks for it. `fromval` / `tillval`
	   are the two LEAVE VALUE dropdowns, one against each date; `month` is the
	   calendar beside them, which follows the From date unless it is walked. */
	apply: {
		emp: "", q: "", dept: "", status: "Active", menu: false,
		type: "", from: "", till: "", fromval: "1", tillval: "1",
		remarks: "", file: "", notify: "", notifyq: "", notifymenu: false,
		month: "", busy: false, sending: false, msg: "", err: "",
		/* The weekend/holiday dates a Sandwich Leave preview found, waiting on
		   Cancel/Continue — null when there is nothing to confirm. */
		sandwichDates: null,
		/* True between the first and second click on the calendar: the first
		   picked the From Date, the next picks the Till Date. */
		picking: false,
		/* Give monthly leave, while it runs and what it answered. */
		giving: false, giveMsg: "",
		/* The last Save was refused for want of an allocation. */
		noAlloc: false,
		/* The Leave Approver sent with the application, and why it is that one. */
		approver: "", approverWhy: "",
	},
	/** Every Leave Application for the chosen person, any status — read when
	    they are picked. The globally-loaded list holds only Open ones, because
	    that is what the approval queue is; a history that showed only what is
	    still open would read as somebody who has never taken leave. */
	applyHist: [],
	/** That person's Attendance for the month on screen, keyed `YYYY-MM-DD` to
	    its status, for the calendar's Absent colour. */
	applyAtt: {},
	/* First and last punch per day for the person on Apply Leave — see loadLeaveFor. */
	applyPunch: {},
	/* The person's leave balance per type, off hrms — see loadLeaveBalance. */
	applyBal: null,
	/** The last automatic run of HR's leave rules — api/leaverules.js — as
	    {at, sunday, absence}; null until one has run in this tab. */
	leaveRules: null,
	/* The month's approved leave, group-wide, for the three cards over Apply
	   Leave — see loadLeaveMonth. */
	lvMonth: { key: "", state: "", rows: [] },
	/* The Leave pane on Employee Profile — api/profileleave.js. `null` is not read yet. */
	profLeave: null,

	/* The queue toolbar's own state. */
	apptab: "attendance",
	appq: "",
	appdept: "",
	appscope: "n:50",
	appgroup: "employee",
	appsel: new Set(),
	appshown: [],
	appmsg: "",
	appdialog: "",
	dlgmsg: "",
	/** Everybody's month, for the register on Attendance before anybody is
	    picked. Keyed on the month; see loadRegGrid. */
	regGrid: { key: "", state: "", err: "", punches: [], leave: [], ar: [] },
	/** The card whose tick or cross is waiting on its confirmation. */
	appdecide: { name: "", action: "", note: "", busy: false, queue: "" },
	/* Bulk Approve / Reject on the Leave and Attendance tabs — Approvals.jsx, BulkDecideDialog. */
	appbulk: { action: "", note: "", busy: false, done: 0 },

	/* The Other queue is a grid with its own filters and its own staged
	   decisions; none of it belongs to the card queues. */
	othf: {}, othtype: "", othact: {}, othmsg: "", othlog: [],

	/* On Board's own reads, fetched after the dashboard rather than with it:
	   Asset and the Employee document fields are the only calls on this page
	   that may not answer, and a module nobody has opened yet must not be able
	   to hold up the load everybody does open. */
	onboardRead: false,
	onboardBusy: false,
	docs: [],
	docTier: "",
	docErr: "",

	/** The scans hanging off those document fields, keyed
	    `"<employee>:<field>"` — `"HR-EMP-00007:passport_number"` — and holding
	    the File rows attached there, newest first.

	    Keyed on the pair rather than on the employee because that pair *is* the
	    row on the Document register: a document there is synthesised from one
	    person and one field, so a passport scan and a PAN scan against the same
	    person have to be told apart by the half that differs. See
	    `attached_to_field` on the File doctype, which exists for this.

	    Empty and "not read" are different answers here as everywhere else, and
	    `fileErr` is which of the two it is. A paperclip that is dead because
	    nobody has scanned anything and a paperclip that is dead because the read
	    was refused must not look the same — the first is a filing job and the
	    second is a bug. */
	docFiles: {},
	fileErr: "",
	assets: [],
	assetMoves: [],
	/* `Asset Assignment` — ours, and the only place the seven boxes Factor HR's
	   form has and an Asset Movement does not can live. See manna_hr/assets.py. */
	assignments: [],
	assignErr: "",
	assetErr: "",
	/** The Asset Type master, and why the read failing is worth keeping apart
	    from it being empty: a site with no categories is a site where nobody has
	    classified an asset, and a site whose `Asset Category` could not be read
	    is one where this dialog must not offer to delete anything. */
	assetCats: [],
	assetCatErr: "",
	/** Which of the three Asset field lists answered — "full", "register",
	    "standard", or "" when the read failed outright. The Assets Details form
	    says a box is unread rather than empty when the answer is not "full", the
	    way the letters register does with `letterCols`. See AST_FULL. */
	assetTier: "",
	/** Whether the Asset Movement read got the three columns that say *what*
	    moved and *who* to, or only the four that have always been asked for.
	    "full", "standard", or "" when the read failed. Assets Assignment fills
	    its Assign Date and Returned On from them and says "not read" rather than
	    empty when they did not answer — the same bargain `assetTier` makes on the
	    page before. See MOV_FULL in api/load.js. */
	moveTier: "",

	/* On Board → Assets Details, their entry form. See AssetEntry.jsx.

	   `pick` is the asset whose record is in the boxes — their form is one
	   record at a time and so is this. `q` is the Search box's text and `open`
	   whether that panel is down; both survive picking an asset, because
	   choosing a second one after the first is the thing anybody using Search
	   does next. `types` is their Add Asset Types dialog, off the link beside
	   the Asset Type box, and `del` their Delete's confirmation — which is the
	   question, not the deletion: nothing has happened while it is true. */
	aform: { pick: "", q: "", open: false, types: false, del: false, dmenu: false, imp: false },

	/* On Board → Document Entry, their three-register Document screen. See
	   features/onboard/DocumentEntry.jsx.

	   One slice for the whole screen rather than one per register, because only
	   the Employee register has rows: the other two are drawn empty and have
	   nothing to page through or filter. `find` is whether their magnifier has
	   opened the search box, `type` the document-type pill that is pressed
	   ("" is their All), `page` where the pager is, and `show` the row whose
	   eye is open.

	   `del` is the row whose **bin** has been clicked — the confirmation, not the
	   deletion. Nothing has happened while it holds a value.

	   `edit` is the row whose **pencil** is open — their Document Entry form in
	   its editing state, the one dialog on this dashboard that writes. Only the
	   row id lives here: the half-typed values and the file somebody has picked
	   but not saved are local to that dialog, because a `File` object is not
	   serialisable and a draft that outlives the dialog it was abandoned in is a
	   draft that reappears on the next row somebody opens.

	   `clip` is the row whose **paperclip** is open, and it is deliberately a
	   separate key from `show` rather than a mode of it. Their attachment is a
	   small list hanging off the icon, not a dialog: it does not dim the page,
	   it does not trap the tab key, and opening one while another row's is up
	   should move it rather than stack it. One key holding a row id does all of
	   that — the popover is drawn by whichever row matches. */
	dreg: { q: "", find: false, type: "", page: 1, show: "", clip: "", edit: "", del: "", add: false, up: false, imp: false, scan: false, scans: false },

	/* On Board → Assets Assignment, their screen. See AssignEntry.jsx.

	   Their Assets Details is one asset at a time; this one is one *person* at a
	   time — the same employee bar Salary Master and the regularization screen
	   carry, and the same three keys behind it: `emp` is who is picked, `q` what
	   is typed in Search Employee, `status` where the coloured dot is set and
	   `menu` whether that dot's list is down. `list` is their List of Employees
	   panel, which is the second way into the same choice.

	   Its own dot rather than Salary Master's: a filter set on one screen is not
	   a filter set on another, and sharing them would silently hide people here.

	   `page` is the ASSETS table's pager and `pick` the row of it whose handover
	   is in the boxes underneath — their form fills from the row you act on, and
	   so does this one. Picking a different person clears both, because a row
	   number means nothing against somebody else's list. */
	asg: { emp: "", q: "", status: "", menu: false, list: false, page: 1, pick: "",
		/* The handover being typed. `new` is the form's mode: their Save writes a
		   document now, so the boxes are read-only while a row from the table is
		   being looked at and live while one is being made. `form` is emptied by
		   Cancel rather than kept, because a half-typed handover for one person is
		   not a draft for the next one. */
		new: false, form: {}, busy: false, err: "", said: "" },

	/** The letter being merged on On Board → Create Letter / Form. */
	letterType: "",
	letterEmp: "",

	/* The Create Letters register on that same page — Factor HR's own list of
	   what has been issued. See features/onboard/CreateLetters.jsx.

	   Its own slice rather than more keys beside `letterType`, for the reason
	   `elist` is separate from `sal`: those two say which letter is being
	   *written*, and these say how the list of already-written ones is being
	   read. A search left in the box must survive picking somebody to merge for.

	   `sel` is the tick column, held as names rather than as a Set so the store
	   stays plain data. `filt` is whether their funnel has opened the row of
	   column boxes, and `f` is what is in them. `show` is the letter whose
	   stored text is open, which is the one row action here that reads a
	   document rather than opening one on the site. */
	llist: { q: "", page: 1, size: 10, sel: [], filt: false, f: {}, show: "", body: "", err: "", edit: "", bulk: false, dl: false, push: false, mail: false },

	/* ---------------------------------------------------------------------
	   Employee Master → ⋯ → Import From Onboarding, at /employees/import.
	   See features/employees/ImportOnboarding.jsx.

	   Its own read, fired when the page opens rather than with the dashboard:
	   `Employee Onboarding` was added to this site on 4 Sep 2026 and a site
	   running an older copy of the schema has no such doctype at all, so a
	   screen nobody has opened must not be able to blank the load everybody
	   does. `candState` is the guard as well as the answer — "", "loading",
	   "ok" or "error" — which is what stops a keystroke in the search box
	   asking again.

	   `candTier` is which of the two field lists answered. "full" is this
	   site's own Employee Onboarding; "standard" is ERPNext's, which carries
	   four of the eight columns their screen draws — and the page says "not
	   read" in those four rather than showing a dash, because an empty cell
	   and an unasked question look identical and mean opposite things. */
	cands: [],
	candTier: "",
	candState: "",
	candErr: "",

	/** The screen's own state. `code` is the employee code typed per
	    candidate, keyed by onboarding record — held here rather than in the
	    component because the Bulk Import dialog and the single pull are the
	    same boxes, and a code typed in one has to be the code the other sends.

	    `sel` is the tick column, as names rather than a Set so the store stays
	    plain data — the same choice `llist.sel` makes. `busy` is what is in
	    flight: "" , one candidate's name, or "bulk". `log` is the last forty
	    outcomes, newest first, and it is kept rather than replaced by `msg`
	    because a bulk run that half worked is a list of names somebody has to
	    read one by one. */
	onb: ONB_BLANK(),


	/** The attachments filed against people, flat — see `loadEmployeeFiles`.
	    Read the first time somebody opens Employee Detail's Download Document
	    dialog, and guarded by `empFilesState`, which is the flag as well as the
	    answer: "", "loading", "ok" or "error". `empFilesErr` is what the server
	    said, because a dialog with nothing to download and one whose read was
	    refused must not read the same. */
	empFiles: [],
	empFilesState: "",
	empFilesErr: "",

	/** Employee Detail → Download Employee Picture / Documents — Factor HR's
	    Download Document dialog. `kind` is the radio; `busy` is a run in
	    flight; `msg` is what the last Generate did. See DL_KINDS. */
	dl: { open: false, kind: "image", busy: false, msg: "", bad: false },

	/** Employee Detail → ⏰ Schedule Report — Factor HR's Auto Report Scheduler.
	    See features/employees/ScheduleReport.jsx, and data/schedule.js for what
	    each of its fifteen controls has behind it.

	    In the store rather than in the component because the form is fifteen
	    boxes and an address list, and a re-render caused by a keystroke in one
	    of them must not be able to lose the other fourteen. */
	sched: SCHED_BLANK(),

	/** Employees → Categories → + Add — Factor HR's Create Category Type. See
	    features/employees/CreateCategoryType.jsx, and data/categorytype.js for
	    what each of its twelve controls maps to.

	    In the store rather than in the component because the form has a
	    repeating table in it, and a re-render caused by typing in one row must
	    not be able to lose the others. */
	catnew: CT_BLANK(),

	/** The category types this site holds — every `Custom Field` on Employee
	    that + Add created. See api/categorytype.js and CT_CF_FILTER.

	    `empFieldsState` is "", "loading", "ok", "denied" or "bad", because an
	    empty list means three different things: not read yet, read and there are
	    none, and refused because `Custom Field` is System Manager's to read. The
	    screen says which. */
	empFields: [],
	empFieldsState: "",

	/** The ↑ on Categories, which is a menu — Data import from file, Download
	    template. One flag for both headers, because the drill replaces the list
	    rather than opening over it, so the two can never be on screen at once.
	    `catmsg` is what the last template download said. */
	catimp: false,
	catmsg: "",

	/** Which master Data import from file was opened for: a category type's key,
	    `"*"` from the list header, or "" for closed.

	    A key rather than a boolean because the drill is drawn under the list
	    rather than instead of it, so both ↑ menus are on the page at once — a
	    flag would say a dialog is open without saying which of the two headers
	    asked for it, and the dialog reads the file against exactly that. */
	catfile: "",
};

/* Seed the month pickers from the current month here rather than in a render.
   A default computed while rendering is a default that changes at midnight
   under somebody who left the tab open. */
initial.cal.month = thisMonth();
initial.apply.from = initial.apply.to = todayIso();

export { initial as initialState };

/** A fresh copy, for tests and for anything that wants to reset the whole
    store. Deliberately a deep-ish clone of the two nested literals that get
    written on open, so a caller cannot hand back an object that shares `cal`
    with the one the store is already running on. */
export const freshState = () => ({
	...initial,
	approvals: NO_APPROVALS(),
	cal: { ...initial.cal, mk: CAL_NEW_BLANK() },
	apply: { ...initial.apply },
	appsel: new Set(),
	newemp: NEW_EMP_BLANK(),
	/* `onb.code` is a map written a keystroke at a time; two tests sharing one
	   would be two tests sharing a half-typed employee code. */
	onb: ONB_BLANK(),
	dl: { open: false, kind: "image", busy: false, msg: "", bad: false },
	sched: SCHED_BLANK(),
	srep: SREP_BLANK(),
	sreplist: SREP_LIST_BLANK(),
	shw: SHW_BLANK(),
	catnew: CT_BLANK(),
	catimp: false,
	catmsg: "",
	catfile: "",
	empFields: [],
	empFieldsState: "",
});
