import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";

import fs from "node:fs";
import path from "node:path";

import {
	appEmailProblem, appLoginDefault, appLoginProblem, appUserDoc, dobPassword, employeeDoc, makesAppLogin, recordEmail,
} from "@/lib/newemp";
import { NEW_EMP_STEPS } from "@/data/employees";

/* ---------------------------------------------------------------------------
   Create Employee → the phone app's login, made there and then (22 October
   2026): when somebody punches on the phone, a login and a password on the
   form become a User with the Employee role, linked to the new Employee.
   --------------------------------------------------------------------------- */

const APP = { custom_punch_method: "Mobile App", company_email: "anu@manna.in", employee_name: "Anu K" };

describe("the app login's rules", () => {
	it("offers the company email, else the personal one, as the login", () => {
		expect(appLoginDefault({ company_email: " anu@manna.in ", personal_email: "a@gmail.com" })).toBe("anu@manna.in");
		expect(appLoginDefault({ personal_email: "a@gmail.com" })).toBe("a@gmail.com");
	});

	it("makes a login only for somebody who punches on the phone, and only once a password is typed", () => {
		expect(makesAppLogin(APP, { email: "anu@manna.in", password: "secret123" })).toBe(true);
		expect(makesAppLogin({ ...APP, custom_punch_method: "Both" }, { email: "x@y.in", password: "secret123" })).toBe(true);
		expect(makesAppLogin(APP, { email: "anu@manna.in", password: "" })).toBe(false);
		expect(makesAppLogin({ ...APP, custom_punch_method: "Fingerprint Machine" }, { email: "x@y.in", password: "secret123" })).toBe(false);
	});

	it("wants an email for the login and eight characters for the password", () => {
		expect(appLoginProblem(APP, { email: "anu", password: "secret123" })).toMatch(/email address/);
		expect(appLoginProblem(APP, { email: "anu@manna.in", password: "short" })).toMatch(/8 characters/);
		expect(appLoginProblem(APP, { email: "anu@manna.in", password: "secret123" })).toBe("");
		expect(appLoginProblem(APP, { email: "", password: "" })).toBe("");
	});

	it("makes a User with the Employee role, the password typed and no welcome email", () => {
		expect(appUserDoc({ employee_name: "Anu Mary K" }, { email: " Anu@Manna.in ", password: "secret123" })).toEqual({
			email: "anu@manna.in", first_name: "Anu", last_name: "Mary K", enabled: 1, user_type: "System User",
			send_welcome_email: 0, new_password: "secret123", roles: [{ role: "Employee" }],
		});
	});

	it("makes the Emp Code the User's user name, so the app signs in with it", () => {
		expect(appUserDoc({ employee_name: "Paul Sunny", employee_number: " MRP861 " },
			{ email: "paul@manna.in", password: "24032005" })).toMatchObject({ username: "MRP861", email: "paul@manna.in" });
		expect(appUserDoc({ employee_name: "Paul Sunny" }, { email: "paul@manna.in", password: "x" })).not.toHaveProperty("username");
	});

	it("gives the date of birth as DDMMYYYY for the first password — 24-03-2005 is 24032005", () => {
		expect(dobPassword("2005-03-24")).toBe("24032005");
		expect(dobPassword("1998-11-02")).toBe("02111998");
		expect(dobPassword("")).toBe("");
		expect(dobPassword(undefined)).toBe("");
	});

	it("is the same DDMMYYYY rule as the phone app's, which makes them change it", () => {
		const dart = fs.readFileSync(path.resolve(__dirname, "../../app/lib/core/first_password.dart"), "utf8");
		/* day, month, year — group 3, 2, 1 of the same YYYY-MM-DD match. */
		expect(dart).toContain(String.raw`r'^(\d{4})-(\d{2})-(\d{2})'`);
		expect(dart).toContain("'${m.group(3)}${m.group(2)}${m.group(1)}'");
	});

	it("never puts a login or a password on the Employee record", () => {
		const doc = employeeDoc({ ...APP, first_name: "Anu", app_password: "secret123", new_password: "x", password: "y" });
		expect(Object.keys(doc).some((k) => /pass/.test(k))).toBe(false);
	});
});

/* ---- the site step ---- */

const calls = [];
let site = { users: [], refuseUser: false };
vi.mock("@/api/client", async (importOriginal) => ({
	...(await importOriginal()),
	listAll: (dt) => Promise.resolve(dt === "User" ? site.users : []),
	apiCreate: (dt, doc) => {
		calls.push(["create", dt, doc]);
		if (dt === "User" && site.refuseUser) return Promise.reject(new Error("Password is too weak"));
		return Promise.resolve({ name: dt === "Employee" ? "HR-EMP-00900" : doc.email, ...doc });
	},
	apiWrite: (dt, name, patch) => { calls.push(["write", dt, name, patch]); return Promise.resolve({ ok: true }); },
}));

const { createAppLogin } = await import("@/api/employee");

describe("making the login on the site", () => {
	beforeEach(() => { calls.length = 0; site = { users: [], refuseUser: false }; });
	const emp = { name: "HR-EMP-00900", employee_name: "Anu K" };

	it("makes the User and then links the Employee to it", async () => {
		const r = await createAppLogin(emp, { email: "anu@manna.in", password: "secret123" });
		expect(r).toEqual({ ok: true, login: "anu@manna.in", existed: false, linked: true });
		expect(calls.map((c) => [c[0], c[1]])).toEqual([["create", "User"], ["write", "Employee"]]);
		expect(calls[1][3]).toEqual({ user_id: "anu@manna.in" });
	});

	it("links a login that is already there and leaves its password alone", async () => {
		site.users = [{ name: "anu@manna.in" }];
		const r = await createAppLogin(emp, { email: "anu@manna.in", password: "secret123" });
		expect(r).toMatchObject({ ok: true, existed: true });
		expect(calls.some((c) => c[1] === "User")).toBe(false);
	});

	it("says what the site refused and links nothing, without throwing", async () => {
		site.refuseUser = true;
		const r = await createAppLogin(emp, { email: "anu@manna.in", password: "secret123" });
		expect(r).toEqual({ ok: false, login: "anu@manna.in", error: "Password is too weak" });
		expect(calls.some((c) => c[0] === "write")).toBe(false);
	});
});

/* ---- the form ---- */

const { default: CreateEmployee } = await import("@/features/employees/CreateEmployee");
const { store, set, resetStore, getState } = await import("@/store");
const { loadedState } = await import("./fixture");

describe("Create Employee asks for the login beside Punch Method", () => {
	const punchStep = NEW_EMP_STEPS.findIndex((st) => st[2].some(([, rows]) => rows.some((r) => r[0] === "custom_punch_method")));
	const draw = async (f) => {
		resetStore();
		set(loadedState());
		set({ newemp: { ...getState().newemp, step: punchStep, f: { status: "Active", ...f } } });
		await act(async () => { render(<Provider store={store}><CreateEmployee /></Provider>); });
	};

	it("offers the Emp Code and the date of birth until HR types its own user name, email or password", async () => {
		await draw({ custom_punch_method: "Mobile App", employee_number: "MRP861", date_of_birth: "2005-03-24" });
		expect(screen.getByLabelText("App user name").placeholder).toBe("MRP861");
		expect(screen.getByLabelText("App password").placeholder).toBe("24032005");
		expect(screen.getByLabelText("App email").value).toBe("");
		// Typable since 28 Nov 2026: HR may name the login.
		expect(screen.getByLabelText("App user name").readOnly).toBe(false);
		expect(screen.getByLabelText("App password").readOnly).toBe(false);
	});

	it("follows the Emp Code and Date Of Birth as they are typed", async () => {
		await draw({ custom_punch_method: "Mobile App" });
		expect(screen.getByLabelText("App password").placeholder).toBe("Date of birth, DDMMYYYY");
		act(() => set({ newemp: { ...getState().newemp, f: { ...getState().newemp.f, employee_number: "MRP900", date_of_birth: "1996-06-03" } } }));
		expect(screen.getByLabelText("App user name").placeholder).toBe("MRP900");
		expect(screen.getByLabelText("App password").placeholder).toBe("03061996");
	});

	it("wants a password typed, or a date of birth, for somebody on the phone", async () => {
		await draw({ custom_punch_method: "Both", employee_number: "MRP900", company_email: "x@manna.in" });
		expect(screen.getByText(/Type an app password, or fill Date Of Birth/)).toBeTruthy();
	});

	it("refuses a short password and a user name with an @", async () => {
		await draw({ custom_punch_method: "Both", employee_number: "MRP900", company_email: "x@manna.in", app_password: "123" });
		expect(screen.getByText(/at least 6 characters/)).toBeTruthy();
		await draw({ custom_punch_method: "Both", employee_number: "MRP900", company_email: "x@manna.in", app_password: "secret12", app_username: "a@b" });
		expect(screen.getAllByText(/cannot have an @ or a space/).length).toBeGreaterThan(0);
	});

	it("wants an App email for somebody with no email on the record, since the app signs in with one", async () => {
		await draw({ custom_punch_method: "Mobile App", employee_number: "MRP900", date_of_birth: "2005-03-24" });
		expect(screen.getByLabelText("App email").placeholder).toBe("Required");
		expect(screen.getByText(/Type an App email/)).toBeTruthy();
		expect(screen.queryByText(/no email is needed/)).toBeNull();
	});

	it("offers the record's email as the App email", async () => {
		await draw({ custom_punch_method: "Mobile App", employee_number: "MRP900", date_of_birth: "2005-03-24", personal_email: "Anu@Gmail.com" });
		expect(screen.getByLabelText("App email").placeholder).toBe("anu@gmail.com");
		expect(screen.queryByText(/Type an App email/)).toBeNull();
	});

	it("draws neither for somebody on the fingerprint machine", async () => {
		await draw({ custom_punch_method: "Fingerprint Machine" });
		expect(screen.queryByLabelText("App user name")).toBeNull();
		expect(screen.queryByLabelText("App password")).toBeNull();
	});
});

describe("the app login's email (28 November 2026: app 2.1.5 signs in with an email only)", () => {
	it("takes the App email typed, else the record's", () => {
		expect(appEmailProblem({ app_email: "anu@manna.in" })).toBe("");
		expect(appEmailProblem({ company_email: "anu@manna.in" })).toBe("");
		expect(appEmailProblem({ prefered_email: "anu@manna.in" })).toBe("");
		expect(recordEmail({ company_email: "nope", personal_email: " A@Gmail.com " })).toBe("a@gmail.com");
	});

	it("refuses no email at all, a malformed one, and one that never receives mail", () => {
		expect(appEmailProblem({})).toMatch(/Type an App email/);
		expect(appEmailProblem({ app_email: "anu" })).toMatch(/not an email address/);
		expect(appEmailProblem({ app_email: "mrp-293@phone.manna.invalid" })).toMatch(/never receives mail/);
	});

	it("is the site's rule too: no login is made without one", () => {
		const py = fs.readFileSync(path.resolve(__dirname, "../../manna_hr/appaccess.py"), "utf8");
		expect(py).toContain("out[\"problems\"].append(NO_APP_EMAIL)");
		expect(py).toContain("does not sign in with it");
	});
});
