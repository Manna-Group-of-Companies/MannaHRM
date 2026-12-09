import { describe, expect, it } from "vitest";
import { shiftsOfCompany } from "@/lib/bulkshift";
import { shiftChoices, shiftOptions } from "@/lib/worktime";

/* Each company sees only the shifts given to it (HR, 9 December 2026). The
   company is Shift Type.custom_company, set on the live site that day for all
   40 shifts; a shift with none stays anybody's. */

const MRP = "Manna Rubber Products Private Limited";
const MT = "Manna Treads";
const SHIFTS = [
	{ name: "Manna Rubber Products Pvt.Ltd-Production12hrshift1", company: MRP },
	{ name: "Manna Rubber Products Pvt.Ltd-Production8hrshift2", company: MRP },
	{ name: "Hi-Tech Pretreads-Production shift1", company: MT },
	{ name: "Manna Treads Pvt.Ltd-Office shift", company: MT },
	{ name: "Unassigned shift", company: "" },
];
const names = (rows) => rows.map((r) => (typeof r === "string" ? r : r.name));

describe("a company's shifts", () => {
	it("are its own and the ones with no company", () => {
		expect(names(shiftsOfCompany(SHIFTS, MRP))).toEqual([
			"Manna Rubber Products Pvt.Ltd-Production12hrshift1",
			"Manna Rubber Products Pvt.Ltd-Production8hrshift2",
			"Unassigned shift",
		]);
		expect(names(shiftsOfCompany(SHIFTS, MT))).not.toContain("Manna Rubber Products Pvt.Ltd-Production12hrshift1");
	});

	it("are every shift when no company is chosen — group HR on All", () => {
		expect(shiftsOfCompany(SHIFTS, "")).toHaveLength(5);
		expect(shiftsOfCompany(null, MRP)).toEqual([]);
	});

	it("keep a shift somebody is already on, whatever its company", () => {
		expect(names(shiftsOfCompany(SHIFTS, MRP, ["Manna Treads Pvt.Ltd-Office shift"])))
			.toContain("Manna Treads Pvt.Ltd-Office shift");
	});

	it("keep bare names, which carry no company", () => {
		expect(shiftsOfCompany(["A", "B"], MRP)).toEqual(["A", "B"]);
	});
});

describe("the per-person shift picker", () => {
	const e = { name: "HR-EMP-1", company: MRP, default_shift: "Manna Treads Pvt.Ltd-Office shift" };

	it("offers the person's own company's shifts, and the one they are on now", () => {
		const { suggested, others } = shiftOptions(e, SHIFTS, [{ name: MRP, abbr: "MRPPL" }], [e]);
		const all = [...suggested, ...others];
		expect(all).toContain("Manna Rubber Products Pvt.Ltd-Production12hrshift1");
		expect(all).toContain("Manna Treads Pvt.Ltd-Office shift");
		expect(all).not.toContain("Hi-Tech Pretreads-Production shift1");
	});

	it("never falls back to another company's shifts", () => {
		const fresh = { name: "HR-EMP-2", company: MRP };
		expect(shiftChoices(fresh, SHIFTS, [], [])).not.toContain("Hi-Tech Pretreads-Production shift1");
	});
});
