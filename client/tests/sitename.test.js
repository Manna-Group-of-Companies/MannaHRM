import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@babel/parser";
import { plainName } from "@/lib/sitename";

/* ---------------------------------------------------------------------------
   HR works on this dashboard and never on the site's own screens, so nothing
   here names them or leads to them (30 December 2026, asked for by IT).
   --------------------------------------------------------------------------- */

const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
	e.isDirectory() ? files(join(d, e.name)) : /\.jsx?$/.test(e.name) ? [join(d, e.name)] : [])
	/* Generated from the site's own doctypes; its descriptions are not drawn. */
	.filter((f) => !/data[\\/]schema\.js$/.test(f));

/** Every string and every run of JSX text in a file, comments left out. */
function said(file) {
	const out = [];
	const see = (n) => {
		if (!n || typeof n !== "object") return;
		if (Array.isArray(n)) return n.forEach(see);
		if (n.type === "StringLiteral" || n.type === "JSXText") out.push(n.value);
		if (n.type === "TemplateElement") out.push(n.value.cooked);
		for (const k in n) if (!/^(loc|leadingComments|trailingComments|innerComments|extra)$/.test(k)) see(n[k]);
	};
	see(parse(readFileSync(file, "utf8"), { sourceType: "module", plugins: ["jsx"] }).program);
	return out;
}

describe("what stands behind the dashboard", () => {
	it("is named by no word on any screen", () => {
		const named = files("src").flatMap((f) => said(f)
			.filter((t) => /ERPNext/i.test(t) || /\bFrappe\b/.test(t.replace(/X-Frappe-[\w-]+/g, "")))
			.map((t) => `${f}: ${t.trim().slice(0, 80)}`));
		expect(named).toEqual([]);
	});

	it("is opened by no link: only the shared control, which is switched off, may hold its address", () => {
		const ways = files("src").filter((f) => !/lib[\\/]desk\.js$/.test(f)).flatMap((f) => {
			const src = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
			return [...src.matchAll(/<a\b[^>]*href=\{[^}]*(?:desk(?:Url|New|NewWith|Import|Customize)\(|\/app\/)|window\.open\([^)]*\/app\//g)].map((m) => `${f}: ${m[0].slice(0, 80)}`);
		});
		expect(ways).toEqual([]);
		expect(readFileSync("src/components/ui.jsx", "utf8")).toMatch(/export const DESK_HIDDEN = true;/);
	});

	it("is taken out of what the server says, and the rest of the sentence is left alone", () => {
		expect(plainName("ERPNext's Leave Application needs an approver")).toBe("The site's Leave Application needs an approver");
		expect(plainName("Not allowed in Frappe HR")).toBe("Not allowed in the site");
		expect(plainName("frappe.exceptions.ValidationError: To Date is before From Date")).toBe("ValidationError: To Date is before From Date");
		expect(plainName("Emp Code 1041 is already used")).toBe("Emp Code 1041 is already used");
	});
});
