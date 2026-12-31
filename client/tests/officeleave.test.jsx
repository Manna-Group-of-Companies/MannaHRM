import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, within } from "@testing-library/react";
import { Provider } from "react-redux";

import Approvals from "@/features/approvals/Approvals";
import TeamTimeOff from "@/features/leave/TeamTimeOff";
import { decideLeave } from "@/features/approvals/decideLeave";
import { officeLeaveRefusal, openLeave, splitLeave } from "@/lib/correctionscope";
import { reportInput } from "@/data/reports";
import { companyView } from "@/lib/scope";
import { pending } from "@/layout/TopBar";
import { store, set, resetStore, getState } from "@/store";
import { loadedState } from "./fixture";

/* Office staff's leave is decided by hr@mannarubber.com alone; every other
   login sees it and has nothing to press (HR, 30 December 2026). */

const sent = [];
vi.mock("@/api/client", async (importOriginal) => ({
	...(await importOriginal()),
	apiDecide: (...a) => { sent.push(a); return Promise.resolve(); },
	listAll: () => Promise.resolve([]),
}));
vi.mock("@/api/load", async (importOriginal) => ({ ...(await importOriginal()), load: () => Promise.resolve() }));

const COMPANY = "company@example.invalid";
const HR = "hr@mannarubber.com";
const CO = "Manna Rubber Products";
const OFFICE = { name: "E-OFF", employee_name: "Office Person", company: CO, status: "Active", custom_is_office: 1 };
const FLOOR = { name: "E-FLR", employee_name: "Floor Person", company: CO, status: "Active", custom_is_office: 0 };
const byName = { [OFFICE.name]: OFFICE, [FLOOR.name]: FLOOR };
const lap = (name, e) => ({ name, employee: e.name, employee_name: e.employee_name, company: CO, leave_type: "Casual Leave",
	from_date: "2026-12-29", to_date: "2026-12-29", total_leave_days: 1, status: "Open", leave_approver: COMPANY,
	creation: "2026-12-28 10:00:00", posting_date: "2026-12-28" });
const ROWS = [lap("LAP-OFF", OFFICE), lap("LAP-FLR", FLOOR)];

const signIn = (user) => set({ ...loadedState(), user, company: "", byName, employees: Object.values(byName),
	section: "dashboard", apptab: "leave", appscope: "", appq: "", lvAll: { state: "ok", rows: ROWS },
	approvals: { ...getState().approvals, attendance: [], ...splitLeave(user, ROWS, byName) } });
const draw = async (ui) => {
	let r;
	await act(async () => { r = render(<Provider store={store}>{ui}</Provider>); });
	return r.container;
};

beforeEach(() => { sent.length = 0; resetStore(); });

describe("office staff's leave on another login", () => {
	it("is_shown_on_the_Leave_tab_with_nothing_to_approve_reject_or_tick", async () => {
		signIn(COMPANY);
		const c = await draw(<Approvals />);
		const view = c.querySelector('[aria-label="Office staff leave, view only"]');
		expect(view.textContent).toContain("LAP-OFF");
		expect(view.textContent).toContain("Office Person");
		expect(view.textContent).toContain(HR);
		expect(view.querySelectorAll("button, input")).toHaveLength(0);
		/* The company's own queue goes on as before, and is all that is counted. */
		expect(c.querySelectorAll('button[aria-label="Approve"]')).toHaveLength(1);
		expect(c.querySelector("#apptab-leave .n").textContent).toBe("1");
	});

	it("is_not_among_what_the_bell_says_is_waiting_on_it", () => {
		signIn(COMPANY);
		expect(pending(getState()).map((r) => r.id)).toEqual(["lv:LAP-FLR"]);
	});

	it("is_not_sent_even_when_something_asks_to_decide_it", async () => {
		signIn(COMPANY);
		for (const a of ["Approve", "Reject"]) {
			const res = await decideLeave(ROWS[0], a);
			expect(res.ok).toBe(false);
			expect(res.msg).toContain(HR);
		}
		expect(sent).toEqual([]);
		expect((await decideLeave(ROWS[1], "Approve")).ok).toBe(true);
	});

	it("has_no_buttons_on_Team_Time_Off_either", async () => {
		signIn(COMPANY);
		const c = await draw(<TeamTimeOff />);
		const row = (who) => [...c.querySelectorAll("tbody tr")].find((x) => x.textContent.includes(who));
		expect(row("Office Person").textContent).toContain("Waiting for HR");
		expect(within(row("Office Person")).queryByText("Approve")).toBeNull();
		expect(within(row("Floor Person")).getByText("Approve")).toBeTruthy();
		await act(async () => { row("Office Person").click(); });
		const drawer = document.querySelector(".k-drawer");
		expect(drawer.textContent).toContain(HR);
		expect(within(drawer).queryByText("Approve")).toBeNull();
	});

	it("still_counts_in_the_reports_and_under_a_picked_company", () => {
		signIn(COMPANY);
		expect(reportInput(getState(), "leave").leave.map((r) => r.name).sort()).toEqual(["LAP-FLR", "LAP-OFF"]);
		expect(openLeave(companyView(getState(), CO).approvals)).toHaveLength(2);
		expect(openLeave(companyView(getState(), "Another").approvals)).toHaveLength(0);
	});
});

describe("office staff's leave on the HR office's login", () => {
	it("is_in_the_queue_and_is_approved_there", async () => {
		signIn(HR);
		const c = await draw(<Approvals />);
		expect(c.querySelector('[aria-label="Office staff leave, view only"]')).toBeNull();
		expect(c.querySelectorAll('button[aria-label="Approve"]')).toHaveLength(2);
		expect((await decideLeave(ROWS[0], "Approve")).ok).toBe(true);
		expect(sent).toEqual([["Leave Application", "LAP-OFF", "Approved"]]);
	});
});

it("the_refusal_is_in_the_sites_own_words", () => {
	expect(readFileSync("../manna_hr/permissions.py", "utf8")).toContain(officeLeaveRefusal(COMPANY, OFFICE));
});
