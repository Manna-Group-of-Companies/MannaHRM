/* ---------------------------------------------------------------------------
   **The shift wizard** — behind the ✎ on every row of SHIFT & WORK PATTERN,
   photographed 4 September 2026 and drawn in
   features/attendance/ShiftWizard.jsx.

   Three steps, and no numbered strip across the top: theirs says which choice
   you are inside — `CURRENT SELECTION : TIME BASED` — and gives you Previous,
   Next and Cancel. Drawn that way rather than with the stepper the Schedule
   Report wizard has, because that stepper is on that dialog and not on this
   one.

     1  a name, IS DEFAULT, and four kinds of shift as radio buttons
     2  the break tick, the shift window, and the two tolerances either side
     3  Grace timings — one grace for the shift, or grace by category

   ## What backs it

   ERPNext's `Shift Type`, and this is the one master on the dashboard where the
   two products very nearly agree. Eight of their controls have a field:

     SHIFT START / END              start_time / end_time
     BUT EMPLOYEE CAN COME EARLY BY begin_check_in_before_shift_start_time
     BUT EMPLOYEE CAN GO LATE BY    allow_check_out_after_shift_end_time
     GRACE START                    late_entry_grace_period
     GRACE END                      early_exit_grace_period

   And the disagreement is in one place — **what a shift fundamentally is.**
   ERPNext has exactly one kind: a window, with tolerances and grace either
   side. Factor HR's step 1 offers four, and three of them are a different
   answer to the question rather than a setting on the same one. That is the
   finding this dialog exists to make visible, and it is on the radio buttons
   themselves.

   ## Save writes, and the site decides

   Since 11 September 2026 Save is a write rather than a hand-off to the desk:
   the + on the list opens this dialog blank and Save creates the `Shift Type`;
   the ✎ opens it over an existing one and Save sends only the boxes that
   changed. Both go as the signed-in person, so hrms's own Shift Type
   validation and the person's roles are what accept or refuse it — see
   api/shifttype.js. A shift window decides which day a night worker's punches
   belong to, so the refusal is printed in the site's words rather than
   rephrased.

   The name is the one box that is not editable on an existing shift. It is the
   document's id, and a PUT cannot rename — that is Frappe's rename, which
   rewrites every Shift Assignment and Employee that names it.
   --------------------------------------------------------------------------- */

/** Their three steps. The label is the heading their step draws — step 3 is the
    only one that draws one, so the first two are named here for the buttons and
    for a reader, not for the screen. */
export const SHW_STEPS = [
	["kind", "Shift type"],
	["timing", "Shift timing"],
	["grace", "Grace timings"],
];

/* ---------------------------------------------------------------------------
   Step 1 — the four kinds.

   `blurb` is their italic line under each, word for word, question mark
   included. `why` is behind the ⓘ they put beside it, and is this repo's
   answer rather than theirs: what ERPNext would do with that choice.

   `state` is the usual three-value question:

     live   `Shift Type` is this, and the fields on step 2 mean what they say.
     part   ERPNext can be made to behave this way through fields that exist,
            but it is a configuration rather than a kind of shift.
     build  a different answer to "what is a shift" than ERPNext has, and no
            arrangement of its fields produces it.
   --------------------------------------------------------------------------- */
export const SHW_KINDS = [
	{ key: "time", label: "Time Based", state: "live",
		blurb: "Employee need to come on fix working timings ?",
		why: "This is what the site's Shift Type *is*: a start, an end, and tolerances either side. "
			+ "Everything on the next two steps lands in a field, which is true of this choice and of "
			+ "no other on the list." },

	{ key: "flexi", label: "Flexi Shift", state: "build",
		blurb: "Employee need to complete defined hours (continously) during day but timing is not fixed ?",
		why: "A duration with no window. The site's shift is a window — `start_time` and `end_time` are "
			+ "required for the attendance job to mark anybody against it — so there is nowhere to put "
			+ "\"eight hours, whenever\". Its working-hours thresholds decide half day and absent within "
			+ "a shift; they do not replace the shift." },

	{ key: "capture", label: "Capture Work Hours", state: "part",
		blurb: "Need to record employee's total hours worked during entire day, first punch consider IN "
			+ "punch and second to be considered OUT punch ?",
		why: "The closest of the three to something the site can do, and it is a pair of settings rather "
			+ "than a kind of shift: `determine_check_in_and_check_out` reading alternating entries, and "
			+ "`working_hours_calculation_based_on` set to first check-in and last check-out. Neither is "
			+ "on this site's Shift Type model, so the shift still needs a window here." },

	{ key: "auto", label: "Autoshift", state: "build",
		blurb: "Employee may come to any shift, system to auto decide the shift for the day based on "
			+ "punch timings?",
		why: "The shift is decided by the punch rather than by the roster. The site does the opposite and "
			+ "does it on purpose: a punch is measured against the Shift Assignment that already names "
			+ "the day, which is what makes an absence provable. There is no field for this because it "
			+ "is the other half of a different design." },
];

/** Step 2's controls, in their order and their words.

    `field` is the Shift Type field it lands in — and the two tolerances are
    minutes on both sides, which is the one thing about this step that could
    quietly go wrong. Factor HR labels them in no unit at all; ERPNext's are
    minutes; so the form says minutes on the control. */
export const SHW_TIMING = [
	{ key: "hasbreak", label: "This shift contains break", kind: "check", state: "build",
		blurb: "(if this shift does have defined break like lunch break then this option needs to be checked)",
		why: "No break on the site's Shift Type — not a field, not a child table. A lunch hour is "
			+ "deducted, if it is deducted at all, by whatever computes working hours, and this site does "
			+ "not compute them. Ticking it is carried into the new document's remarks rather than "
			+ "silently dropped." },

	{ key: "start", label: "Shift start (24 hrs)", kind: "time", state: "live", field: "start_time",
		why: "`Shift Type.start_time`. Held as `HH:MM:SS` rather than an instant — a shift starts at "
			+ "half past eight wherever the reader is." },

	{ key: "end", label: "Shift end (24 hrs)", kind: "time", state: "live", field: "end_time",
		why: "`Shift Type.end_time`. A shift ending before it starts is an overnight shift, which this "
			+ "form allows and says it is allowing." },

	{ key: "early", label: "But employee can come early by", kind: "mins", state: "live",
		field: "begin_check_in_before_shift_start_time",
		why: "`begin_check_in_before_shift_start_time` — how long before the start a punch still counts "
			+ "as this shift's. Minutes. Factor HR's form opens on 0; this one opens on the site's 60, "
			+ "because on the site 0 means a punch a minute before the start belongs to no shift, and "
			+ "the day of somebody who turned up early reads as absent." },

	{ key: "late", label: "But employee can go late by", kind: "mins", state: "live",
		field: "allow_check_out_after_shift_end_time",
		why: "`allow_check_out_after_shift_end_time`, the same thing at the other end. Minutes, and the "
			+ "same default, for the same reason: at 0 somebody who stays a minute late has no punch-out." },
];

/** Step 3. Their radio picks between one grace for everybody on the shift and
    grace per category — and only the first has anywhere to go. */
export const SHW_GRACE = [
	{ key: "gstart", label: "Grace start", state: "live", field: "late_entry_grace_period",
		blurb: "(Late coming will not be calculated until given minutes in field is exceed)",
		why: "`Shift Type.late_entry_grace_period`. Minutes after the start before a late mark is "
			+ "earned. hrms only reads it when `enable_late_entry_marking` is ticked, so a grace above "
			+ "0 ticks it on save — otherwise the number would be stored and never used." },

	{ key: "gend", label: "Grace end", state: "live", field: "early_exit_grace_period",
		blurb: "(Early going will not be calculated until given minutes in field is exceed)",
		why: "`Shift Type.early_exit_grace_period`, the same at the other end, with "
			+ "`enable_early_exit_marking`." },
];

/** Their two grace modes. The second is the finding on this step. */
export const SHW_GRACE_MODES = [
	{ key: "all", label: "If grace time applicable to all employee which are falling under this shift",
		state: "live",
		why: "One grace for the shift, which is what the site holds: the two grace fields are on the "
			+ "Shift Type and apply to everybody assigned to it." },

	{ key: "cat", label: "If grace time applicable by category", state: "build",
		why: "Grace that differs by category — the same category master the shift list's own CATEGORY "
			+ "COUNT column counts. The site has one grace per shift and no way to vary it per person or "
			+ "per group, so this choice has nowhere to land. It is offered because it is theirs, and "
			+ "picking it says on the form what the site will actually do: apply the numbers above to "
			+ "everybody, or nothing at all if they are left blank." },
];

/** An untouched wizard, and the only definition of one.

    `name` is seeded by the row the ✎ was clicked on — empty for the +, which
    is what makes it a new shift. The rest are the values their own capture
    opens with — 08:30 to 17:30, Time Based and grace-for-all selected — except
    the two tolerances, which open on ERPNext's 60 for the reason on SHW_TIMING.
    `doc` is what the site holds for this shift once it has been read, or null;
    `state` walks the read. */
export const SHW_BLANK = (name = "") => ({
	open: false,
	step: "kind",
	/* The row the wizard was opened from, which is not the same as the name in
	   the box: Save has to know which document it was meant to be about. */
	row: name,
	/** Whether this site holds a Shift Type of that name — set by the read, and
	    what decides whether Save creates or changes. `null` until it is known. */
	ours: null,
	doc: null,
	state: "",
	err: "",
	busy: false,
	f: {
		/* Which company the shift is for. The + seeds it from the company
		   selector in the top bar, so somebody working inside one company is not
		   asked twice. */
		company: "",
		name,
		isdefault: false,
		kind: "time",
		hasbreak: false,
		start: "08:30",
		end: "17:30",
		early: "60",
		late: "60",
		gmode: "all",
		gstart: "0",
		gend: "0",
	},
	msg: "",
	bad: false,
});

/** A site Time → the `HH:MM` an `<input type="time">` holds.

    Parsed rather than sliced: Frappe hands a Time back as `8:30:00` as often as
    `08:30:00` (it is a timedelta on the way out), and the first five characters
    of the short one are `8:30:`, which the input rejects and draws as blank. */
export function toInput(t) {
	const m = /^(\d{1,2}):(\d{2})/.exec(String(t || "").trim());
	return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
}

/** `HH:MM` → the `HH:MM:SS` the site stores. Both directions exist so a shift
    that came back as 08:30:00 and goes out as 08:30 is not an edit nobody made. */
export const toSite = (t) => (t && t.length === 5 ? t + ":00" : t || "");

/** A minutes box → a whole, non-negative number. Blank is 0, which is what an
    emptied box means on their form too. */
const mins = (v) => Math.max(0, Math.round(Number(v) || 0));

/**
 * The `Shift Type` document the wizard's answers make. Pure.
 *
 * Only fields the site has. What it has nowhere to put — IS DEFAULT, the kind,
 * the break, grace by category — is listed on the dialog and not sent: Frappe
 * drops an unknown key without a word, so sending one would be a value that
 * saved, reported success and was never there.
 */
export function shiftDoc(f, { company = true } = {}) {
	const doc = {
		name: String(f.name || "").trim(),
		start_time: toSite(f.start),
		end_time: toSite(f.end),
		begin_check_in_before_shift_start_time: mins(f.early),
		allow_check_out_after_shift_end_time: mins(f.late),
	};
	/* `custom_company` is ours, a Custom Field on hrms' Shift Type (install.py).
	   Not sent where the site is known not to have it — Frappe would drop it
	   without a word and the save would report a company it never stored. */
	if (company && f.company) doc.custom_company = f.company;
	/* Grace by category has nowhere to land, so the two numbers only go over
	   when they are meant to apply to everybody — which is what the field means
	   on the site. */
	if (f.gmode === "all") {
		doc.late_entry_grace_period = mins(f.gstart);
		doc.early_exit_grace_period = mins(f.gend);
		/* Ticked only, never unticked: a grace of 0 says nothing about whether
		   late marks are wanted, and switching off marking somebody set on the
		   desk is a change nobody asked for here. */
		if (doc.late_entry_grace_period > 0) doc.enable_late_entry_marking = 1;
		if (doc.early_exit_grace_period > 0) doc.enable_early_exit_marking = 1;
	}
	return doc;
}
