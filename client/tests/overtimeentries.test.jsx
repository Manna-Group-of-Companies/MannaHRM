import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Provider } from "react-redux";

import * as client from "@/api/client";
import OvertimeEntries from "@/features/attendance/OvertimeEntries";
import { set, store } from "@/store";
import { loadedState } from "./fixture";

/* Overtime Entries: pages, and the filters (HR, 31 December 2026). */

const person = (name, employee_name, company, department) => ({ name, employee_name, company, department, status: "Active", employee_number: name });
const people = [
	person("E1", "Albin", "Manna Rubber", "Production - MR"),
	person("E2", "Siju", "Manna Treads", "Production - MT"),
	person("E3", "Priya", "Manna Rubber", "Accounts - MR"),
];
const ot = Array.from({ length: 24 }, (_, i) => {
	const e = people[i % 3];
	const n = String(i + 1).padStart(2, "0");
	return { name: `OT${n}`, employee: e.name, employee_name: e.employee_name, company: e.company, ot_date: `2026-12-${n}`, hours: 1, status: "Approved" };
});

describe("Overtime Entries", () => {
	beforeEach(() => {
		set({ ...loadedState(), company: "", employees: people, byName: Object.fromEntries(people.map((e) => [e.name, e])) });
		vi.spyOn(client, "listAll").mockResolvedValue(ot);
	});
	afterEach(() => vi.restoreAllMocks());
	const ids = (v) => [...v.container.querySelectorAll('tbody td[data-label="ID"]')].map((t) => t.textContent);
	const draw = async () => { let v; await act(async () => { v = render(<Provider store={store}><OvertimeEntries /></Provider>); }); return v; };

	it("shows_ten_to_a_page_latest_day_first", async () => {
		const v = await draw();
		expect(ids(v)).toHaveLength(10);
		expect(ids(v)[0]).toBe("OT24");
		fireEvent.click(v.getByLabelText("Next page"));
		expect(ids(v)[0]).toBe("OT14");
	});

	it("a_department_keeps_its_people_in_every_company_and_starts_at_the_first_page", async () => {
		const v = await draw();
		fireEvent.click(v.getByLabelText("Next page"));
		const box = v.getByLabelText("Department");
		expect([...box.options].map((o) => o.textContent)).toEqual(["All departments", "Accounts", "Production"]);
		fireEvent.change(box, { target: { value: box.options[2].value } });
		expect(v.container.textContent).toContain("16 of 24 records");
		expect(v.container.textContent).toContain("Showing 1 to 10 of 16 entries");
		fireEvent.change(v.getByLabelText("Company"), { target: { value: "Manna Treads" } });
		expect(v.container.textContent).toContain("8 of 24 records");
	});

	it("shows_only_the_company_picked_in_the_top_bar", async () => {
		set({ company: "Manna Treads" });
		const v = await draw();
		expect(ids(v)).toHaveLength(8);
		expect(v.queryByLabelText("Company")).toBeNull();
	});
});
