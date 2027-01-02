import { describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import EmployeeCard from "@/components/EmployeeCard";
import EmployeeMaster from "@/features/employees/EmployeeMaster";
import EmployeeProfile from "@/features/employees/EmployeeProfile";
import { store, set, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* Employee Master's cards show the Manager tag and who a person reports to
   (asked for by HR, 18 November 2026). */

const person = (over) => ({
	name: "E1", employee_name: "Asha Nair", employee_number: "MR001", status: "Active",
	designation: "Accountant", department: "Accounts - MR", ...over,
});

describe("a card on Employee Master", () => {
	it("carries a Manager tag for somebody tagged as one, on a gold card", () => {
		// Gold card, 26 November 2026.
		const v = render(<EmployeeCard e={person({ custom_is_manager: 1 })} onOpen={() => {}} />);
		expect(v.container.querySelector(".emgr").textContent).toBe("★ Manager");
		expect(v.container.querySelector(".ecard").classList.contains("ecard-mgr")).toBe(true);
	});

	it("says Sales Manager for a sales manager, and Manager for every other manager", () => {
		const tag = (designation, over = { custom_is_manager: 1 }) => {
			const v = render(<EmployeeCard e={person({ designation, ...over })} onOpen={() => {}} />);
			const said = v.container.querySelector(".emgr")?.textContent ?? null;
			v.unmount();
			return said;
		};
		expect(tag("Sales Manager")).toBe("★ Sales Manager");
		expect(tag("SALES MANAGER ")).toBe("★ Sales Manager");
		for (const d of ["Production Manager", "Territory Manager", "Sales Officer", "", null]) expect(tag(d)).toBe("★ Manager");
		// The designation alone is not the tick.
		expect(tag("Sales Manager", { custom_is_manager: 0 })).toBeNull();
	});

	it("has no tag for everybody else, whether the field is 0, empty or absent on the site", () => {
		for (const over of [{ custom_is_manager: 0 }, { custom_is_manager: "" }, {}]) {
			const v = render(<EmployeeCard e={person(over)} onOpen={() => {}} />);
			expect(v.container.querySelector(".emgr")).toBeNull();
			expect(v.container.querySelector(".ecard-mgr")).toBeNull();
			v.unmount();
		}
	});

	it("carries an Office tag for somebody tagged as office, and none otherwise", () => {
		const v = render(<EmployeeCard e={person({ custom_is_office: 1 })} onOpen={() => {}} />);
		expect(v.container.querySelector(".k-office").textContent).toBe("Office");
		v.unmount();
		expect(render(<EmployeeCard e={person()} onOpen={() => {}} />).container.querySelector(".k-office")).toBeNull();
	});

	it("carries a Head Office tag beside the Office one, each on its own", () => {
		const tags = (over) => {
			const v = render(<EmployeeCard e={person(over)} onOpen={() => {}} />);
			const said = [...v.container.querySelectorAll(".k-office")].map((b) => b.textContent);
			v.unmount();
			return said;
		};
		expect(tags({ custom_is_head_office: 1 })).toEqual(["Head Office"]);
		expect(tags({ custom_is_office: 1, custom_is_head_office: 1 })).toEqual(["Office", "Head Office"]);
		expect(tags({ custom_is_head_office: 0 })).toEqual([]);
	});

	it("says who the person reports to", () => {
		const v = render(<EmployeeCard e={person({ reports_to: "E9" })} boss={{ name: "E9", employee_name: "Biju Varghese" }} onOpen={() => {}} />);
		expect(v.container.textContent).toContain("Reports to Biju Varghese");
	});

	it("says nothing is set, as a dash, when they have no manager", () => {
		const v = render(<EmployeeCard e={person()} onOpen={() => {}} />);
		const line = [...v.container.querySelectorAll(".eline")].find((l) => l.getAttribute("title")?.includes("Reporting Manager"));
		expect(line.classList.contains("off")).toBe(true);
		expect(line.textContent).toBe("-");
	});

	it("shows neither for somebody who is not active, whose details stay hidden", () => {
		const v = render(<EmployeeCard e={person({ status: "Left", custom_is_manager: 1, reports_to: "E9" })}
			boss={{ name: "E9", employee_name: "Biju" }} onOpen={() => {}} />);
		expect(v.container.querySelector(".emgr")).toBeNull();
		expect(v.container.querySelector(".ecard-mgr")).toBeNull();
		expect(v.container.textContent).not.toContain("Reports to");
	});
});

/* Asked for 2 January 2027: a sales manager's gold tag says so, everywhere it
   is drawn. */
describe("a sales manager's tag off the card", () => {
	const seat = () => {
		resetStore();
		const st = loadedState();
		const employees = st.employees.map((e, i) => (i < 2 ? { ...e, status: "Active", custom_is_manager: 1, designation: i ? "Production Manager" : "Sales Manager" } : e));
		set({ ...st, employees, byName: Object.fromEntries(employees.map((e) => [e.name, e])) });
		return employees;
	};

	it("says Sales Manager on their row of Employee Master, and Manager on the next one's", async () => {
		const [sales, other] = seat();
		const v = render(<Provider store={store}><EmployeeMaster /></Provider>);
		await act(async () => {});
		const tag = (e) => v.container.querySelector(`tbody [data-emp="${e.name}"] .k-mgr`).textContent;
		expect([tag(sales), tag(other)]).toEqual(["★ Sales Manager", "★ Manager"]);
	});

	it("says Sales Manager at the head of their profile, and Manager on anybody else's", () => {
		for (const [e, said] of seat().slice(0, 2).map((p, i) => [p, i ? "★ Manager" : "★ Sales Manager"])) {
			set({ empSel: e.name, empDoc: { [e.name]: { ...e, doctype: "Employee", docstatus: 0 } }, proftab: "about" });
			const v = render(<Provider store={store}><EmployeeProfile /></Provider>);
			expect(v.container.querySelector(".prohead .k-mgr").textContent).toBe(said);
			v.unmount();
		}
	});
});
