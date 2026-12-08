import { describe, expect, it } from "vitest";

import { decidable, mayDecide, rowCompany, scopeFrom, whyNotDecide } from "@/lib/correctionscope";

/* HR, 30 November 2026: a correction raised on the phone goes to the
   employee's company. Group HR decides every one; a company login decides only
   its own company's; nobody decides their own. The site decides — these pin
   the dashboard's copy to manna_hr/permissions.py's `correction_scope`. */

const TREADS = "Manna Treads";
const HITECH = "Hi-Tech Rubber Industries";
const treads = { name: "HR-REG-1", employee: "E1", company: TREADS };
const hitech = { name: "HR-REG-2", employee: "E2", company: HITECH };

const group = scopeFrom({ everything: true, companies: [], reports: [], own: "" });
const treadsLogin = scopeFrom({ everything: false, companies: [TREADS], reports: [], own: "" });

describe("whose corrections a login decides", () => {
	it("group HR decides every company's correction", () => {
		expect(mayDecide(group, treads)).toBe(true);
		expect(mayDecide(group, hitech)).toBe(true);
	});

	it("a company login decides its own company's correction", () => {
		expect(mayDecide(treadsLogin, treads)).toBe(true);
	});

	it("a company login does not decide another company's correction, and is told whose it is", () => {
		expect(mayDecide(treadsLogin, hitech)).toBe(false);
		expect(whyNotDecide(treadsLogin, hitech)).toMatch(HITECH);
	});

	it("nobody decides their own correction, not even group HR", () => {
		const me = scopeFrom({ everything: true, companies: [], reports: [], own: "E1" });
		expect(mayDecide(me, treads)).toBe(false);
		expect(whyNotDecide(me, treads)).toMatch(/your own/);
	});

	it("a row with no company goes by its employee's company", () => {
		const bare = { name: "HR-REG-3", employee: "E1" };
		const byName = { E1: { company: TREADS } };
		expect(rowCompany(bare, byName)).toBe(TREADS);
		expect(mayDecide(treadsLogin, bare, byName)).toBe(true);
	});

	it("a login the site placed nowhere decides nothing", () => {
		const nobody = scopeFrom({ everything: false, companies: [], reports: [], own: "E9" });
		expect(decidable(nobody, [treads, hitech])).toEqual([]);
	});

	it("the queue keeps only what the login decides", () => {
		expect(decidable(treadsLogin, [treads, hitech]).map((r) => r.name)).toEqual(["HR-REG-1"]);
	});

	it("with no answer from the site the queue is left as the site listed it", () => {
		expect(scopeFrom(undefined)).toBeNull();
		expect(decidable(null, [treads, hitech])).toHaveLength(2);
	});
});
