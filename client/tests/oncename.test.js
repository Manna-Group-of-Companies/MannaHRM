import { describe, expect, it } from "vitest";
import { departmentsFor, deptIn, deptsOnce, sameDept, sameIn, titleChoices, titlesOnce } from "@/lib/oncename";
import { tableRows } from "@/lib/home";
import { inCategory } from "@/lib/plant";
import { candidates } from "@/lib/bulkshift";

const DEPTS = [
	{ name: "All Departments" },
	{ name: "Accounts - MR", company: "Manna Rubber" },
	{ name: "Accounts - MT", company: "Manna Treads" },
	{ name: "Closed - MT", company: "Manna Treads", disabled: 1 },
	{ name: "Stores - MR", company: "Manna Rubber" },
];

describe("one name shown once", () => {
	it("a department in two companies is one choice, and picks the people of both", () => {
		expect(deptsOnce(["Accounts - MT", "Accounts - MR", "Accounts - MR", "", null])).toEqual(["Accounts - MR"]);
		const people = [
			{ name: "1", employee_name: "A", status: "Active", company: "Manna Rubber", department: "Accounts - MR" },
			{ name: "2", employee_name: "B", status: "Active", company: "Manna Treads", department: "Accounts - MT" },
			{ name: "3", employee_name: "C", status: "Active", company: "Manna Treads", department: "Stores - MT" },
		];
		expect(tableRows(people, {}, { department: "Accounts - MR" }).map((e) => e.name)).toEqual(["1", "2"]);
		expect(candidates(people, { dept: "Accounts - MR" }).map((e) => e.name)).toEqual(["1", "2"]);
		expect(people.filter((e) => inCategory(e, "Accounts - MR")).map((e) => e.name)).toEqual(["1", "2"]);
	});

	it("two spellings of a job title are one, spelled as the people on it have it", () => {
		const s = { designations: [{ name: "HR Manager" }, { name: "H.R Manager" }, { name: "Cook" }], employees: [{ designation: "H.R Manager" }] };
		expect(titleChoices(s)).toEqual(["Cook", "H.R Manager"]);
		expect(titleChoices(s, "HR Manager")).toEqual(["Cook", "HR Manager"]);
		expect(sameIn("designation")("HR Manager", "H.R Manager")).toBe(true);
	});

	it("different jobs stay apart", () => {
		expect(titlesOnce(["Machine Operator", "ASST.MACHINE Operator"])).toHaveLength(2);
	});

	it("a person with no department is in no department", () => {
		expect(sameDept("", "")).toBe(false);
		expect(sameDept(null, "Accounts - MR")).toBe(false);
	});

	it("a form offers the chosen company's own department records", () => {
		expect(departmentsFor(DEPTS, "Manna Treads")).toEqual(["Accounts - MT"]);
		expect(departmentsFor(DEPTS, "")).toEqual(["Accounts - MR", "Stores - MR"]);
		expect(departmentsFor([{ name: "Quality - MR" }], "Manna Treads")).toEqual(["Quality - MR"]);
	});

	it("changing the company takes the department to that company's record, or clears it", () => {
		expect(deptIn(DEPTS, "Accounts - MR", "Manna Treads")).toBe("Accounts - MT");
		expect(deptIn(DEPTS, "Stores - MR", "Manna Treads")).toBe("");
		expect(deptIn([{ name: "Stores - MR" }], "Stores - MR", "Manna Treads")).toBe("Stores - MR");
	});
});
