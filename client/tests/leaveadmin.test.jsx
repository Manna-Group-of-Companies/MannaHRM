import { beforeEach, describe, expect, it } from "vitest";
import axios from "axios";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import Approvals from "@/features/approvals/Approvals";
import { load } from "@/api/load";
import { decidable, queueScope, whyNotDecide } from "@/lib/correctionscope";
import { store, set, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* A leave or a correction goes to the employee's company (HR, 30 November
   2026 — before that, leave was the administrator's alone). That company's
   own login decides it, and so does group HR; nobody from another company. */

const TREADS = "Manna Treads";
const HITECH = "Hi-Tech Rubber Industries";
const treadsLeave = { name: "HR-LAP-1", employee: "E1", company: TREADS, status: "Open" };
const hitechLeave = { name: "HR-LAP-2", employee: "E2", company: HITECH, status: "Open" };

beforeEach(() => resetStore());

describe("who decides, on a site that has not said", () => {
	it("a company login, reading its one company, decides only that company's requests", () => {
		const scope = queueScope(null, [{ name: TREADS }]);
		expect(decidable(scope, [treadsLeave, hitechLeave]).map((r) => r.name)).toEqual(["HR-LAP-1"]);
		expect(whyNotDecide(scope, hitechLeave)).toMatch(HITECH);
	});

	it("group HR, reading every company, decides every company's requests", () => {
		const scope = queueScope(null, [{ name: TREADS }, { name: HITECH }]);
		expect(decidable(scope, [treadsLeave, hitechLeave])).toHaveLength(2);
	});

	it("the site's own answer wins over the companies read", () => {
		const site = { everything: true, companies: new Set(), reports: new Set(), own: "" };
		expect(queueScope(site, [{ name: TREADS }])).toBe(site);
	});
});

describe("the Approvals page", () => {
	const draw = async (user, apptab = "attendance") => {
		act(() => set({ ...loadedState(), user, apptab }));
		let view;
		await act(async () => { view = render(<Provider store={store}><Approvals /></Provider>); });
		return view;
	};
	const tabNames = (view) => [...view.container.querySelectorAll('[role="tab"]')].map((b) => b.textContent.replace(/\d+$/, "").trim());

	it("shows the Leave queue to a company login, not only the administrator", async () => {
		expect(tabNames(await draw("mannatreads@gmail.com"))).toContain("Leave");
		expect(tabNames(await draw("hr@mannarubber.com"))).toContain("Leave");
	});
});

describe("the page load", () => {
	const leaveReads = () => axios.get.mock.calls.filter(([url]) => String(url).includes("Leave%20Application"));

	it("reads open leave for a company login too", async () => {
		axios.get.mockClear();
		act(() => set({ user: "hitechrubber@gmail.com" }));
		await load();
		expect(leaveReads().length).toBeGreaterThan(0);
	});
});
