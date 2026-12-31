import { beforeEach, describe, expect, it, vi } from "vitest";

import { getState, resetStore, set } from "@/store";

/* The approval queue holds an office employee's correction for the HR office's
   login alone (HR, 23 December 2026), and their leave too since 30 December —
   which a company's login still sees, apart from its queue. */
const CO = "Manna Treads";
const rows = {
	Employee: [
		{ name: "E1", employee_name: "Office One", company: CO, status: "Active", custom_is_office: 1 },
		{ name: "E2", employee_name: "Floor Two", company: CO, status: "Active", custom_is_office: 0 },
	],
	Company: [{ name: CO }],
	"Employee Attendance Regularization": ["E1", "E2"].map((e) => ({ name: "R-" + e, employee: e, company: CO, status: "Pending Approval" })),
	"Leave Application": ["E1", "E2"].map((e) => ({ name: "L-" + e, employee: e, company: CO, status: "Open" })),
};
vi.mock("@/api/client", async (importOriginal) => ({
	...(await importOriginal()),
	listAll: (dt) => Promise.resolve(rows[dt] || []),
}));
const { load } = await import("@/api/load");

const queue = async (user) => {
	set({ user });
	await load();
	return getState().approvals;
};

describe("the approval queue", () => {
	beforeEach(() => resetStore());

	it("keeps_office_staff_out_of_a_company_logins_queue_and_shows_it_their_leave", async () => {
		const q = await queue("company@example.invalid");
		expect(q.attendance.map((r) => r.name)).toEqual(["R-E2"]);
		expect(q.leave.map((r) => r.name)).toEqual(["L-E2"]);
		expect(q.leaveView.map((r) => r.name)).toEqual(["L-E1"]);
	});

	it("gives_the_HR_office_login_every_one", async () => {
		const q = await queue("hr@mannarubber.com");
		expect(q.attendance.map((r) => r.name)).toEqual(["R-E1", "R-E2"]);
		expect(q.leave.map((r) => r.name)).toEqual(["L-E1", "L-E2"]);
		expect(q.leaveView).toEqual([]);
	});
});
