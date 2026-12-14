import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";

import Regularization from "@/features/attendance/Regularization";
import ApplyLeave from "@/features/leave/ApplyLeave";
import { monthRoster, setAsideOn } from "@/lib/roster";
import { getState, patch, resetStore, set, store } from "@/store";
import { loadedState } from "./fixture";

/* ---------------------------------------------------------------------------
   JIJU KRISHNAN, 12 December 2026 (HR, 14 December 2026).

   He punched 08:01 and 13:08 on the gate machine and had a half-day leave
   approved the same afternoon. The approval made the day, so hrms set both
   punches aside overnight ("already marked"), and the server leaves a day
   made from leave as it is. The day popup said Punch In --, Punch Out --.
   HR asked to see the punches there; they are shown, and still not counted.

   And Apply Leave's calendar drew that day ½: an approved half-day leave
   reads FD there too, as on the register.
   --------------------------------------------------------------------------- */

vi.mock("@/api/client", async (importOriginal) => ({
	...(await importOriginal()),
	apiWrite: () => Promise.resolve({ ok: true }),
	apiCreate: () => Promise.resolve({ name: "X" }),
	listAll: () => Promise.resolve([]),
	getDoc: () => Promise.resolve(null),
	apiCall: () => Promise.resolve([]),
}));
vi.mock("@/api/load", async (importOriginal) => ({
	...(await importOriginal()),
	load: () => Promise.resolve(),
	loadLeaveFor: () => Promise.resolve(),
}));
vi.mock("@/api/attendance", async (importOriginal) => ({
	...(await importOriginal()),
	loadRegMonth: () => Promise.resolve(),
	loadRegGrid: () => Promise.resolve(),
}));

const ASIDE = (time) => ({ time, log_type: "", device_id: "BIO-MRP-GATE1", skip_auto_attendance: 1 });
const HALF = (iso, status = "Approved") => ({
	from_date: iso, to_date: iso, half_day: 1, half_day_date: iso, status, leave_type: "Casual Leave",
});

beforeEach(() => {
	resetStore();
	set(loadedState());
});

describe("a punch hrms set aside is shown on its day, not counted", () => {
	const base = { ym: "2026-12", today: "2026-12-14", leave: [HALF("2026-12-12")], holidays: [], corrections: [] };
	const day12 = (punches) => monthRoster({ ...base, punches }).rows.find((r) => r.iso === "2026-12-12");

	it("the punches hrms set aside are kept beside the day, and not counted on it", () => {
		const d = day12([ASIDE("2026-12-12 08:01:28"), ASIDE("2026-12-12 13:08:54")]);
		expect(d.setAside).toEqual({ inAt: "2026-12-12 08:01:28", outAt: "2026-12-12 13:08:54" });
		expect(d.inAt).toBe("");
		expect(d.outAt).toBe("");
		expect(d.workMin).toBe(0);
		expect(d.display).toBe("halfleave");
	});

	it("a side the day already has keeps its own punch: the one it replaced is not offered", () => {
		const d = day12([
			ASIDE("2026-12-12 08:01:28"),
			{ time: "2026-12-12 09:00:00", log_type: "IN", device_id: "REG-hr" },
			{ time: "2026-12-12 13:08:54", log_type: "OUT", device_id: "BIO-MRP-GATE1" },
		]);
		expect(d.setAside).toEqual({ inAt: "", outAt: "" });
		expect(d.inAt).toBe("2026-12-12 09:00:00");
	});

	it("only the empty side is offered a set-aside punch", () => {
		expect(setAsideOn([ASIDE("2026-12-12 13:08:54")], "2026-12-12", { inAt: "2026-12-12 08:01:00", outAt: "" }))
			.toEqual({ inAt: "", outAt: "" });
		expect(setAsideOn([ASIDE("2026-12-12 08:01:00"), ASIDE("2026-12-12 13:08:54")], "2026-12-12",
			{ inAt: "2026-12-12 08:01:00", outAt: "" })).toEqual({ inAt: "", outAt: "2026-12-12 13:08:54" });
	});

	it("a day with nothing set aside offers nothing", () => {
		expect(day12([]).setAside).toEqual({ inAt: "", outAt: "" });
	});
});

describe("the day popup shows the punches hrms set aside", () => {
	async function openTwelfth() {
		const emp = { ...getState().employees.find((e) => e.status === "Active"), salutation: "Mr" };
		const employees = getState().employees.map((e) => (e.name === emp.name ? emp : e));
		set({
			employees,
			byName: Object.fromEntries(employees.map((e) => [e.name, e])),
			reg: { ...getState().reg, cycle: "2026-12" },
			regGrid: { key: "2026-12", state: "ok", err: "", ar: [],
				punches: [
					{ employee: emp.name, ...ASIDE("2026-12-12 08:01:28") },
					{ employee: emp.name, ...ASIDE("2026-12-12 13:08:54") },
				],
				leave: [{ employee: emp.name, ...HALF("2026-12-12") }],
			},
		});
		await act(async () => { render(<Provider store={store}><Regularization /></Provider>); });
		const cell = screen.getByRole("button", { name: `Edit ${emp.employee_name}, 12-Dec-2026` });
		expect(cell.closest("td").getAttribute("title")).toContain("Set aside: In 08:01 · Out 13:08");
		fireEvent.click(cell);
		return within(screen.getByRole("dialog"));
	}
	const shown = (popup, label) => popup.getByText(label, { selector: ".dpshow > span" }).nextSibling.textContent;

	it("the popup shows the punches hrms set aside, and says they are set aside", async () => {
		const popup = await openTwelfth();
		expect(shown(popup, "Punch In")).toBe("08:01 (set aside)");
		expect(shown(popup, "Punch Out")).toBe("13:08 (set aside)");
		expect(shown(popup, "Total Hours")).toBe("5h 7m (set aside)");
	});

	it("the popup's own times start empty, so nothing is raised by opening it", async () => {
		const popup = await openTwelfth();
		expect(popup.getByLabelText("Punch In Time").value).toBe("");
		expect(popup.getByLabelText("Punch Out Time").value).toBe("");
		expect(popup.getByRole("button", { name: "Save" })).toBeDisabled();
	});

	it("a time typed takes Total Hours over from the set-aside punches", async () => {
		const popup = await openTwelfth();
		fireEvent.change(popup.getByLabelText("Punch In Time"), { target: { value: "08:00" } });
		fireEvent.change(popup.getByLabelText("Punch Out Time"), { target: { value: "13:00" } });
		expect(shown(popup, "Total Hours")).toBe("5h");
	});
});

describe("Apply Leave's calendar: an approved half-day leave reads FD", () => {
	const PRIYA = "HR-EMP-00002";
	const page = () => render(<Provider store={store}><ApplyLeave /></Provider>);
	const tag = (c, day) => [...c.container.querySelectorAll(".lvgrid .cell:not(.out)")]
		.find((el) => el.querySelector("i").textContent === String(day)).querySelector(".lvtag").textContent;

	it("an approved half-day leave reads FD on the calendar, one not yet approved reads ½", () => {
		set({ leaveTypes: [{ name: "Casual Leave" }] });
		patch("apply", { emp: PRIYA, month: "2026-12" });
		set({
			applyHist: [{ name: "HR-LAP-1", ...HALF("2026-12-08") }, { name: "HR-LAP-2", ...HALF("2026-12-09", "Open") }],
			applyAtt: { "2026-12-08": "Half Day" },
		});
		const c = page();
		expect(tag(c, 8)).toBe("FD");
		expect(tag(c, 9)).toBe("½");
		expect(c.container.querySelector(".lvkey").textContent).toContain("FD — half-day leave approved");
		expect(c.container.querySelector(".lvtally").textContent).toContain("FD — half-day leave approved 1");
	});
});
