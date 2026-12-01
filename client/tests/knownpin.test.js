import { describe, expect, it } from "vitest";
import { knownNote, latestKnown, likelyEmployees, parseKnown } from "@/lib/knownpin";

/* Already an employee, on New on the machine (1 December 2026): HR says a
   waiting pin is somebody on file, as a comment, and the card goes. */

const THOUFEEK = { name: "HR-EMP-00541", employee_number: "HPT-119", employee_name: "THOUFEEK N", status: "Active" };

describe("the note HR's choice is saved as", () => {
	it("names the employee by record, code and name, and reads back to the same record", () => {
		const note = knownNote(THOUFEEK);
		expect(note).toBe("Already an employee: HR-EMP-00541 (HPT-119) THOUFEEK N");
		expect(parseKnown(note)).toEqual({ employee: "HR-EMP-00541", label: "(HPT-119) THOUFEEK N" });
	});

	it("reads a note the desk has wrapped in HTML", () => {
		expect(parseKnown(`<div class="ql-editor"><p>${knownNote(THOUFEEK)}</p></div>`).employee).toBe("HR-EMP-00541");
	});

	it("is taken back by a note naming nobody", () => {
		expect(parseKnown(knownNote(null))).toEqual({ employee: null, label: "" });
	});

	it("is not any other comment on the machine record", () => {
		expect(parseKnown("Checked with the supervisor")).toBeNull();
	});
});

describe("which note counts", () => {
	it("the latest wins, so Show again brings a card back", () => {
		const comments = [
			{ creation: "2026-12-01 10:00:00", content: knownNote(THOUFEEK) },
			{ creation: "2026-12-01 11:00:00", content: knownNote(null) },
		];
		expect(latestKnown(comments)).toBeNull();
		expect(latestKnown([...comments, { creation: "2026-12-01 12:00:00", content: knownNote(THOUFEEK) }]).employee)
			.toBe("HR-EMP-00541");
	});

	it("a pin with no note is still new", () => {
		expect(latestKnown([])).toBeNull();
		expect(latestKnown(undefined)).toBeNull();
	});
});

describe("whom the picker starts on", () => {
	const people = [
		THOUFEEK,
		{ name: "HR-EMP-00487", employee_name: "NILAM CHORANTH", status: "Active" },
		{ name: "HR-EMP-00309", employee_name: "KELMENT", status: "Left" },
		{ name: "HR-EMP-00533", employee_name: "GANESH ORAON", status: "Active" },
		{ name: "HR-EMP-00158", employee_name: "SULENDRA ORAON", status: "Active" },
	];

	it("the same first name, whatever the case: ThoufeeK is THOUFEEK N", () => {
		expect(likelyEmployees("ThoufeeK", people)[0].name).toBe("HR-EMP-00541");
	});

	it("a first name spelt within two letters with the same surname: Neelam Choranth is NILAM CHORANTH", () => {
		expect(likelyEmployees("Neelam Choranth", people)[0].name).toBe("HR-EMP-00487");
	});

	it("a leaver, since an old finger left on the machine is one: Kelment Tigga is KELMENT", () => {
		expect(likelyEmployees("Kelment Tigga", people)[0].name).toBe("HR-EMP-00309");
	});

	it("never on a shared surname alone: Gurmit Oraon is not GANESH ORAON", () => {
		expect(likelyEmployees("Gurmit Oraon", people)).toEqual([]);
	});

	it("nobody for a pin the machine has no name for", () => {
		expect(likelyEmployees("", people)).toEqual([]);
	});
});
