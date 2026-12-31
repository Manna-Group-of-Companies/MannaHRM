import { beforeEach, describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import { BESIDE, FUNCTIONAL, HEAD_COUNT, LINES, POSITIONS, UNITS } from "@/data/groupchart";
import { gradeTotal, headCountTotal, layout } from "@/lib/groupchart";
import HierarchyChart from "@/features/employees/HierarchyChart";
import { store, set, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* Employees → Org Chart: HR's sheet, ORG CHART.R1.xlsx. */

describe("the chart is the sheet's", () => {
	it("every grade's positions add up to the sheet's head count, but C3, which has no box on it", () => {
		for (const [grade, pax] of HEAD_COUNT) {
			expect([grade, gradeTotal(grade)]).toEqual([grade, grade === "C3" ? 0 : pax]);
		}
		expect(headCountTotal()).toBe(165);
	});

	it("every line joins two boxes that are on the chart", () => {
		const ids = new Set([...POSITIONS, ...UNITS].map((b) => b.id));
		expect(ids.size).toBe(POSITIONS.length + UNITS.length);
		const ends = [...LINES.flatMap(([a, b]) => [a, ...b]), ...FUNCTIONAL.flatMap(([a, b]) => [a, b]), ...BESIDE.flat()];
		expect(ends.filter((id) => !ids.has(id))).toEqual([]);
	});

	it("only the boxes the sheet leaves unjoined have no line", () => {
		const joined = new Set([...LINES.flatMap(([a, b]) => [a, ...b]), ...FUNCTIONAL.flatMap(([a, b]) => [a, b]), ...BESIDE.flat()]);
		expect([...POSITIONS, ...UNITS].filter((b) => !joined.has(b.id)).map((b) => b.id).sort())
			.toEqual(["AG-C1", "G-M1", "H-W1", "U-W2", "V-W2", "Z-W1"]);
	});

	it("no box lies on another, and all of them are inside the chart", () => {
		const { boxes, units, w, h } = layout();
		const all = [...boxes, ...units];
		for (const a of all) {
			expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= w && a.y + a.h <= h).toBe(true);
			for (const b of all) {
				if (a === b) continue;
				expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${a.id} on ${b.id}`).toBe(false);
			}
		}
	});

	it("no line runs through a box it does not join", () => {
		const { boxes, units, lines } = layout();
		const hits = [];
		for (const l of lines) {
			let x = 0;
			let y = 0;
			for (const [, op, args] of l.d.matchAll(/([MVH]) ([\d. ]+)/g)) {
				const v = args.trim().split(" ").map(Number);
				const [nx, ny] = op === "M" ? v : op === "V" ? [x, v[0]] : [v[0], y];
				if (op !== "M") {
					for (const b of [...boxes, ...units]) {
						if (b.id === l.from || b.id === l.to) continue;
						if (Math.min(x, nx) < b.x + b.w && Math.max(x, nx) > b.x && Math.min(y, ny) < b.y + b.h && Math.max(y, ny) > b.y) hits.push(`${l.id} through ${b.id}`);
					}
				}
				x = nx;
				y = ny;
			}
		}
		expect(hits).toEqual([]);
	});
});

describe("the page", () => {
	beforeEach(() => {
		resetStore();
		act(() => set({
			...loadedState(),
			companies: [{ name: "Manna Group Headquarters" }, { name: "Manna Treads" }],
			employees: [{ name: "E1", employee_name: "Ravi", employee_number: "MT-900", company: "Manna Treads", status: "Active" }],
		}));
	});

	it("draws every position and unit, and still opens each company's own chart", () => {
		const view = render(<Provider store={store}><HierarchyChart /></Provider>);
		expect(view.container.querySelectorAll(".gcbox")).toHaveLength(POSITIONS.length);
		expect(view.container.querySelectorAll(".gcunit")).toHaveLength(UNITS.length);
		const co = [...view.container.querySelectorAll(".gccos button")].find((b) => b.textContent.startsWith("Manna Treads"));
		expect(co.textContent).toBe("Manna Treads1");
		act(() => co.click());
		expect(store.getState().app?.hcCompany ?? store.getState().hcCompany).toBe("Manna Treads");
	});
});
