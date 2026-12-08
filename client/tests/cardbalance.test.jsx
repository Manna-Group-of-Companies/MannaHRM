import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import Approvals from "@/features/approvals/Approvals";
import { forgetBalances } from "@/api/cardbalance";
import { store, set, resetStore, getState } from "@/store";
import { loadedState } from "./fixture";

/* ---------------------------------------------------------------------------
   The Balance on a leave approval card (1 December 2026).

   hrms leaves a draft's own `leave_balance` at 0, so every Open card read
   "Balance 0" — ABHISHEK PA's with a day of Casual Leave left. The card asks
   the site instead, and an unpaid day shows the Casual Leave that was left.
   --------------------------------------------------------------------------- */

const asked = [];
let answer; // what get_leave_balance_on says, per test

vi.mock("@/api/client", async (importOriginal) => ({
	...(await importOriginal()),
	api: (path, params) => {
		if (!path.includes("get_leave_balance_on")) return Promise.resolve({});
		asked.push(params);
		return answer(params);
	},
}));

vi.mock("@/api/load", async (importOriginal) => ({
	...(await importOriginal()),
	load: () => Promise.resolve(),
}));

const CL = { name: "HR-LAP-2026-00076", employee: "HR-EMP-00519", employee_name: "ABHISHEK PA",
	leave_type: "Casual Leave", from_date: "2026-12-04", to_date: "2026-12-04",
	total_leave_days: 1, leave_balance: 0, status: "Open", description: "Fleet app DLV-2026-00845: friend marriage" };
const UNPAID = { ...CL, name: "HR-LAP-2026-00077", leave_type: "Leave Without Pay", from_date: "2026-12-05", to_date: "2026-12-05" };

const balanceCell = (view, name) => {
	const card = [...view.container.querySelectorAll(".reqhead")].find((h) => h.textContent.includes(name)).nextElementSibling;
	return card.querySelector(".pa").children[5].textContent.trim();
};

async function draw(rows) {
	set({ section: "dashboard", apptab: "leave", approvals: { ...getState().approvals, leave: rows } });
	let view;
	await act(async () => { view = render(<Provider store={store}><Approvals /></Provider>); });
	return view;
}

beforeEach(() => {
	asked.length = 0;
	answer = () => Promise.resolve({ message: { leave_balance: 1, leave_balance_for_consumption: 1 } });
	forgetBalances();
	resetStore();
	set(loadedState());
	set({ user: "hr@mannarubber.com" });
});

describe("the Balance on a leave approval card", () => {
	it("shows_the_sites_balance_marked_CL_not_the_zero_hrms_leaves_on_a_draft", async () => {
		const view = await draw([CL]);
		expect(balanceCell(view, CL.name)).toBe("1 CL");
		expect(asked[0]).toMatchObject({ employee: "HR-EMP-00519", leave_type: "Casual Leave", date: "2026-12-04", for_consumption: 1 });
	});

	it("shows_the_casual_leave_left_as_a_plain_number_on_a_leave_without_pay_card", async () => {
		const view = await draw([UNPAID]);
		expect(balanceCell(view, UNPAID.name)).toBe("1");
		expect(asked[0].leave_type).toBe("Casual Leave");
	});

	it("marks_only_casual_leave_CL_and_leaves_another_types_number_plain", async () => {
		const view = await draw([{ ...CL, name: "HR-LAP-2026-00090", leave_type: "Sick Leave" }]);
		expect(balanceCell(view, "HR-LAP-2026-00090")).toBe("1");
		expect(asked[0].leave_type).toBe("Sick Leave");
	});

	it("draws_a_dash_rather_than_a_zero_when_the_site_will_not_say", async () => {
		answer = () => Promise.reject(new Error("Not permitted"));
		const view = await draw([CL]);
		expect(balanceCell(view, CL.name)).toBe("—");
	});
});
