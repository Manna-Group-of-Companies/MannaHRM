import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import fs from "node:fs";
import path from "node:path";

import Regularization from "@/features/attendance/Regularization";
import { saveDayEdit } from "@/api/punchedit";
import { editPlan, outDayFor, spanMinutes } from "@/lib/punchedit";
import { CORRECTION_REASONS, PICK_REASON, correctionReason } from "@/lib/correctionreasons";
import { getState, resetStore, set, store } from "@/store";
import { loadedState } from "./fixture";

/* ---------------------------------------------------------------------------
   Attendance Regularization's day popup as Factor HR's regularization form
   (asked for 4 December 2026, with a screenshot of theirs): Punch In / Punch
   Out / Roster Shift on top, Punch In Date and Time, Punch Out Date and Time,
   Reason, Remarks, Attachment — and a Punch Out Date that works itself out
   when the punch-out is the next morning.
   --------------------------------------------------------------------------- */

const REG = "Employee Attendance Regularization";
const calls = { wrote: [], made: [], uploaded: [] };
let lists;
let upload;

vi.mock("@/api/client", async (importOriginal) => ({
	...(await importOriginal()),
	apiWrite: (...a) => { calls.wrote.push(a); return Promise.resolve({ ok: true }); },
	apiCreate: (...a) => { calls.made.push(a); return Promise.resolve({ name: "HR-REG-2026-00009" }); },
	apiUpload: (...a) => { calls.uploaded.push(a); return upload(...a); },
	listAll: (label) => Promise.resolve(lists(label)),
	apiCall: () => Promise.resolve({}),
}));
vi.mock("@/api/load", async (importOriginal) => ({ ...(await importOriginal()), load: () => Promise.resolve() }));
vi.mock("@/api/attendance", async (importOriginal) => ({
	...(await importOriginal()),
	loadRegMonth: () => Promise.resolve(),
	loadRegGrid: () => Promise.resolve(),
}));

/* The shifts the rule has to tell apart. Manna Tyre Retreads' production shift
   is twenty-four hours, 09:00 to 08:59 (lib/direction.js). */
const GENERAL = { start_time: "8:30:00", end_time: "17:30:00" };
const NIGHT = { start_time: "20:30:00", end_time: "8:30:00" };
const H24 = { start_time: "9:00:00", end_time: "8:59:00" };

beforeEach(() => {
	calls.wrote = [];
	calls.made = [];
	calls.uploaded = [];
	lists = () => [];
	upload = () => Promise.resolve({ name: "FILE-1" });
	resetStore();
});

describe("the Punch Out Date works itself out, as on Factor HR", () => {
	it("an out at or before the in is the next morning", () => {
		expect(outDayFor("2026-12-01", "20:00", "06:00", null)).toBe("2026-12-02");
		expect(outDayFor("2026-12-01", "08:00", "08:00", null)).toBe("2026-12-02");
		expect(spanMinutes("2026-12-01", "20:00", "2026-12-02", "06:00")).toBe(600);
	});

	it("a day shift that ends after it began stays on the day", () => {
		expect(outDayFor("2026-12-01", "08:30", "17:30", GENERAL)).toBe("2026-12-01");
		expect(outDayFor("2026-12-01", "08:30", "17:30", null)).toBe("2026-12-01");
	});

	it("a 24-hour shift's morning out is the next day, though it is after the in on the clock", () => {
		expect(outDayFor("2026-12-01", "09:00", "09:10", H24)).toBe("2026-12-02");
		expect(spanMinutes("2026-12-01", "09:00", "2026-12-02", "09:10")).toBe(24 * 60 + 10);
	});

	it("a 24-hour worker who leaves in the afternoon left the same day", () => {
		expect(outDayFor("2026-12-01", "09:00", "17:00", H24)).toBe("2026-12-01");
	});

	it("a night worker in for a morning's work leaves the same day", () => {
		expect(outDayFor("2026-12-01", "08:00", "11:00", NIGHT)).toBe("2026-12-01");
	});

	it("a night shift's punch-out with no punch-in is the next morning's; a day shift's is not", () => {
		expect(outDayFor("2026-12-01", "", "08:30", NIGHT)).toBe("2026-12-02");
		expect(outDayFor("2026-12-01", "", "08:30", GENERAL)).toBe("2026-12-01");
	});

	it("the next morning crosses a month end and a year end", () => {
		expect(outDayFor("2026-11-30", "20:30", "08:30", NIGHT)).toBe("2026-12-01");
		expect(outDayFor("2026-12-31", "20:30", "08:30", NIGHT)).toBe("2027-01-01");
	});

	it("no punch-out is the day itself, and no figure is claimed without both times", () => {
		expect(outDayFor("2026-12-01", "08:00", "", NIGHT)).toBe("2026-12-01");
		expect(spanMinutes("2026-12-01", "08:00", "2026-12-01", "")).toBeNull();
	});
});

describe("a Punch Out Date the form gives", () => {
	const DAY_OUT = { name: "o1", time: "2026-12-01 17:00:00", log_type: "OUT" };

	it("puts the out on the next morning even when it is after the in on the clock", () => {
		const p = editPlan("2026-12-01", [DAY_OUT], { in: "09:00", out: "09:10", outDay: "2026-12-02" });
		expect(p.ok).toBe(true);
		expect(p.requestedOut).toBe("2026-12-02 09:10:00");
		expect(p.overnight).toBe(true);
		/* The day's own OUT would otherwise still end the day there. */
		expect(p.skip.map((c) => c.name)).toEqual(["o1"]);
	});

	it("refuses an out before the in on the same day, and says the date is the fix", () => {
		const p = editPlan("2026-12-01", [], { in: "20:00", out: "06:00", outDay: "2026-12-01" });
		expect(p.ok).toBe(false);
		expect(p.why).toBe("Punch Out is not after Punch In — for a night shift, the Punch Out Date is the next day.");
	});

	it("refuses a date beyond the next morning", () => {
		expect(editPlan("2026-12-01", [], { in: "09:00", out: "09:00", outDay: "2026-12-03" }).why)
			.toBe("Punch Out Date is the day itself or the next morning.");
	});

	it("without one, reads an out before the in as the next morning, as before", () => {
		expect(editPlan("2026-12-01", [], { in: "20:00", out: "06:00" }).requestedOut).toBe("2026-12-02 06:00:00");
	});
});

describe("the reason is Factor HR's list — the phone app's, in its order", () => {
	it("is the same list as app/lib/core/correction_reasons.dart", () => {
		const dart = fs.readFileSync(path.resolve(__dirname, "../../app/lib/core/correction_reasons.dart"), "utf8");
		const start = dart.indexOf("kCorrectionReasons = [");
		const phone = [...dart.slice(start, dart.indexOf("];", start)).matchAll(/'([^']*)'/g)].map((m) => m[1]);
		expect(phone.length).toBeGreaterThan(0);
		expect(CORRECTION_REASONS).toEqual(phone);
	});

	it("goes first and the remarks after it, as the phone writes it; either may be left out", () => {
		expect(correctionReason("Forgot to Punch", " gate machine did not read ")).toBe("Forgot to Punch — gate machine did not read");
		expect(correctionReason("System Error", "")).toBe("System Error");
		expect(correctionReason("", "came by bus")).toBe("came by bus");
		expect(correctionReason("", "")).toBe("");
	});
});

describe("saving the form", () => {
	const EMP = { name: "HR-EMP-00002", employee_name: "Priya Menon", company: "Manna Rubber" };
	beforeEach(() => {
		set(loadedState());
		set({ user: "hr@example.invalid" });
	});

	it("a next-morning out reaches the site on the next day, and the page says which day", async () => {
		const res = await saveDayEdit(EMP, "2026-12-01", { in: "09:00", out: "09:10", outDay: "2026-12-02", reason: "Forgot to Punch" });
		expect(res.ok).toBe(true);
		expect(calls.made[0]).toEqual([REG, expect.objectContaining({
			attendance_date: "2026-12-01", requested_in: "2026-12-01 09:00:00", requested_out: "2026-12-02 09:10:00",
			reason: "Forgot to Punch", status: "Approved",
		})]);
		expect(calls.made.slice(1)).toContainEqual(["Employee Checkin",
			expect.objectContaining({ employee: EMP.name, time: "2026-12-02 09:10:00", log_type: "OUT" })]);
		expect(res.msg).toContain("01-Dec-2026 saved (In 09:00, Out 09:10 on 02-Dec-2026)");
	});

	it("puts the attachment on the correction it explains, private", async () => {
		const file = new File(["slip"], "gate-slip.jpg", { type: "image/jpeg" });
		const res = await saveDayEdit(EMP, "2026-12-01", { in: "09:00", out: "", reason: "", file });
		expect(res.ok).toBe(true);
		expect(calls.uploaded).toEqual([[file, { doctype: REG, name: "HR-REG-2026-00009" }]]);
		expect(res.msg).toContain("gate-slip.jpg is attached to HR-REG-2026-00009.");
	});

	it("an attachment the site refuses leaves the time saved, and says so", async () => {
		upload = () => Promise.reject(new Error("File too big"));
		const file = new File(["slip"], "scan.pdf", { type: "application/pdf" });
		const res = await saveDayEdit(EMP, "2026-12-01", { in: "09:00", out: "", reason: "", file });
		expect(res.ok).toBe(true);
		expect(calls.made[0][0]).toBe(REG);
		expect(res.msg).toContain("The attachment was not added to HR-REG-2026-00009 (File too big)");
	});

	it("an attachment with only a cleared time is refused before anything is written", async () => {
		lists = (label) => (label === "Employee Checkin"
			? [{ name: "EMP-CKIN-1", time: "2026-12-01 08:02:00", log_type: "IN", skip_auto_attendance: 0 }] : []);
		const file = new File(["slip"], "scan.pdf", { type: "application/pdf" });
		const res = await saveDayEdit(EMP, "2026-12-01", { in: "", out: "", reason: "", file });
		expect(res).toEqual({ ok: false, msg: "An attachment goes on a correction, so it needs a Punch In or a Punch Out time." });
		expect(calls.made).toEqual([]);
		expect(calls.wrote).toEqual([]);
	});
});

/** One person's September month, with their own shift. */
function monthOf(punches, { shift = "General", window = GENERAL, ar = [] } = {}) {
	set(loadedState());
	const emp = { ...getState().employees[0], salutation: "Mr", default_shift: shift };
	const employees = [emp, ...getState().employees.slice(1)];
	const ym = "2026-09";
	set({
		employees,
		byName: Object.fromEntries(employees.map((e) => [e.name, e])),
		shiftWindows: { [shift]: { name: shift, ...window } },
		shiftWindowState: "ok",
		reg: { ...getState().reg, emp: emp.name, cycle: ym },
		regMonth: { key: `${emp.name}|${ym}`, state: "ok", err: "", leave: [], ar, overtime: [], assignments: [],
			punches: punches.map((p) => ({ ...p, employee: emp.name })) },
		section: "attendance", subtab: "overview",
	});
	return emp;
}

async function openDay(name) {
	await act(async () => { render(<Provider store={store}><Regularization /></Provider>); });
	fireEvent.click(screen.getByRole("button", { name }));
	return within(screen.getByRole("dialog"));
}

const typeIn = (popup, label, value) => fireEvent.change(popup.getByLabelText(label), { target: { value } });
const shown = (popup, label) => popup.getByText(label, { selector: ".dpshow > span" }).nextSibling.textContent;

describe("the day popup is Factor HR's regularization form", () => {
	it("is titled as theirs, and has their fields in their order", async () => {
		const emp = monthOf([{ name: "c1", time: "2026-09-01 08:05:00", log_type: "IN" }]);
		const popup = await openDay("Time In, 01-Sep-2026");

		expect(screen.getByRole("dialog").querySelector("h3").textContent)
			.toBe(`${emp.employee_number} - Mr ${emp.employee_name} (01-SEP-26 TUE)`);
		const labels = [...screen.getByRole("dialog").querySelectorAll(".dpform > * > span, .dpform > * > label > span")]
			.map((s) => s.firstChild.textContent.trim());
		expect(labels).toEqual(["Punch In", "Punch Out", "Roster Shift", "Total Hours",
			"Punch In Date", "Punch In Time", "Punch Out Date", "Punch Out Time",
			"Reason", "Remarks", "Attachment", "OT hours"]);

		expect(shown(popup, "Punch In")).toBe("08:05");
		expect(shown(popup, "Punch Out")).toBe("--");
		expect(shown(popup, "Roster Shift")).toBe("General (08:30-17:30)");
		expect(popup.getByLabelText("Punch In Date")).toBeDisabled();
		expect(popup.getByLabelText("Punch In Date").value).toBe("2026-09-01");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-01");

		const reasons = [...popup.getByLabelText("Reason").querySelectorAll("option")].map((o) => o.textContent);
		expect(reasons).toEqual([PICK_REASON, ...CORRECTION_REASONS]);
		expect(popup.getByLabelText("Attachment")).toHaveAttribute("type", "file");
	});

	it("an out before the in moves the Punch Out Date to the next day and counts the hours across midnight", async () => {
		monthOf([{ name: "c1", time: "2026-09-01 08:05:00", log_type: "IN" }]);
		const popup = await openDay("Time In, 01-Sep-2026");

		typeIn(popup, "Punch In Time", "20:00");
		typeIn(popup, "Punch Out Time", "06:30");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-02");
		expect(shown(popup, "Total Hours")).toBe("10h 30m");
		expect(popup.getByText("next day")).toBeTruthy();
		expect(popup.getByRole("status").textContent).toBe("Punch Out 06:30 is on 02-Sep-2026, the next morning.");
		expect(popup.getByRole("button", { name: "Save" })).not.toBeDisabled();

		/* An ordinary day again: back to the day itself. */
		typeIn(popup, "Punch In Time", "08:00");
		typeIn(popup, "Punch Out Time", "17:30");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-01");
		expect(shown(popup, "Total Hours")).toBe("9h 30m");
		expect(popup.queryByText("next day")).toBeNull();
	});

	it("a next-morning punch-out on a day shift says it counts on the next day, and how to make it this day's", async () => {
		const emp = monthOf([{ name: "c1", time: "2026-09-01 08:05:00", log_type: "IN" }]);
		const popup = await openDay("Time In, 01-Sep-2026");

		typeIn(popup, "Punch In Time", "20:00");
		typeIn(popup, "Punch Out Time", "06:30");
		expect(popup.getByText(/ends the same day/).textContent.replace(/\s+/g, " ")).toBe(
			"General (08:30-17:30) ends the same day, so a punch-out on 02-Sep-2026 counts on that day, not on 01-Sep-2026. "
			+ `For a night’s work, give 01-Sep-2026 a night shift — Shift, on ${emp.employee_name}’s month — and the day is rebuilt with it.`);
		/* A caution, not a refusal. */
		expect(popup.getByRole("button", { name: "Save" })).not.toBeDisabled();
	});

	it("a night shift's next-morning punch-out needs no such word", async () => {
		monthOf([{ name: "c1", time: "2026-09-01 20:31:00", log_type: "IN" }], { shift: "Night", window: NIGHT });
		const popup = await openDay("Time Out, 01-Sep-2026");

		typeIn(popup, "Punch Out Time", "08:30");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-02");
		expect(popup.queryByText(/ends the same day/)).toBeNull();
	});

	it("a 24-hour worker's morning punch-out is the next day by itself — 24 hours, not 10 minutes", async () => {
		monthOf([{ name: "c1", time: "2026-09-01 09:00:00", log_type: "IN" }], { shift: "Production24hr", window: H24 });
		const popup = await openDay("Time Out, 01-Sep-2026");

		expect(shown(popup, "Roster Shift")).toBe("Production24hr (09:00-08:59)");
		typeIn(popup, "Punch Out Time", "09:10");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-02");
		expect(shown(popup, "Total Hours")).toBe("24h 10m");
		expect(popup.getByRole("button", { name: "Save" })).not.toBeDisabled();
	});

	it("a date picked by hand stays when the times change; emptying it hands it back to the rule", async () => {
		monthOf([{ name: "c1", time: "2026-09-01 08:00:00", log_type: "IN" }]);
		const popup = await openDay("Time Out, 01-Sep-2026");

		typeIn(popup, "Punch Out Time", "09:00");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-01");
		typeIn(popup, "Punch Out Date", "2026-09-02");
		expect(shown(popup, "Total Hours")).toBe("25h");
		typeIn(popup, "Punch Out Time", "10:00");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-02");
		expect(shown(popup, "Total Hours")).toBe("26h");

		typeIn(popup, "Punch Out Date", "");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-01");
		expect(shown(popup, "Total Hours")).toBe("2h");
	});

	it("an out before the in on a date kept to the day is refused, with the fix said", async () => {
		monthOf([{ name: "c1", time: "2026-09-01 20:00:00", log_type: "IN" }]);
		const popup = await openDay("Time Out, 01-Sep-2026");

		typeIn(popup, "Punch Out Time", "06:00");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-02");
		typeIn(popup, "Punch Out Date", "2026-09-01");
		expect(popup.getByText(/Punch Out is not after Punch In/)).toBeTruthy();
		expect(popup.getByRole("button", { name: "Save" })).toBeDisabled();
		expect(shown(popup, "Total Hours")).toBe("--");
	});

	it("a night shift already punched shows its next-morning out with the date, and nothing to save", async () => {
		monthOf([
			{ name: "c1", time: "2026-09-01 20:31:00", log_type: "IN" },
			{ name: "c2", time: "2026-09-02 08:34:00", log_type: "OUT" },
		], { shift: "Night", window: NIGHT });
		const popup = await openDay("Time In, 01-Sep-2026");

		expect(shown(popup, "Punch Out")).toBe("08:34 (02-Sep)");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-02");
		expect(shown(popup, "Total Hours")).toBe("12h 3m");
		expect(popup.getByRole("button", { name: "Save" })).toBeDisabled();
		expect(popup.getByRole("status").textContent).toBe("Pick a new time to turn Save on.");
	});

	it("an attachment alone needs a correction on the day to go on", async () => {
		monthOf([{ name: "c1", time: "2026-09-01 08:05:00", log_type: "IN" }]);
		const popup = await openDay("Time In, 01-Sep-2026");
		const file = new File(["slip"], "slip.jpg", { type: "image/jpeg" });

		fireEvent.change(popup.getByLabelText("Attachment"), { target: { files: [file] } });
		expect(popup.getByText(/An attachment goes on a correction/)).toBeTruthy();
		expect(popup.getByRole("button", { name: "Save" })).toBeDisabled();

		/* A time to correct gives it one. */
		typeIn(popup, "Punch Out Time", "17:30");
		expect(popup.queryByText(/An attachment goes on a correction/)).toBeNull();
		expect(popup.getByRole("button", { name: "Save" })).not.toBeDisabled();

		fireEvent.click(popup.getByRole("button", { name: "Remove attachment" }));
		expect(popup.queryByRole("button", { name: "Remove attachment" })).toBeNull();
	});

	it("an attachment alone goes on the correction the day already has", async () => {
		monthOf([{ name: "c1", time: "2026-09-01 08:05:00", log_type: "IN" }], {
			ar: [{ name: "HR-REG-2026-00002", employee: "x", attendance_date: "2026-09-01", status: "Approved",
				requested_in: "2026-09-01 08:05:00", requested_out: null }],
		});
		set({ user: "hr@example.invalid" });
		const popup = await openDay("Time In, 01-Sep-2026");
		const file = new File(["slip"], "slip.jpg", { type: "image/jpeg" });

		fireEvent.change(popup.getByLabelText("Attachment"), { target: { files: [file] } });
		const save = popup.getByRole("button", { name: "Save" });
		expect(save).not.toBeDisabled();
		await act(async () => { fireEvent.click(save); });
		expect(calls.uploaded).toEqual([[file, { doctype: REG, name: "HR-REG-2026-00002" }]]);
		expect(calls.made).toEqual([]);
	});

	it("Save sends the picked reason and the remarks as one, the out on its own date", async () => {
		monthOf([{ name: "c1", time: "2026-09-01 20:02:00", log_type: "IN" }], { shift: "Night", window: NIGHT });
		set({ user: "hr@example.invalid" });
		const popup = await openDay("Time Out, 01-Sep-2026");

		typeIn(popup, "Punch Out Time", "08:30");
		expect(popup.getByLabelText("Punch Out Date").value).toBe("2026-09-02");
		typeIn(popup, "Reason", "Forgot to Punch");
		typeIn(popup, "Remarks", "left by the back gate");
		await act(async () => { fireEvent.click(popup.getByRole("button", { name: "Save" })); });

		expect(calls.made[0]).toEqual([REG, expect.objectContaining({
			attendance_date: "2026-09-01", requested_in: "2026-09-01 20:02:00", requested_out: "2026-09-02 08:30:00",
			reason: "Forgot to Punch — left by the back gate",
		})]);
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
