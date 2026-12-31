import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { Provider } from "react-redux";

import Report from "@/features/reports/Report";
import ReportsHub from "@/features/reports/ReportsHub";
import { LEAVE_STATUS_PICK, askText, reportFor } from "@/data/reports";
import { http } from "@/api/client";
import { store, set, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* Leave Application History shows every employee's applications — pending,
   approved and rejected (HR, 31 December 2026). It was built off the approval
   queue, which holds open applications only. */

const CO = "Manna Rubber Products";
const OTHER = "Manna Treads";
const emp = (name, employee_name, company, x = {}) => ({ name, employee_name, employee_number: "C-" + name, company, status: "Active", ...x });
const PEOPLE = [
	emp("A", "Anil", CO), emp("B", "Mary", CO, { custom_is_office: 1 }),
	emp("C", "Joseph", OTHER), emp("D", "Gone Person", CO, { status: "Left" }),
];
const lap = (name, e, status, from, x = {}) => ({ name, employee: e, employee_name: PEOPLE.find((p) => p.name === e)?.employee_name || e,
	company: CO, leave_type: "Casual Leave", from_date: from, to_date: from, total_leave_days: 1, posting_date: from, status,
	docstatus: status === "Open" ? 0 : 1, ...x });
const LEAVE = [
	lap("L1", "A", "Approved", "2026-09-01"),
	lap("L2", "B", "Open", "2026-09-10"),
	lap("L3", "C", "Rejected", "2026-09-12", { company: OTHER }),
	lap("L4", "D", "Cancelled", "2026-08-01", { docstatus: 2 }),
];

/* The site: pages as Frappe does, and remembers what it was asked. */
let site;
let asked;
const answer = (url, { params } = {}) => {
	if (!decodeURIComponent(String(url)).endsWith("/Leave Application")) return Promise.resolve({ data: { data: [], message: [] } });
	asked.push(params);
	const rows = site(params);
	return Promise.resolve({ data: { data: rows.slice(params.limit_start, params.limit_start + params.limit_page_length) } });
};

beforeEach(() => {
	resetStore();
	asked = [];
	site = () => LEAVE;
	vi.spyOn(http, "get").mockImplementation(answer);
	const s = loadedState();
	/* Only the open one is in the queue, as on the live site. */
	set({ ...s, user: "company@example.invalid", company: "", employees: PEOPLE, byName: Object.fromEntries(PEOPLE.map((e) => [e.name, e])),
		approvals: { ...s.approvals, leave: [], leaveView: [LEAVE[1]] } });
});
afterEach(() => vi.restoreAllMocks());

const draw = async (ui = <Report section="leave" id="history" />) => {
	let out;
	await act(async () => { out = render(<Provider store={store}>{ui}</Provider>); });
	return out;
};
const col = (out, head) => {
	const at = [...out.container.querySelectorAll("thead th")].map((th) => th.textContent).indexOf(head);
	return [...out.container.querySelectorAll("tbody tr")].map((tr) => tr.children[at].textContent);
};
const press = (out, name) => act(async () => { fireEvent.click(out.getByRole("button", { name })); });
const pick = (out, value) => act(async () => { fireEvent.change(out.getByLabelText("Status"), { target: { value } }); });

describe("Leave Application History", () => {
	it("shows every employee's applications, pending approved and rejected, with nothing picked", async () => {
		const out = await draw();
		expect(col(out, "Name")).toEqual(["Joseph", "Mary", "Anil", "Gone Person"]);
		expect(col(out, "Emp code")).toEqual(["C-C", "C-B", "C-A", "C-D"]);
		expect(col(out, "Status")).toEqual(["Rejected", "Pending", "Approved", "Cancelled"]);
	});

	it("draws each status in its own colour", async () => {
		const out = await draw();
		expect(new Set([...out.container.querySelectorAll("tbody .k-pill")].map((p) => p.className)).size).toBe(4);
	});

	it("narrows to the one status picked", async () => {
		const out = await draw();
		expect(LEAVE_STATUS_PICK.map((o) => o[1])).toEqual(["All", "Pending", "Approved", "Rejected", "Cancelled"]);
		for (const [value, label] of LEAVE_STATUS_PICK.slice(1)) {
			await pick(out, value);
			expect(col(out, "Status")).toEqual([label]);
			expect(askText(reportFor("leave", "history"), { status: value }, "")).toBe(`All companies · ${label}`);
		}
	});

	it("leaves whose applications come back to the site, and asks for no person company or status", async () => {
		await draw();
		expect(asked).toHaveLength(1);
		expect(asked[0].filters).toBeUndefined();
	});

	it("shows only the picked company's people", async () => {
		set({ company: OTHER });
		expect(col(await draw(), "Name")).toEqual(["Joseph"]);
	});

	it("does not stop at the first page of a long list", async () => {
		const many = Array.from({ length: 1203 }, (_, i) => lap("M" + i, "A", "Approved", "2024-01-01"));
		site = () => many;
		const out = await draw();
		expect(out.container.textContent).toContain("1203 rows");
		expect(out.container.textContent).toContain("Showing 1 to 10 of 1203 entries");
		await press(out, "121");
		expect(col(out, "Name")).toHaveLength(3);
		expect(out.container.textContent).toContain("Showing 1201 to 1203 of 1203 entries");
	});

	/* Sixty approved, newest first, and the two that are not. */
	const sixty = () => [...Array.from({ length: 60 }, (_, i) => lap("M" + i, "A", "Approved", `2026-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, "0")}`)), LEAVE[1], LEAVE[2]];

	it("shows ten to a page, and every application on exactly one page", async () => {
		site = sixty;
		const out = await draw();
		const seen = [];
		for (const n of [10, 10, 10, 10, 10, 10, 2]) {
			const here = col(out, "From");
			expect(here).toHaveLength(n);
			seen.push(...here);
			const next = out.getByLabelText("Next page");
			if (!next.disabled) await act(async () => { fireEvent.click(next); });
		}
		expect(new Set(seen).size).toBe(62);
	});

	it("goes back to the first page when the status or the page size changes", async () => {
		site = sixty;
		const out = await draw();
		await press(out, "7");
		await pick(out, "approved");
		expect(out.container.textContent).toContain("Showing 1 to 10 of 60 entries");
		await press(out, "2");
		await act(async () => { fireEvent.change(out.getByLabelText("Rows per page"), { target: { value: "50" } }); });
		expect(out.container.textContent).toContain("Showing 1 to 50 of 60 entries");
	});

	it("downloads every row, not only the page on screen", async () => {
		site = sixty;
		const made = [];
		globalThis.URL.createObjectURL = vi.fn((b) => { made.push(b); return "blob:x"; });
		globalThis.URL.revokeObjectURL = vi.fn();
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		const out = await draw();
		await act(async () => { fireEvent.click(out.getByText("Export CSV")); });
		const text = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsText(made[0]); });
		expect(text.trim().split(/\r?\n/)).toHaveLength(63);
	});

	it("reads again when it is opened, so a decision made since is on it", async () => {
		(await draw()).unmount();
		site = () => LEAVE.map((r) => (r.name === "L2" ? { ...r, status: "Approved", docstatus: 1 } : r));
		expect(col(await draw(), "Status")).toEqual(["Rejected", "Approved", "Approved", "Cancelled"]);
	});

	it("says the applications could not be read rather than that there are none", async () => {
		site = () => { throw new Error("Not permitted"); };
		const out = await draw();
		expect(out.getByRole("alert").textContent).toContain("could not be read");
		expect(out.container.textContent).not.toContain("No leave applications found");
	});

	it("offers nothing to approve or reject, for office staff or anybody", async () => {
		const out = await draw();
		const words = [...out.container.querySelectorAll("button, a, input")].map((b) => b.textContent + (b.getAttribute("aria-label") || ""));
		expect(words.filter((w) => /approve|reject|decline/i.test(w))).toEqual([]);
		expect(out.container.querySelectorAll("tbody button, tbody a, tbody input")).toHaveLength(0);
	});

	it("counts the same applications on the Reports page", async () => {
		const out = await draw(<ReportsHub />);
		const row = [...out.container.querySelectorAll("tbody tr")].find((r) => r.textContent.includes("Leave Application History"));
		expect(row.querySelector("td.num").textContent).toBe("4");
	});
});
