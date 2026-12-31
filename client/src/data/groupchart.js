/* ---------------------------------------------------------------------------
   The organisation chart of the Manna Group of Companies, revision 1 — HR's
   own sheet, "ORG CHART.R1.xlsx" (asked for 31 December 2026).

   **Positions, not people.** `n` is how many the position is meant to hold, so
   nothing here is read from an Employee record or counts anybody in; the
   people are on each company's own chart. A new revision is an edit to this
   file, and tests/groupchart.test.jsx holds it to the sheet's own Head count
   table, so a position lost or a number mistyped fails.

   `col` is the sheet's column. The gaps — a box the sheet joins to nothing, a
   grade with no box on it — are the sheet's, and are kept rather than guessed.
   --------------------------------------------------------------------------- */

export const CHART_TITLE = "Organisation chart — Manna Group of Companies";

/** The sheet's Head count table: grade, and how many it holds. */
export const HEAD_COUNT = [
	["CXO", 3], ["C3", 1], ["C2", 1], ["C1", 9], ["UH", 4], ["M3", 5],
	["M2", 16], ["M1", 10], ["W4", 24], ["W3", 33], ["W2", 57], ["W1", 2],
];

/** The rows, top down. MD and ED are over the graded ladder; `UNIT` is the
    band of business units between the heads and the plant heads. */
export const ROWS = ["MD", "ED", "CXO", "C3", "C2", "C1", "UNIT", "UH", "M3", "M2", "M1", "W4", "W3", "W2", "W1"];

/** The columns, left to right. A number is a gutter of that many pixels, there
    for a line to come down between two units. */
export const COLS = [
	"E", "F", "G", "H", "I", "J", 28, "L", 28, "N", "O", "P", "Q", "R", "S", 44, "U", "V", "W",
	"X", "Y", "Z", 28, "AD", 28, "AG", 28, "AI", "AJ", "AK",
];

/** The business units, each over the columns its positions are in. */
export const UNITS = [
	{ id: "pretreads", title: "Hitech Pretreads / Manna Treads", from: "F", to: "J", at: "H" },
	{ id: "treadsales", title: "Sales & Marketing (Tread)", from: "L", to: "L", at: "L" },
	{ id: "mri", title: "Manna Rubber Industries Pvt Ltd", from: "O", to: "S", at: "P" },
	{ id: "htri", title: "Hi Tech Rubber Industries", from: "U", to: "W", at: "V" },
	{ id: "mtr", title: "Manna Tyre Retreading", from: "Y", to: "Z", at: "Z" },
	{ id: "retreadsales", title: "Sales (Retreads)", from: "AD", to: "AD", at: "AD" },
	{ id: "engg", title: "Engineering Projects", from: "AI", to: "AK", at: "AJ" },
];

const P = (col, row, title, n, note) => ({ id: `${col}-${row}`, col, row, title, n, ...(note ? { note } : {}) });

export const POSITIONS = [
	P("Q", "MD", "Managing Director"),
	P("Q", "ED", "Executive Director(s)"),
	P("L", "CXO", "VP – Sales & Marketing", 1),
	P("Q", "CXO", "General Manager", 1),
	P("S", "CXO", "VP – Operations", 1),
	P("AJ", "C2", "Engg Head", 1),
	P("E", "C1", "Accounts Head", 1),
	P("G", "C1", "Auditor", 2),
	P("N", "C1", "Technical Head", 1),
	P("Q", "C1", "Operations Manager", 1),
	P("S", "C1", "HR Head", 1),
	P("X", "C1", "Purchase Head", 1),
	P("AD", "C1", "Business Vertical Head", 1),
	P("AG", "C1", "Mktg Head – Intl Business", 1),

	/* Hitech Pretreads / Manna Treads */
	P("H", "UH", "Plant Head", 1),
	P("F", "M3", "Accountant", 1),
	P("F", "M2", "Store In-charge", 1),
	P("G", "M2", "QA / QC In-charge", 1),
	P("H", "M2", "Plant Technical", 1),
	P("I", "M2", "Production Supervisor", 1),
	P("J", "M2", "Technician", 1, "Maintenance, sandblasting, die repair"),
	P("F", "M1", "Store Asst", 1),
	P("G", "M1", "Data Entry Operator", 1),
	P("I", "M1", "Shift Foreman", 2),
	P("H", "W4", "Extrusion Operator", 2, "BG, HOT, PCTR, CG"),
	P("J", "W4", "Curing Operator", 2, "Curing, sandering, packing"),
	P("F", "W3", "Drivers", 4),
	P("G", "W3", "Millman", 3),
	P("H", "W3", "Wind Up Operator", 3),
	P("I", "W3", "Sandering Operator", 3),
	P("G", "W2", "Helpers", 3),
	P("I", "W2", "Helpers", 2, "Sandering, packing"),
	P("J", "W2", "Helpers", 3, "Press – 2 nos"),
	P("H", "W1", "House Keeper", 1),

	/* Sales & Marketing (Tread) */
	P("L", "M2", "Sales Executives", 4),

	/* Manna Rubber Industries Pvt Ltd */
	P("P", "UH", "Plant Head", 1),
	P("O", "M3", "Accountant", 1),
	P("Q", "M3", "Production Head", 1),
	P("O", "M2", "QA / QC", 1),
	P("P", "M2", "Lab In-charge", 1),
	P("R", "M2", "Plant Technical", 1),
	P("Q", "M1", "Production Supervisors", 4),
	P("O", "W4", "Autoclave Operators", 2),
	P("P", "W4", "Refiner Mill Operators", 2),
	P("Q", "W4", "Cracker Mill Operators", 4),
	P("R", "W4", "Cure Press Operators", 2),
	P("S", "W4", "Grinder", 1),
	...["O", "P", "Q", "R", "S"].flatMap((c) => [P(c, "W3", "Jr. Operator", 1), P(c, "W2", "Helpers", 8)]),

	/* Hi Tech Rubber Industries */
	P("V", "UH", "Plant Head", 1),
	P("U", "M3", "Accountant", 1),
	P("V", "M1", "Production Supervisors", 2),
	P("U", "W4", "Mixer Operators", 3),
	P("V", "W4", "Mill Operators", 3),
	P("W", "W4", "Maintenance", 1, "Fork lift, chemical weighment"),
	P("U", "W2", "Helpers", 4),
	P("V", "W2", "Helpers", 4),

	/* Manna Tyre Retreading */
	P("Z", "UH", "Plant Head", 1),
	P("Y", "M3", "Accountant", 1),
	P("Z", "W4", "Line Supervisors cum Workman", 1),
	P("Y", "W3", "Drivers", 3),
	P("Z", "W3", "Workmen", 7),
	P("Z", "W2", "Helpers", 1),
	P("Z", "W1", "House Keeping", 1),

	/* Sales (Retreads) */
	P("AD", "M2", "Sales Executives", 4),

	/* Engineering Projects */
	P("AJ", "W4", "Fabricators / Technician", 1),
	P("AI", "W3", "Electrician", 1),
	P("AJ", "W3", "Welders", 2),
	P("AK", "W3", "Fitters", 2),
];

/* ---- Who reports to whom, as the sheet's lines join them ------------------ */

/** `[from, [to…], options]`. A line comes out of the bottom of `from`, runs
    across just under it (`run: "low"` — just over `to` instead) and down into
    the top of `to`. */
export const LINES = [
	["Q-MD", ["Q-ED", "N-C1", "AJ-C2"]],
	["Q-ED", ["Q-CXO"]],
	["Q-CXO", ["E-C1", "G-C1", "Q-C1", "S-C1", "X-C1", "AD-C1", "pretreads", "mri", "htri", "mtr"]],
	["L-CXO", ["treadsales"]],
	["AD-C1", ["retreadsales"]],
	["AJ-C2", ["engg"]],

	["pretreads", ["H-UH"]],
	["H-UH", ["F-M3", "G-M2", "H-M2", "I-M2", "J-M2"]],
	["H-UH", ["F-M2"], { beside: "F" }],
	["F-M2", ["F-M1"]],
	["F-M1", ["F-W3"]],
	["I-M2", ["I-M1"]],
	["I-M1", ["H-W4", "J-W4"]],
	["H-W4", ["G-W3", "H-W3"]],
	["J-W4", ["I-W3", "J-W2"]],
	["G-W3", ["G-W2"]],
	["I-W3", ["I-W2"]],

	["treadsales", ["L-M2"]],

	["mri", ["P-UH"]],
	["P-UH", ["O-M3", "Q-M3", "R-M2", "P-M2"]],
	["P-UH", ["O-M2"], { run: "low" }],
	["Q-M3", ["Q-M1"]],
	["Q-M1", ["O-W4", "P-W4", "Q-W4", "R-W4", "S-W4"], { run: "low" }],
	...["O", "P", "Q", "R", "S"].flatMap((c) => [[`${c}-W4`, [`${c}-W3`]], [`${c}-W3`, [`${c}-W2`]]]),

	["htri", ["V-UH"]],
	["V-UH", ["U-M3", "V-M1"]],
	["V-M1", ["U-W4", "V-W4", "W-W4"]],

	["mtr", ["Z-UH"]],
	["Z-UH", ["Y-M3", "Z-W4"]],
	["Z-UH", ["Y-W3"], { run: "over", row: "W4" }],
	["Z-W4", ["Z-W3"]],
	["Z-W3", ["Z-W2"]],

	["retreadsales", ["AD-M2"]],

	["engg", ["AJ-W4"]],
	["AJ-W4", ["AI-W3", "AJ-W3", "AK-W3"]],
];

/** The Accounts Head's and Technical Head's lines into the plants: the second
    line a person has, beside the Plant Head's. Drawn dashed and into the side
    of the box, because they cross the units' own lines. `side` is the side of
    the box it comes in at. */
export const FUNCTIONAL = [
	["E-C1", "F-M3", "left"], ["E-C1", "O-M3", "left"], ["E-C1", "U-M3", "left"], ["E-C1", "Y-M3", "left"],
	["N-C1", "H-M2", "right"], ["N-C1", "R-M2", "right"],
];

/** Joined side to side on the sheet. */
export const BESIDE = [["L-CXO", "Q-CXO"], ["Q-CXO", "S-CXO"], ["E-C1", "G-C1"]];
