import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";

import Regularization from "@/features/attendance/Regularization";
import { store, set, resetStore, getState } from "@/store";
import { loadedState } from "./fixture";
import { PLANT, PLANT_HELPERS, categoryLabel, inCategory, onPlant } from "@/lib/plant";

/* Plant on the Attendance page (asked for 15 December 2026): Manna Treads'
   plant helpers, named by HR, and nobody from any other company or place. */

vi.mock("@/api/attendance", async (importOriginal) => ({
	...(await importOriginal()),
	loadRegGrid: () => Promise.resolve(),
	loadRegMonth: () => Promise.resolve(),
	loadShiftWindows: () => Promise.resolve(),
}));
vi.mock("@/api/load", async (importOriginal) => ({ ...(await importOriginal()), load: () => Promise.resolve() }));

const MT = "Manna Treads";
const person = (name, employee_name, company, department) => ({
	name, employee_name, employee_number: name, company, department, status: "Active", designation: "",
});
const PAUL = person("HR-EMP-00006", "PAUL T A", MT, "Production - MT");
const LOPSA = person("HR-EMP-00013", "LOPSA SOREN", MT, "Production - MT");
const OFFICE = person("HR-EMP-00021", "JINEESH K M", MT, "Production - MT");
const ELSEWHERE = person("HR-EMP-00008", "SOMEBODY ELSE", "Hi-Tech Rubber Industries", "Production - HRI");

describe("who is on the plant", () => {
	it("is a Manna Treads person HR named", () => {
		expect(onPlant(PAUL)).toBe(true);
		expect(onPlant(OFFICE)).toBe(false);
	});

	it("is never somebody in another company, whatever their ID", () => {
		expect(PLANT_HELPERS).toContain(ELSEWHERE.name);
		expect(onPlant(ELSEWHERE)).toBe(false);
	});

	/* The company box is what keeps companies apart; a department is offered
	   once for all of them (30 December 2026). */
	it("takes a department by its name, in whichever company", () => {
		expect(inCategory(OFFICE, "Production - MT")).toBe(true);
		expect(inCategory(ELSEWHERE, "Production - MT")).toBe(true);
		expect(inCategory(ELSEWHERE, "Accounts - MT")).toBe(false);
		expect(inCategory(ELSEWHERE, "")).toBe(true);
	});

	it("names nobody twice", () => {
		expect(new Set(PLANT_HELPERS).size).toBe(PLANT_HELPERS.length);
	});

	it("reads as Plant wherever the choice is said", () => {
		expect(categoryLabel(PLANT)).toBe("Plant");
		expect(categoryLabel("Production - MT", (d) => d.replace(/ - MT$/, ""))).toBe("Production");
	});
});

describe("Plant on the Attendance page", () => {
	beforeEach(() => resetStore());

	function setup(company = "") {
		set(loadedState());
		const ym = "2026-12";
		set({
			company,
			employees: [PAUL, LOPSA, OFFICE, ELSEWHERE],
			section: "attendance", subtab: "overview",
			reg: { ...getState().reg, emp: "", q: "", cat: "", cycle: ym },
			regGrid: { key: ym, state: "ok", err: "", leave: [], ar: [], punches: [] },
		});
	}

	const drawn = (container) => [...container.querySelectorAll("table.rgrid tbody tr")]
		.map((tr) => tr.textContent);

	it("draws only the plant helpers once Plant is chosen", async () => {
		setup();
		const { container } = await act(async () => render(<Provider store={store}><Regularization /></Provider>));
		await act(async () => {
			fireEvent.change(screen.getByLabelText("Select categories"), { target: { value: PLANT } });
		});
		const rows = drawn(container).join("\n");
		expect(rows).toContain("PAUL T A");
		expect(rows).toContain("LOPSA SOREN");
		expect(rows).not.toContain("JINEESH K M");
		expect(rows).not.toContain("SOMEBODY ELSE");
	});

	it("is offered only where a plant helper is in view", async () => {
		setup("Hi-Tech Rubber Industries");
		await act(async () => render(<Provider store={store}><Regularization /></Provider>));
		const box = screen.getByLabelText("Select categories");
		expect([...box.options].map((o) => o.textContent)).not.toContain("Plant");
	});

	it("is the first choice after Select Categories for Manna Treads", async () => {
		setup(MT);
		await act(async () => render(<Provider store={store}><Regularization /></Provider>));
		const box = screen.getByLabelText("Select categories");
		expect([...box.options].map((o) => o.textContent).slice(0, 2)).toEqual(["Select Categories", "Plant"]);
	});
});
