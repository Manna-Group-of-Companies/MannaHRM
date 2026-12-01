import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import Onboarding from "@/features/onboard/Onboarding";
import { store, set, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* On Board → Onboarding, on a site where the manna_hr app is not installed —
   the live site's state today. Share must keep working and the page must say
   plainly why Sync Now does not, rather than print Frappe's error. */

let method;
let settings;
let lists;
let docinfo;

vi.mock("@/api/client", async (importOriginal) => {
	const actual = await importOriginal();
	return {
		...actual,
		api: (path, p) => Promise.resolve({ docinfo: { comments: docinfo[p?.name] || [] } }),
		apiCall: (...a) => method(...a),
		getDoc: () => Promise.resolve(settings),
		listAll: (doctype) => Promise.resolve(lists[doctype] || []),
		whoami: () => Promise.resolve("hr@mannarubber.com"),
	};
});

const NOT_INSTALLED = "App manna_hr is not installed Failed to get method for command "
	+ "manna_hr.onboard_sync.onboarding_share_info with App manna_hr is not installed";

async function draw() {
	let view;
	await act(async () => { view = render(<Provider store={store}><Onboarding /></Provider>); });
	return view;
}

beforeEach(() => {
	resetStore();
	act(() => set(loadedState()));
	method = () => Promise.reject(new Error(NOT_INSTALLED));
	settings = null;
	lists = {};
	docinfo = {};
});

describe("Onboarding without the manna_hr app on the site", () => {
	/* Removed 2 November 2026, asked for: the joining Form goes out from Share
	   form on New on the machine, and comes back by Sync Google Form on Create
	   Employee. Upload Responses stays. */
	it("has no Share Google Form, Sync Now or Sync from Google Sheet, and keeps Upload Responses", async () => {
		const view = await draw();
		const text = view.container.textContent;
		expect(text).toContain("Upload Responses");
		expect(text).not.toContain("Failed to get method");
		const labels = [...view.container.querySelectorAll("button")].map((b) => b.textContent);
		for (const gone of ["Share Google Form", "Sync Now", "Sync from Google Sheet"]) expect(labels).not.toContain(gone);
	});

	it("still prints an error that is not the missing app, since that one means something else", async () => {
		method = () => Promise.reject(new Error("Not permitted"));
		const view = await draw();
		expect(view.container.textContent).toContain("Not permitted");
	});
});

import { fireEvent } from "@testing-library/react";

describe("Upload Responses with no Designation in the Sheet", () => {
	it("will not import until a designation is chosen, since hrms refuses a Job Offer without one", async () => {
		act(() => set({ candState: "ok", candTier: "full", cands: [], designations: [{ name: "Operator" }] }));
		const view = await draw();
		const body = "Full Name,Personal Email\nAnu,anu@x.com\n";
		/* jsdom's File has no .text(); a browser's does. */
		const csv = Object.assign(new File([body], "responses.csv", { type: "text/csv" }), { text: async () => body });
		const input = view.container.querySelector('input[type="file"]');
		await act(async () => { fireEvent.change(input, { target: { files: [csv] } }); });
		await act(async () => {});
		expect(view.container.textContent).toContain("1 new");
		const importBtn = () => [...view.container.querySelectorAll("button")].find((b) => b.textContent === "Import");
		expect(importBtn().disabled).toBe(true);
		const pick = view.container.querySelector('select[aria-label="Designation for responses without one"]');
		act(() => { fireEvent.change(pick, { target: { value: "Operator" } }); });
		expect(importBtn().disabled).toBe(false);
	});
});

describe("Add New Employee on Onboarding", () => {
	it("is not offered here — Employee Master's Add is the one way in", async () => {
		const view = await draw();
		expect(view.container.querySelector('button[aria-label="Add New Employee"]')).toBeNull();
	});
});

describe("a card shows every Form answer", () => {
	it("shows an answer from the uploaded Sheet that the site has no field for yet", async () => {
		const view = await draw();
		act(() => set({ candState: "ok", candTier: "full", cands: [{ name: "HR-ONB-1", employee_name: "Anu", personal_email: "anu@x.com", docstatus: 0 }] }));
		const body = "Full Name,Personal Email,Aadhaar Number,Highest Qualification\nAnu,anu@x.com,1234 5678 9012,B.Com\n";
		const csv = Object.assign(new File([body], "responses.csv", { type: "text/csv" }), { text: async () => body });
		await act(async () => { fireEvent.change(view.container.querySelector('input[type="file"]'), { target: { files: [csv] } }); });
		await act(async () => {});
		const text = view.container.textContent;
		expect(text).toContain("1234 5678 9012");
		expect(text).toContain("B.Com");
		expect(text).toContain("not saved");
	});
});

describe("a card on a phone", () => {
	/* The CSS hides cells past the twelfth at phone width; jsdom has no layout,
	   so what is pinned here is that hiding is all it is — every answer stays in
	   the page — and that the button opens and closes that one card. */
	it("keeps every answer in the card and opens out with Show all details", async () => {
		const view = await draw();
		act(() => set({ candState: "ok", candTier: "extra", cands: [
			{ name: "ONB-1", employee_name: "Anu", highest_qualification: "B.Com", docstatus: 0 },
			{ name: "ONB-2", employee_name: "Binu", docstatus: 0 },
		] }));
		const grids = view.container.querySelectorAll(".onbgrid");
		expect(grids[0].textContent).toContain("B.Com");
		const more = view.getAllByRole("button", { name: "Show all details" })[0];
		act(() => { more.click(); });
		expect(grids[0].classList.contains("open")).toBe(true);
		expect(more.getAttribute("aria-expanded")).toBe("true");
		expect(more.textContent).toBe("Show less");
		expect(grids[1].classList.contains("open")).toBe(false);
	});
});

import { wizardFromCandidate } from "@/api/candidate";

describe("Create Employee from a candidate", () => {
	const cand = { name: "HR-EMP-ONB-2026-00001", employee_name: "msmsms", personal_email: "msmskmsk@gmail.com",
		cell_number: "6875678687", date_of_birth: "1996-06-03", date_of_joining: "2026-09-13",
		company: "Manna Rubber Products Private Limited", designation: "Designer",
		aadhaar_number: "1234 5678 9012", current_address: "Kottayam", marital_status: "married",
		family_members: "4", family_details: "Father, mother, sister", docstatus: 0 };

	it("fills the wizard's boxes from the candidate, and carries what it has no box for", () => {
		const w = wizardFromCandidate(cand);
		expect(w.f).toMatchObject({ first_name: "msmsms", personal_email: "msmskmsk@gmail.com", cell_number: "6875678687",
			date_of_birth: "1996-06-03", date_of_joining: "2026-09-13", company: "Manna Rubber Products Private Limited",
			designation: "Designer", custom_aadhaar_number: "1234 5678 9012", current_address: "Kottayam", status: "Active" });
		expect(w.extra).toEqual({ marital_status: "Married", family_background: "Members: 4\nFather, mother, sister" });
		expect(w.from).toBe("HR-EMP-ONB-2026-00001");
	});

	it("leaves off a marital status ERPNext has no option for, rather than have the Employee refused", () => {
		expect(wizardFromCandidate({ ...cand, marital_status: "Engaged" }).extra.marital_status).toBeUndefined();
	});

	it("opens Create Employee from the card's button, filled in", async () => {
		const view = await draw();
		act(() => set({ candState: "ok", candTier: "extra", cands: [cand] }));
		const btn = view.container.querySelector('button[aria-label="Create Employee from msmsms"]');
		await act(async () => { btn.click(); });
		const st = store.getState().app;
		expect(st.subtab).toBe("new");
		expect(st.newemp.f.personal_email).toBe("msmskmsk@gmail.com");
		expect(st.newemp.from).toBe("HR-EMP-ONB-2026-00001");
	});

	it("is not offered for a candidate who is already an employee", async () => {
		const view = await draw();
		act(() => set({ candState: "ok", candTier: "extra", cands: [{ ...cand, employee: "HR-EMP-00099" }] }));
		expect(view.container.querySelector('button[aria-label="Create Employee from msmsms"]')).toBeNull();
	});
});

describe("New on the machine", () => {
	const RAHUL = { attendance_device: "GATE1", pin: "245", punches: 2, first: "2026-10-27 08:58:00",
		last: "2026-10-27 18:01:00", device_name: "MRP Gate 1", company: "Manna Rubber",
		name_on_device: "RAHUL KUMAR", first_name: "RAHUL", last_name: "KUMAR" };

	it("lists somebody punching whom no Employee carries, and Create Employee carries the machine number", async () => {
		method = (m) => m === "manna_hr.adms_site.new_on_machine" ? Promise.resolve([RAHUL]) : Promise.reject(new Error(NOT_INSTALLED));
		const view = await draw();
		expect(view.container.textContent).toContain("New on the machine");
		expect(view.container.textContent).toContain("RAHUL KUMAR");
		await act(async () => { view.getByRole("button", { name: /create employee for machine no\. 245/i }).click(); });
		const s = store.getState().app;
		expect(s.newemp.f).toMatchObject({ attendance_device_id: "245", company: "Manna Rubber",
			custom_punch_method: "Fingerprint Machine", first_name: "RAHUL", last_name: "KUMAR", date_of_joining: "2026-10-27" });
		expect([s.section, s.subtab]).toEqual(["employees", "new"]);
	});

	it("names the machine's company on each card, and says so when the machine has none", async () => {
		method = (m) => m === "manna_hr.adms_site.new_on_machine"
			? Promise.resolve([RAHUL, { ...RAHUL, pin: "246", company: null, name_on_device: "SINU" }])
			: Promise.reject(new Error(NOT_INSTALLED));
		const view = await draw();
		const cards = [...view.container.querySelectorAll('section[aria-label="New on the machine"] .onbcard')];
		expect(cards[0].querySelector(".sub").textContent).toMatch(/^Manna Rubber · MRP Gate 1 · No\. 245/);
		expect(cards[1].querySelector(".sub").textContent).toMatch(/^No company on this machine · MRP Gate 1/);
	});

	it("draws nothing when nobody is waiting", async () => {
		method = (m) => m === "manna_hr.adms_site.new_on_machine" ? Promise.resolve([]) : Promise.reject(new Error(NOT_INSTALLED));
		const view = await draw();
		expect(view.container.textContent).not.toContain("New on the machine");
	});
});

describe("New on the machine: somebody already an employee", () => {
	const THOUFEEK = { attendance_device: "Manna Treads NYU7262002047", pin: "122", punches: 1,
		first: "2026-11-25 10:46:00", device_name: "Manna Treads NYU7262002047", company: "Manna Treads",
		name_on_device: "ThoufeeK", first_name: "ThoufeeK", last_name: "" };
	const GURMIT = { attendance_device: "MRP Gate 1", pin: "881", punches: 4, first: "2026-09-30 08:00:00",
		device_name: "MRP Gate 1", company: "Manna Rubber", name_on_device: "Gurmit Oraon",
		first_name: "Gurmit", last_name: "Oraon" };
	const USERS = [
		{ name: "BIO-NYU7262002047-122", attendance_device: THOUFEEK.attendance_device, device_user_id: "122" },
		{ name: "BIO-MRP-GATE1-881", attendance_device: GURMIT.attendance_device, device_user_id: "881" },
	];
	const NOTE = "Already an employee: HR-EMP-00541 (HPT-119) THOUFEEK N";
	let written;

	beforeEach(() => {
		written = [];
		lists = {
			"Attendance Device User": USERS,
			Employee: [{ name: "HR-EMP-00541", employee_number: "HPT-119", employee_name: "THOUFEEK N", status: "Active" }],
		};
		method = (m, body) => {
			if (m === "manna_hr.adms_site.new_on_machine") return Promise.resolve([THOUFEEK, GURMIT]);
			if (m === "frappe.desk.form.utils.add_comment") { written.push(body); return Promise.resolve({}); }
			return Promise.reject(new Error(NOT_INSTALLED));
		};
	});

	const section = (view) => view.container.querySelector('section[aria-label="New on the machine"]');
	const names = (view) => [...section(view).querySelectorAll(".onbcard b")].map((b) => b.textContent);

	it("leaves off a pin HR has said is somebody on file, and counts only who is still new", async () => {
		docinfo = { "BIO-NYU7262002047-122": [{ creation: "2026-12-01 10:00:00", content: NOTE }] };
		const view = await draw();
		expect(names(view)).toEqual(["Gurmit Oraon"]);
		expect(section(view).querySelector("header .n").textContent).toBe("1");
	});

	it("draws the hidden one back on asking, saying whom it was taken for, and Show again takes the note back", async () => {
		docinfo = { "BIO-NYU7262002047-122": [{ creation: "2026-12-01 10:00:00", content: NOTE }] };
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: "Already employees (1)" }).click(); });
		expect(names(view)).toEqual(["ThoufeeK", "Gurmit Oraon"]);
		expect(section(view).textContent).toContain("Already an employee: (HPT-119) THOUFEEK N");
		await act(async () => { view.getByRole("button", { name: "Show machine no. 122 again" }).click(); });
		expect(written).toEqual([expect.objectContaining({
			reference_doctype: "Attendance Device User", reference_name: "BIO-NYU7262002047-122",
			content: "Already an employee: none",
		})]);
		expect(section(view).querySelector("header .n").textContent).toBe("2");
	});

	it("starts the picker on the likely person, and Save notes it and takes the card away", async () => {
		const view = await draw();
		expect(names(view)).toEqual(["ThoufeeK", "Gurmit Oraon"]);
		await act(async () => { view.getByRole("button", { name: "Already an employee, machine no. 122" }).click(); });
		const box = view.getByRole("combobox", { name: "Employee for machine no. 122" });
		expect(box.value).toBe("THOUFEEK N (HPT-119)");
		await act(async () => { view.getByRole("button", { name: "Save" }).click(); });
		expect(written).toEqual([expect.objectContaining({ reference_name: "BIO-NYU7262002047-122", content: NOTE })]);
		expect(names(view)).toEqual(["Gurmit Oraon"]);
	});

	it("starts on nobody for a pin no name points to, so Save waits for HR's pick", async () => {
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: "Already an employee, machine no. 881" }).click(); });
		expect(view.getByRole("combobox", { name: "Employee for machine no. 881" }).value).toBe("");
		expect(view.getByRole("button", { name: "Save" }).disabled).toBe(true);
	});
});
