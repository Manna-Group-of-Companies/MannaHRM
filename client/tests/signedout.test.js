import { beforeEach, describe, expect, it } from "vitest";

import { http, onSignedOut, SIGNED_OUT } from "@/api/client";

/* 30 November 2026: Set password answered "You are not permitted to access this
   resource. Login to access Function ... is not whitelisted." That is Frappe's
   word to a Guest (the HR session had ended), and it read as a broken button.

   axios is a stub here (tests/setup.js), so the response handler client.js
   registered is called directly, with the shape axios would hand it. */

/* Taken at import: the config clears mock calls before each test. */
const handler = http.interceptors.response.use.mock.calls.at(-1)[1];
const onError = () => handler;

const refusal = (status, message, url = "/api/method/manna_hr.appaccess_site.set_app_password") => ({
	config: { url },
	response: {
		status,
		data: { exc_type: "PermissionError", _server_messages: JSON.stringify([JSON.stringify({ message })]) },
	},
});

const GUEST = "You are not permitted to access this resource. Login to accessFunction manna_hr.appaccess_site.set_app_password is not whitelisted.";

let told;
let stop;
beforeEach(() => {
	told = 0;
	stop?.();
	stop = onSignedOut(() => { told += 1; });
	http.get.mockReset();
});

describe("a session that has ended", () => {
	it("is said as signed out, and sends the page to the sign-in form", async () => {
		http.get.mockRejectedValueOnce({ status: 403 });
		await expect(onError()(refusal(403, GUEST))).rejects.toMatchObject({ message: SIGNED_OUT, status: 403 });
		expect(told).toBe(1);
		expect(http.get).toHaveBeenCalledWith("/api/method/frappe.auth.get_logged_user");
	});

	it("leaves a refusal to somebody who is signed in in the site's own words", async () => {
		http.get.mockResolvedValueOnce({ data: { message: "hr@manna.in" } });
		await expect(onError()(refusal(403, "This login is a System Manager."))).rejects.toMatchObject({ message: "This login is a System Manager." });
		expect(told).toBe(0);
	});

	it("does not ask who is signed in about a refusal that is not a 403", async () => {
		await expect(onError()(refusal(417, "Type an email."))).rejects.toMatchObject({ message: "Type an email." });
		expect(http.get).not.toHaveBeenCalled();
		expect(told).toBe(0);
	});

	it("does not ask about the question's own 403, which is how Guest is answered", async () => {
		await expect(onError()(refusal(403, "Not permitted", "/api/method/frappe.auth.get_logged_user"))).rejects.toBeTruthy();
		expect(http.get).not.toHaveBeenCalled();
		expect(told).toBe(0);
	});
});
