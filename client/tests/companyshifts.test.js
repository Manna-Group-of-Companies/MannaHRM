import { describe, expect, it } from "vitest";
import { shiftLabel, shiftsFor, shiftsOfCompany } from "@/lib/bulkshift";
import { COMPANY_SHIFTS, listedFor, pickerText } from "@/lib/companyshifts";
import { shiftLabel as rosterLabel } from "@/api/attendance";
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

/* Manna Treads sees eight shifts, by their hours (seven asked for 15 December
   2026, 08:30–17:30 on the 26th).
   The site holds fifteen for it — Hi-Tech Pretreads' old names and three pairs
   with the same hours — and HR picks a shift by when it is worked. */
describe("Manna Treads' fixed list of shifts", () => {
	const MT_SITE = [
		{ name: "Hi-Tech Pretreads-Cook shift", company: MT },
		{ name: "Manna Treads Pvt.Ltd-Office shift", company: MT },
		{ name: "Hi-Tech Pretreads-Other location", company: MT },
		{ name: "MT-Night Shift", company: MT },
		{ name: "MT-Day Shift", company: MT },
		{ name: "Hi-Tech Pretreads-Production shift2", company: MT },
		{ name: "Hi-Tech Pretreads-Production shift-12Hrs-1", company: MT },
		{ name: "Hi-Tech Pretreads-Production shift1", company: MT },
		{ name: "Hi-Tech Pretreads-Production shift4", company: MT },
		{ name: "Hi-Tech Pretreads-Office shift", company: MT },
		{ name: "Manna Treads Pvt.Ltd-Office shift2", company: MT },
		{ name: "Manna Rubber Products Pvt.Ltd-Production12hrshift1", company: MRP },
		{ name: "Unassigned shift", company: "" },
	];

	it("offers only the listed shifts that are on the site, in the list's order", () => {
		expect(names(shiftsOfCompany(MT_SITE, MT))).toEqual([
			"Hi-Tech Pretreads-Production shift1",
			"Hi-Tech Pretreads-Office shift",
			"Hi-Tech Pretreads-Production shift-12Hrs-1",
			"Hi-Tech Pretreads-Production shift2",
			"MT-Night Shift",
			"Manna Treads Pvt.Ltd-Office shift",
		]);
	});

	it("does not offer a listed shift the site has not got yet", () => {
		expect(names(shiftsOfCompany(MT_SITE, MT))).not.toContain("Hi-Tech Pretreads-Production shift6");
		expect(listedFor(MT)).toContain("Hi-Tech Pretreads-Production shift6");
	});

	it("offers the second of two shifts with the same hours to nobody new", () => {
		const offered = names(shiftsOfCompany(MT_SITE, MT));
		expect(offered).not.toContain("MT-Day Shift");
		expect(offered).not.toContain("Hi-Tech Pretreads-Other location");
		expect(offered).not.toContain("Manna Treads Pvt.Ltd-Office shift2");
		expect(offered).not.toContain("Unassigned shift");
	});

	it("still offers somebody the unlisted shift they are on now", () => {
		expect(names(shiftsOfCompany(MT_SITE, MT, ["Hi-Tech Pretreads-Cook shift"])))
			.toContain("Hi-Tech Pretreads-Cook shift");
	});

	it("leaves every other company's shifts as they were", () => {
		expect(names(shiftsOfCompany(MT_SITE, MRP))).toEqual([
			"Manna Rubber Products Pvt.Ltd-Production12hrshift1",
			"Unassigned shift",
		]);
		expect(listedFor(MRP)).toBeNull();
	});

	it("gives a Manna Treads person the list itself as their suggestions", () => {
		const e = { name: "HR-EMP-00006", company: MT, default_shift: "Hi-Tech Pretreads-Production shift1" };
		const { suggested, others } = shiftOptions(e, MT_SITE, [{ name: MT, abbr: "MT" }], [e]);
		expect(suggested).toEqual(names(shiftsOfCompany(MT_SITE, MT)));
		expect(others).toEqual([]);
	});

	it("names a listed shift by its hours, and any other shift as before", () => {
		expect(shiftLabel("Hi-Tech Pretreads-Production shift2", {})).toBe("05:00 PM – 01:00 AM");
		expect(pickerText("Hi-Tech Pretreads-Office shift")).toBe("08:30 AM – 05:30 PM");
		expect(pickerText("Manna Treads Pvt.Ltd-Office shift")).toBe("09:30 AM – 06:30 PM");
		expect(rosterLabel("MT-Night Shift", { "MT-Night Shift": { start_time: "20:30:00", end_time: "8:30:00" } }))
			.toBe("08:30 PM – 08:30 AM");
		expect(rosterLabel("MT-Day Shift", { "MT-Day Shift": { start_time: "8:30:00", end_time: "20:30:00" } }))
			.toBe("MT-Day Shift (08:30-20:30)");
		expect(pickerText("Manna Rubber Products Pvt.Ltd-Production12hrshift1"))
			.toBe("Manna Rubber Products Pvt.Ltd-Production12hrshift1");
	});

	it("gives every listed shift its own hours", () => {
		const rows = COMPANY_SHIFTS[MT];
		expect(rows).toHaveLength(8);
		expect(new Set(rows.map((r) => r.hours)).size).toBe(8);
		expect(new Set(rows.map((r) => r.shift)).size).toBe(8);
	});

	it("holds people from Manna Treads and another company to shifts both may have", () => {
		const picked = [{ company: MT }, { company: MRP }];
		expect(names(shiftsFor(MT_SITE, picked))).toEqual([]);
		expect(names(shiftsFor(MT_SITE, [{ company: MT }]))[0]).toBe("Hi-Tech Pretreads-Production shift1");
	});
});
