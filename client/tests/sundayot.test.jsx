import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";

/* Approving a Sunday's overtime where HR approves it — Attendance
   Regularization, one person's month (HR, 28 December 2026). */

const wrote = vi.hoisted(() => []);
vi.mock("@/api/client", async (real) => ({
	...(await real()),
	listAll: async () => [],
	apiCreate: async (dt, doc) => { wrote.push([dt, doc]); return { name: "HR-OT-1" }; },
}));

import Regularization from "@/features/attendance/Regularization";
import { getState, resetStore, set, store } from "@/store";
import { loadedState } from "./fixture";

/* 6 September 2026 is a Sunday. */
async function month(inT, outT, outDay = "06") {
	set(loadedState());
	const emp = getState().employees[0];
	set({
		reg: { ...getState().reg, emp: emp.name, cycle: "2026-09" },
		regMonth: { key: `${emp.name}|2026-09`, state: "ok", err: "", leave: [], ar: [], overtime: [], assignments: [],
			punches: [
				{ name: "c1", employee: emp.name, time: `2026-09-06 ${inT}:00`, log_type: "IN" },
				{ name: "c2", employee: emp.name, time: `2026-09-${outDay} ${outT}:00`, log_type: "OUT" }] },
		section: "attendance", subtab: "overview",
	});
	await act(async () => { render(<Provider store={store}><Regularization /></Provider>); });
	return emp;
}
const row = () => within(screen.getByRole("button", { name: "Time In, 06-Sep-2026" }).closest("tr"));

describe("a Sunday's overtime waits for HR's Approve", () => {
	beforeEach(() => { resetStore(); wrote.length = 0; });

	it("shows Time In to Time Out as pending, and writes nothing until Approve is pressed", async () => {
		const emp = await month("08:26", "18:00");
		expect(row().getByText("9h 34m pending")).toBeInTheDocument();
		expect(wrote).toEqual([]);
		await act(async () => { fireEvent.click(row().getByRole("button", { name: "Approve OT on 06-Sep-2026" })); });
		expect(wrote).toHaveLength(1);
		expect(wrote[0][0]).toBe("Employee Overtime");
		expect(wrote[0][1]).toMatchObject({ employee: emp.name, ot_date: "2026-09-06", status: "Approved" });
		expect(Math.round(wrote[0][1].hours * 60)).toBe(574);
	});

	it("Reject writes a decided day with no hours", async () => {
		await month("08:26", "18:00");
		await act(async () => { fireEvent.click(row().getByRole("button", { name: "Reject OT on 06-Sep-2026" })); });
		expect(wrote[0][1]).toMatchObject({ status: "Rejected", hours: 0 });
	});

	it("a trip past sixteen hours can be approved, and its day still corrected", async () => {
		await month("06:00", "23:30");
		fireEvent.click(row().getByRole("button", { name: "Time Out, 06-Sep-2026" }));
		const popup = within(screen.getByRole("dialog"));
		expect(popup.queryByText(/OT is hours, minutes and seconds/)).toBeNull();
		fireEvent.change(popup.getByLabelText("Punch Out Time"), { target: { value: "23:00" } });
		expect(popup.getByRole("button", { name: "Save" })).not.toBeDisabled();
		fireEvent.click(popup.getAllByRole("button", { name: "Close" })[0]);
		await act(async () => { fireEvent.click(row().getByRole("button", { name: "Approve OT on 06-Sep-2026" })); });
		expect(Math.round(wrote[0][1].hours * 60)).toBe(1050);
	});
});
