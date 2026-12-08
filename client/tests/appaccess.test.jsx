import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";

import AppAccess from "@/features/employees/AppAccess";
import { PROFILE_PANES, PROFILE_TABS } from "@/data/profile";
import { store, set, resetStore } from "@/store";
import { loadedState } from "./fixture";

/* Employee Profile → Apps & access. The rules are the site's
   (manna_hr/appaccess.py); this holds the page to drawing them and asking. */

let calls;
let answer;
vi.mock("@/api/client", async (importOriginal) => ({
	...(await importOriginal()),
	apiCall: (m, body) => { calls.push([m, body]); return answer(m, body); },
}));

const APPS = [
	{ key: "login", label: "Login (every app)", kind: "enabled", on: true, value: "", options: [] },
	{ key: "desk", label: "ERPNext desk", kind: "desk", on: true, value: "", options: [] },
	{ key: "fleet_driver", label: "Fleet driver app", kind: "role", on: false, value: "", options: [] },
	{ key: "cmms", label: "CMMS", kind: "level", on: true, value: "Store Manager", options: ["Store Manager", "Plant Manager"] },
];

async function draw() {
	let view;
	await act(async () => { view = render(<Provider store={store}><AppAccess emp="HR-EMP-1" /></Provider>); });
	return view;
}

beforeEach(() => {
	resetStore();
	act(() => set(loadedState()));
	calls = [];
	answer = () => Promise.resolve({ login: "paul@x.com", why: "", apps: APPS });
});

describe("Apps & access", () => {
	it("is a tab of the profile", () => {
		expect(PROFILE_TABS.map((t) => t[0])).toContain("access");
	});

	it("every tab of the profile opens a pane, so none falls back to About when pressed", () => {
		// Apps & access was a tab without a pane from 27 October to 25 November 2026.
		const leaves = PROFILE_TABS.flatMap((t) => (t[3] ? t[3] : [t])).map((t) => t[0]);
		expect(leaves.filter((k) => !PROFILE_PANES[k])).toEqual([]);
	});

	it("draws each app on or off, and offers no switch for the desk", async () => {
		const view = await draw();
		expect(view.getByRole("button", { name: /turn on fleet driver app/i })).toBeInTheDocument();
		expect(view.queryByRole("button", { name: /erpnext desk/i })).toBeNull();
		expect(view.getByRole("combobox", { name: /cmms access/i }).value).toBe("Store Manager");
	});

	it("asks the site to switch, and draws what it answers", async () => {
		const view = await draw();
		answer = (m) => Promise.resolve(m.endsWith("set_access")
			? { login: "paul@x.com", why: "", apps: APPS.map((a) => (a.key === "fleet_driver" ? { ...a, on: true } : a)) }
			: { login: "paul@x.com", why: "", apps: APPS });
		await act(async () => { view.getByRole("button", { name: /turn on fleet driver app/i }).click(); });
		expect(calls.at(-1)).toEqual(["manna_hr.appaccess_site.set_access", { employee: "HR-EMP-1", key: "fleet_driver", value: true }]);
		expect(view.getByRole("button", { name: /turn off fleet driver app/i })).toBeInTheDocument();
	});

	it("asks before turning a login off, because that ends every app", async () => {
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: /turn off login/i }).click(); });
		expect(calls.some(([m]) => m.endsWith("set_access"))).toBe(false);
		expect(document.body.textContent).toContain("signed out of every app");
	});

	it("offers no switch at all on a login the site says is not this person's to change", async () => {
		answer = () => Promise.resolve({ login: "me@x.com", why: "This is the login you are signed in with.", apps: APPS });
		const view = await draw();
		expect(view.container.textContent).toContain("signed in with");
		expect(view.queryAllByRole("button")).toHaveLength(0);
	});
});

const PHONE = {
	on: false, method: "Fingerprint Machine", login: "anand@manna.in", make_login: true,
	sign_in_as: "MRP-293", password: "date of birth, DDMMYYYY", problems: [], warnings: [],
};

describe("phone punch (25 November 2026)", () => {
	it("offers it to a machine employee with no login, and says how they will sign in once asked", async () => {
		answer = () => Promise.resolve({ login: "", why: "This employee has no login.", apps: [], phone: PHONE });
		const view = await draw();
		expect(view.container.textContent).toContain("Punches on Fingerprint Machine");
		await act(async () => { view.getByRole("button", { name: /allow phone punch too/i }).click(); });
		expect(calls.some(([m]) => m.endsWith("allow_phone_punch"))).toBe(false);
		expect(document.body.textContent).toContain("The machine keeps working");
		expect(document.body.textContent).toContain("Manna HR app with anand@manna.in");
	});

	it("asks the site, and draws what it answers", async () => {
		answer = (m) => Promise.resolve(m.endsWith("allow_phone_punch")
			? { login: "anand@manna.in", why: "", apps: APPS, phone: { ...PHONE, on: true, method: "Both", make_login: false } }
			: { login: "", why: "", apps: [], phone: PHONE });
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: /allow phone punch too/i }).click(); });
		await act(async () => { view.getByRole("button", { name: /^allow phone punch$/i }).click(); });
		expect(calls.at(-1)).toEqual(["manna_hr.appaccess_site.allow_phone_punch", { employee: "HR-EMP-1" }]);
		expect(view.container.textContent).toContain("On · Both");
		expect(view.container.textContent).toContain("Signs in to the Manna HR app with anand@manna.in");
	});

	it("says what is missing, and offers nothing until it is filled in", async () => {
		answer = () => Promise.resolve({ login: "", why: "", apps: [],
			phone: { ...PHONE, problems: ["No date of birth on the record. It is their first password."] } });
		const view = await draw();
		expect(view.container.textContent).toContain("No date of birth");
		expect(view.getByRole("button", { name: /allow phone punch too/i })).toBeDisabled();
	});

	it("no email on the record: nothing is offered, because the app signs in with an email only", async () => {
		answer = () => Promise.resolve({ login: "", why: "", apps: [],
			phone: { ...PHONE, login: "mrp-293@phone.manna.invalid", stand_in: true,
				problems: ["No email on the record. The Manna HR app signs in with an email and password."] } });
		const view = await draw();
		expect(view.container.textContent).toContain("No email on the record");
		expect(view.getByRole("button", { name: /allow phone punch too/i })).toBeDisabled();
	});

	it("an app login with no email reads On, and says the app cannot sign in with it", async () => {
		answer = () => Promise.resolve({ login: "mrp-293@phone.manna.invalid", why: "", apps: APPS,
			phone: { ...PHONE, on: true, method: "Both", make_login: false, login: "mrp-293@phone.manna.invalid", stand_in: true } });
		const view = await draw();
		expect(view.container.textContent).toContain("mrp-293@phone.manna.invalid has no email");
		expect(view.container.textContent).not.toContain("Signs in to the Manna HR app with");
	});

	it("somebody with their own login gets a separate app login, and their own is not changed", async () => {
		answer = () => Promise.resolve({ login: "pareeth@manna.in", why: "", apps: APPS,
			phone: { ...PHONE, login: "mrp-293@phone.manna.invalid", stand_in: true, make_login: false,
				make_app_login: true, own_login: "pareeth@manna.in" } });
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: /allow phone punch too/i }).click(); });
		expect(document.body.textContent).toContain("pareeth@manna.in is not changed");
		expect(document.body.textContent).toContain("its own password");
		expect(document.body.textContent).toContain("MRP-293 and their date of birth");
	});
});

describe("an existing password is never changed (28 November 2026)", () => {
	const OWN = { ...PHONE, method: "Both", login: "mrp-103@phone.manna.invalid", stand_in: true, make_login: false,
		make_app_login: true, own_login: "ebin@gmail.com", sign_in_as: "MRP-103" };

	it("offers no reset to the date of birth, on or off", async () => {
		answer = () => Promise.resolve({ login: "ebin@gmail.com", why: "", apps: APPS, phone: { ...OWN, on: true, make_app_login: false } });
		const view = await draw();
		expect(view.queryByRole("button", { name: /reset/i })).toBeNull();
	});

	it("an app user on their own login is offered an app login of its own, asked first", async () => {
		answer = (m) => Promise.resolve(m.endsWith("allow_phone_punch")
			? { login: "ebin@gmail.com", why: "", apps: APPS, phone: { ...OWN, on: true, make_app_login: false } }
			: { login: "ebin@gmail.com", why: "", apps: APPS, phone: OWN });
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: /^make app login$/i }).click(); });
		expect(calls.some(([m]) => m.endsWith("allow_phone_punch"))).toBe(false);
		expect(document.body.textContent).toContain("ebin@gmail.com is not changed");
		expect(document.body.textContent).not.toContain("Punch Method");
		await act(async () => { view.getAllByRole("button", { name: /^make app login$/i }).at(-1).click(); });
		expect(calls.at(-1)).toEqual(["manna_hr.appaccess_site.allow_phone_punch", { employee: "HR-EMP-1" }]);
		expect(view.container.textContent).toContain("mrp-103@phone.manna.invalid has no email");
	});

	it("already punching with their own login reads On, and Make app login is offered beside it", async () => {
		answer = () => Promise.resolve({ login: "ebin@gmail.com", why: "", apps: APPS,
			phone: { ...OWN, on: true, own_sign_in_as: "ebin", problems: ["No date of birth on the record. It is the app login's password."] } });
		const view = await draw();
		expect(view.container.textContent).toContain("On · Both");
		expect(view.container.textContent).toContain("with their own login, ebin@gmail.com");
		expect(view.getByRole("button", { name: /^make app login$/i })).toBeDisabled();
		expect(view.container.textContent).toContain("No date of birth");
	});

	it("moving the Emp Code off a login the site will not let this person change is not offered", async () => {
		answer = () => Promise.resolve({ login: "ebin@gmail.com", why: "Only a System Manager may change this login.", apps: APPS,
			phone: { ...OWN, free_username: "ebin@gmail.com" } });
		const view = await draw();
		expect(view.queryByRole("button", { name: /make app login/i })).toBeNull();
	});

	it("says the user name moves and the password stays, when it does", async () => {
		answer = () => Promise.resolve({ login: "ebin@gmail.com", why: "", apps: APPS, phone: { ...OWN, free_username: "ebin@gmail.com" } });
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: /^make app login$/i }).click(); });
		expect(document.body.textContent).toContain("ebin@gmail.com keeps its password");
		expect(document.body.textContent).toContain("user name MRP-103 moves to the app login");
	});

	it("a login HR may not change still gets its app login, since nothing is written to it", async () => {
		answer = () => Promise.resolve({ login: "ebin@gmail.com", why: "Only a System Manager may change this login.", apps: APPS, phone: OWN });
		const view = await draw();
		expect(view.getByRole("button", { name: /^make app login$/i })).not.toBeDisabled();
	});
});

describe("the Who card's Apps row", () => {
	it("names the apps the login opens, and not the login itself", async () => {
		const { AppNames } = await import("@/features/employees/AppAccess");
		let view;
		await act(async () => { view = render(<Provider store={store}><AppNames emp="HR-EMP-1" /></Provider>); });
		expect(view.container.textContent).toContain("Apps");
		expect(view.container.textContent).toContain("ERPNext desk · CMMS");
		expect(view.container.textContent).not.toContain("Login");
	});

	it("draws nothing when the site will not say", async () => {
		answer = () => Promise.reject(new Error("Not permitted"));
		const { AppNames } = await import("@/features/employees/AppAccess");
		let view;
		await act(async () => { view = render(<Provider store={store}><AppNames emp="HR-EMP-1" /></Provider>); });
		expect(view.container.textContent).toBe("");
	});
});

describe("HR sets the app password and changes the app email (28 November 2026)", () => {
	const BASE = { login: "anand@manna.in", why: "", apps: APPS, app_login: "anand@manna.in", app_why: "" };
	const typeInto = async (input, text) => {
		const { fireEvent } = await import("@testing-library/react");
		act(() => { fireEvent.change(input, { target: { value: text } }); });
	};

	it("shows the app login with Set password and Change email", async () => {
		answer = () => Promise.resolve(BASE);
		const view = await draw();
		expect(view.getByRole("region", { name: "App login" }).textContent).toContain("anand@manna.in");
		expect(view.getByRole("button", { name: "Set password" })).toBeTruthy();
		expect(view.getByRole("button", { name: "Change email" })).toBeTruthy();
	});

	it("offers neither when the site says this login may not change it, and says why", async () => {
		answer = () => Promise.resolve({ ...BASE, app_why: "This login is a System Manager. Only a System Manager can change its access." });
		const view = await draw();
		expect(view.queryByRole("button", { name: "Set password" })).toBeNull();
		expect(view.container.textContent).toContain("Only a System Manager");
	});

	it("names the other apps the same login opens, since their password and email change there too", async () => {
		answer = () => Promise.resolve(BASE);
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: "Set password" }).click(); });
		expect(view.getByRole("note").textContent).toBe("The new password is also their sign-in for: ERPNext desk, CMMS.");
	});

	it("names none for an app login of its own beside theirs", async () => {
		answer = () => Promise.resolve({ ...BASE, app_login: "mrp-293@phone.manna.invalid" });
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: "Change email" }).click(); });
		expect(view.queryByRole("note")).toBeNull();
	});

	it("draws no app login card for somebody with none", async () => {
		answer = () => Promise.resolve({ ...BASE, app_login: "" });
		const view = await draw();
		expect(view.queryByRole("region", { name: "App login" })).toBeNull();
	});

	it("refuses a short password before asking the site, then sends the one typed", async () => {
		answer = () => Promise.resolve(BASE);
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: "Set password" }).click(); });
		const box = document.getElementById("al-value");
		await typeInto(box, "123");
		await act(async () => { view.getAllByRole("button", { name: "Set password" }).at(-1).click(); });
		expect(document.body.textContent).toContain("at least 6 characters");
		expect(calls.some(([m]) => m.endsWith("set_app_password"))).toBe(false);
		await typeInto(box, "24032005");
		await act(async () => { view.getAllByRole("button", { name: "Set password" }).at(-1).click(); });
		expect(calls.at(-1)).toEqual(["manna_hr.appaccess_site.set_app_password", { employee: "HR-EMP-1", password: "24032005" }]);
		expect(document.getElementById("al-value")).toBeNull();
	});

	it("changes the email to the one typed, and draws the login the site answers", async () => {
		answer = (m) => Promise.resolve(m.endsWith("change_app_email")
			? { ...BASE, login: "biju@manna.com", app_login: "biju@manna.com" } : { ...BASE, app_login: "mrp-293@phone.manna.invalid" });
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: "Change email" }).click(); });
		await typeInto(document.getElementById("al-value"), " Biju@Manna.com ");
		await act(async () => { view.getAllByRole("button", { name: "Change email" }).at(-1).click(); });
		expect(calls.at(-1)).toEqual(["manna_hr.appaccess_site.change_app_email", { employee: "HR-EMP-1", email: "biju@manna.com" }]);
		expect(view.getByRole("region", { name: "App login" }).textContent).toContain("biju@manna.com");
	});

	it("refuses an address the app will not sign in with, and keeps the dialog open on a refusal from the site", async () => {
		answer = (m) => (m.endsWith("change_app_email")
			? Promise.reject(new Error("biju@manna.com is already somebody's login.")) : Promise.resolve(BASE));
		const view = await draw();
		await act(async () => { view.getByRole("button", { name: "Change email" }).click(); });
		const box = document.getElementById("al-value");
		await typeInto(box, "x@phone.manna.invalid");
		await act(async () => { view.getAllByRole("button", { name: "Change email" }).at(-1).click(); });
		expect(document.body.textContent).toContain("never receives mail");
		await typeInto(box, "biju@manna.com");
		await act(async () => { view.getAllByRole("button", { name: "Change email" }).at(-1).click(); });
		expect(document.body.textContent).toContain("already somebody's login");
		expect(document.getElementById("al-value")).not.toBeNull();
	});
});
