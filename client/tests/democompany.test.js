import { describe, expect, it } from "vitest";
import { isDemoCompany, isHiddenCompany } from "@/data/companies";

/* The demo company is kept off every company list (18 November 2026). */
describe("the demo company", () => {
	it("is recognised by the word DEMO in its name, in any case", () => {
		expect(isDemoCompany("Hi-Tech Rubber DEMO")).toBe(true);
		expect(isDemoCompany("Demo Company")).toBe(true);
	});

	it("does not catch a real company, or a name that only contains the letters", () => {
		for (const name of ["Hi-Tech Rubber Industries", "Manna Treads", "Manna Tyre UAE", "Suriya Rubber", "Demolition Works", "", null]) {
			expect(isDemoCompany(name)).toBe(false);
		}
	});
});

/* Manna Tyre UAE is kept off them too (2 January 2027): nobody is on its books. */
describe("the companies left out of every company list", () => {
	it("are the demo company and Manna Tyre UAE", () => {
		for (const name of ["Hi-Tech Rubber DEMO", "Manna Tyre UAE", " manna tyre uae "]) expect(isHiddenCompany(name)).toBe(true);
	});

	it("are never a company somebody works for", () => {
		for (const name of ["Hi-Tech Rubber Industries", "Manna Group Headquarters", "Manna Rubber Products Private Limited",
			"Manna Treads", "Manna Tyre Retreads", "Suriya Rubber", "", null]) expect(isHiddenCompany(name)).toBe(false);
	});
});
