import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { readFileSync } from "node:fs";

/* First: the page table imports Settings, and Settings the router. */
import { startRouter } from "@/routes/router";
import { LineChart } from "@/components/kit/charts";
import { SettingsFrame } from "@/features/settings/SettingsKit";
import { getState, resetStore, set, store } from "@/store";
import { loadedState } from "./fixture";
import { NEW_EMP_STEPS } from "@/data/employees";

/* ---------------------------------------------------------------------------
   What the check of every page at four sizes turned up on 30 December 2026,
   as far as it can be said without a layout engine. The rest is `npm run shots`.
   --------------------------------------------------------------------------- */

const css = (f) => readFileSync(`src/styles/${f}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Every element this wide, for the length of one test. */
const wide = (n) => vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(n);

beforeEach(() => resetStore());
afterEach(() => vi.restoreAllMocks());

describe("the stylesheet", () => {
	it("gives a warning and a failure their own colours, never a success's green", () => {
		const own = (k) => css("index.css").match(new RegExp(`\\.note\\.${k} \\{([^}]*)\\}`))?.[1] || "";
		expect(own("warn")).toMatch(/--part\b/);
		expect(own("bad")).toMatch(/--bad\b/);
	});

	it("never uses a palette colour without rgb() around it, which a browser drops without a word", () => {
		/* A palette entry is three numbers, so the light and dark files can fade
		   it: `--line: 227 230 234`. On its own it is not a colour. */
		const triples = new Set([...css("themes.css").matchAll(/--([\w-]+):\s*\d+ \d+ \d+\s*;/g)].map((m) => m[1]));
		expect(triples.size).toBeGreaterThan(40);
		const bare = [...css("index.css").matchAll(/(.{0,8})var\(--([\w-]+)/g)]
			.filter((m) => triples.has(m[2]) && !/rgba?\($/.test(m[1]))
			.map((m) => m[0]);
		expect(bare).toEqual([]);
	});

	it("gives a field no rule knows an edge of its own, so it does not read as words on a card", () => {
		/* The Shift card's three were bare: the reset takes the width off, and
		   the shared rule gave back only the colour. */
		const shared = css("index.css").match(/\.content :where\([^{]*select\)[^{]*\{([^}]*)\}/)?.[1] || "";
		expect(shared).toMatch(/min-height: 2\.875rem/);
		expect(shared).toMatch(/border: 1px solid rgb\(var\(--line-ctl\)\)/);
	});

	it("keeps a required field's star beside its label, though the approvals row shares its class", () => {
		expect(css("index.css").match(/\.rfield > \.k \.req \{([^}]*)\}/)?.[1]).toMatch(/display: inline;/);
	});
});

describe("a row of boxes and buttons (HR, 30 December 2026: everything in line)", () => {
	const rule = (sel) => css("index.css").match(new RegExp("(?:^|\\n)" + sel + " \\{([^}]*)\\}"))?.[1] || "";
	const field = () => css("index.css").match(/\.content :where\(input[\s\S]*?\{([^}]*)\}/)?.[1].match(/min-height: ([^;]+);/)?.[1];

	it("a button is as tall as the box beside it", () => {
		expect(field()).toBe("2.875rem");
		for (const b of ["\\.btn", "\\.embtn"]) expect(rule(b), b).toContain(`min-height: ${field()};`);
	});

	it("a touch screen never makes them shorter", () => {
		const coarse = css("index.css").match(/@media \(pointer: coarse\) \{([\s\S]*?)\n\}/)[1];
		expect(coarse).not.toMatch(/\.embtn|\.embar|\.qbar|\.iof/);
	});

	it("the profile's edit bar sticks to the page, so Save stays on screen", () => {
		expect(rule("\\.procol")).toMatch(/overflow: clip;/);
	});

	it("every step of Create Employee keeps to the same three columns", () => {
		for (const [, , groups] of NEW_EMP_STEPS) for (const [, fields] of groups) {
			let at = 0;
			for (const f of fields) {
				const w = f[5];
				if (at + w > 24) at = 0;
				// Title and First Name share one column between them.
				if (!["salutation", "first_name"].includes(f[0])) expect([at % 8, w % 8], f[1]).toEqual([0, 0]);
				at += w;
			}
		}
	});
});

describe("a chart over months", () => {
	const draw = () => render(<LineChart labels={MONTHS} series={[{ name: "Headcount", tone: "chart-1", data: MONTHS.map((_, i) => i) }]} />);
	const names = (c) => [...c.querySelectorAll("text")].map((t) => t.textContent).filter((t) => MONTHS.includes(t));

	it("is drawn at the width it is given, so its words are the size of the page's", () => {
		wide(1100);
		const { container } = draw();
		expect(container.querySelector("svg").getAttribute("viewBox")).toBe("0 0 1100 270");
		expect(names(container)).toEqual(MONTHS);
	});

	it("on a phone names every second month, and always the last", () => {
		wide(320);
		const { container } = draw();
		expect(names(container)).toEqual(["Feb", "Apr", "Jun", "Aug", "Oct", "Dec"]);
	});
});

describe("on a phone", () => {
	it("Settings brings the open page's name on screen in the strip", async () => {
		const to = vi.fn();
		Element.prototype.scrollTo = to;
		wide(300);
		vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(1800);
		/* The strip 40 from the page's left, the open name 1500 into the strip. */
		vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect() {
			return this.getAttribute("aria-current") === "page" ? { left: 1540, width: 100 } : { left: 40, width: 300 };
		});
		await act(async () => set({ ...loadedState(), user: "hr@mannarubber.com", admin: true, section: "settings", subtab: "security" }));
		render(<Provider store={store}><SettingsFrame>x</SettingsFrame></Provider>);
		expect(to).toHaveBeenCalledWith(expect.objectContaining({ left: 1400 }));
	});

	it("Back shuts the menu that was open over the page", () => {
		const stop = startRouter();
		set({ drawer: true });
		window.dispatchEvent(new PopStateEvent("popstate"));
		expect(getState().drawer).toBe(false);
		stop();
	});
});
