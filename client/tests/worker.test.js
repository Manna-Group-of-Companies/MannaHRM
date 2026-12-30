/* The Cloudflare Worker: what it forwards, where, and what it does to the
   answer on the way back. `fetch` is stubbed throughout — nothing here reaches
   the site. */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import worker, { forSite, forward } from "../worker/index.js";

const SITE = "https://mannarubber.m.frappe.cloud";
const HERE = "https://mannahrm.example.workers.dev";

let sent;
const answer = (init = {}) =>
	vi.spyOn(globalThis, "fetch").mockImplementation(async (url, opts) => {
		sent = { url, ...opts };
		return new Response(init.body ?? "{}", { status: init.status ?? 200, headers: init.headers ?? [] });
	});

beforeEach(() => { sent = null; });

describe("which requests go to the site", () => {
	test("the_four_site_prefixes_are_forwarded", () => {
		for (const p of ["/api/method/login", "/app", "/app/employee", "/files/logo.png", "/private/files/slip.pdf"]) {
			expect(forSite(p), p).toBe(true);
		}
	});

	test("the_desk_is_forwarded_because_app_now_redirects_to_it", () => {
		// `/app` answers 301 → `/desk` on this site. Left to the bundle, the
		// redirect ends on index.html and the CSRF token is never found.
		for (const p of ["/desk", "/desk/employee"]) {
			expect(forSite(p), p).toBe(true);
		}
	});

	test("a_page_that_only_starts_with_the_same_letters_is_the_dashboards", () => {
		for (const p of ["/", "/apiary", "/application", "/desktop", "/filesystem", "/privateer", "/employees/salary-master"]) {
			expect(forSite(p), p).toBe(false);
		}
	});

	test("everything_else_is_answered_from_the_bundle_and_never_reaches_the_site", async () => {
		const f = answer();
		const assets = { fetch: vi.fn(async () => new Response("<html>")) };
		await worker.fetch(new Request(HERE + "/attendance/inout"), { ERP_URL: SITE, ASSETS: assets });
		expect(assets.fetch).toHaveBeenCalledOnce();
		expect(f).not.toHaveBeenCalled();
	});
});

describe("nobody is ever sent to the desk from this address (30 December 2026)", () => {
	const env = () => ({ ERP_URL: SITE, ASSETS: { fetch: vi.fn() } });
	const visit = (path, headers) => new Request(HERE + path, { headers });

	test("opening_app_or_desk_in_the_address_bar_comes_back_to_the_dashboard", async () => {
		const f = answer();
		for (const path of ["/app", "/app/employee/HR-EMP-1?x=1", "/desk", "/desk/user"]) {
			const res = await worker.fetch(visit(path, { "sec-fetch-mode": "navigate", accept: "text/html" }), env());
			expect(res.status, path).toBe(302);
			expect(res.headers.get("location"), path).toBe(HERE + "/");
		}
		expect(f).not.toHaveBeenCalled();
	});

	test("the_dashboards_own_token_read_of_app_is_still_forwarded", async () => {
		// fetchCsrf: a background read, never a navigation. Without it every write
		// is refused for CSRF.
		answer();
		const res = await worker.fetch(visit("/app", { "sec-fetch-mode": "cors", accept: "application/json, text/plain, */*" }), env());
		expect(res.status).toBe(200);
		expect(sent.url).toBe(SITE + "/app");
	});

	test("a_browser_that_sends_no_fetch_mode_is_judged_by_whether_it_wants_a_page", async () => {
		answer();
		const page = await worker.fetch(visit("/desk", { accept: "text/html,application/xhtml+xml" }), env());
		expect(page.status).toBe(302);
		const read = await worker.fetch(visit("/desk", { accept: "application/json, text/plain, */*" }), env());
		expect(read.status).toBe(200);
	});

	test("the_api_and_files_are_never_sent_away_even_when_opened_directly", async () => {
		answer();
		const res = await worker.fetch(visit("/private/files/slip.pdf", { "sec-fetch-mode": "navigate", accept: "text/html" }), env());
		expect(res.status).toBe(200);
		expect(sent.url).toBe(SITE + "/private/files/slip.pdf");
	});
});

describe("the request that leaves", () => {
	test("it_goes_to_the_site_with_the_path_and_query_intact", async () => {
		answer();
		await forward(new Request(HERE + "/api/resource/Employee?limit_page_length=0"), SITE);
		expect(sent.url).toBe(SITE + "/api/resource/Employee?limit_page_length=0");
	});

	test("a_path_cannot_steer_the_request_to_another_host", async () => {
		// Resolved against a base, a pathname of `//evil.example/x` is
		// evil.example, and the session cookie would go with it. `forSite` keeps
		// such a path from reaching `forward` today; this is so that stays true
		// if the prefix check is ever loosened.
		answer();
		await forward(new Request(HERE + "//evil.example/x", { headers: { cookie: "sid=abc" } }), SITE);
		expect(new URL(sent.url).host).toBe("mannarubber.m.frappe.cloud");
	});

	test("nothing_the_site_answers_is_cached_at_the_edge", async () => {
		answer();
		await forward(new Request(HERE + "/private/files/payslip.pdf"), SITE);
		expect(sent.cache).toBe("no-store");
	});

	test("a_redirect_is_handed_to_the_browser_not_followed_here", async () => {
		answer();
		await forward(new Request(HERE + "/api/method/logout"), SITE);
		expect(sent.redirect).toBe("manual");
	});

	test("the_origin_and_referer_are_the_sites_own", async () => {
		answer();
		await forward(new Request(HERE + "/api/method/login", {
			method: "POST",
			headers: { origin: HERE, referer: HERE + "/attendance" },
			body: "usr=a&pwd=b",
		}), SITE);
		expect(sent.headers.get("origin")).toBe(SITE);
		expect(sent.headers.get("referer")).toBe(SITE + "/");
	});

	test("the_person_is_named_by_their_own_address_not_cloudflares", async () => {
		// One address for everybody is one login lockout for everybody.
		answer();
		await forward(new Request(HERE + "/api/method/login", { headers: { "cf-connecting-ip": "203.0.113.7" } }), SITE);
		expect(sent.headers.get("x-forwarded-for")).toBe("203.0.113.7");
		expect(sent.headers.has("cf-connecting-ip")).toBe(false);
	});

	test("the_body_of_a_write_goes_with_it", async () => {
		answer();
		await forward(new Request(HERE + "/api/method/login", { method: "POST", body: "usr=a&pwd=b" }), SITE);
		expect(await new Response(sent.body).text()).toBe("usr=a&pwd=b");
	});

	test("the_session_cookie_goes_with_it", async () => {
		answer();
		await forward(new Request(HERE + "/api/resource/Employee", { headers: { cookie: "sid=abc" } }), SITE);
		expect(sent.headers.get("cookie")).toBe("sid=abc");
	});
});

describe("the answer that comes back", () => {
	test("the_session_cookie_loses_the_sites_domain_and_keeps_secure", async () => {
		answer({ headers: [
			["set-cookie", "sid=abc; Domain=mannarubber.m.frappe.cloud; Path=/; Secure; HttpOnly; SameSite=Lax"],
			["set-cookie", "user_id=it%40mannarubber.com; domain=.frappe.cloud; Path=/"],
		] });
		const res = await forward(new Request(HERE + "/api/method/login", { method: "POST", body: "x" }), SITE);
		const cookies = res.headers.getSetCookie();
		expect(cookies).toEqual([
			"sid=abc; Path=/; Secure; HttpOnly; SameSite=Lax",
			"user_id=it%40mannarubber.com; Path=/",
		]);
	});

	test("a_redirect_to_the_site_comes_back_to_this_origin", async () => {
		answer({ status: 302, body: null, headers: [["location", SITE + "/login?redirect-to=%2Fapp"]] });
		const res = await forward(new Request(HERE + "/app"), SITE);
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("/login?redirect-to=%2Fapp");
	});

	test("a_redirect_somewhere_else_is_left_alone", async () => {
		// Only the site's own address is rewritten. A host that merely starts with
		// the same letters is somebody else's.
		answer({ status: 302, body: null, headers: [["location", SITE + ".evil.example/x"]] });
		const res = await forward(new Request(HERE + "/app"), SITE);
		expect(res.headers.get("location")).toBe(SITE + ".evil.example/x");
	});

	test("the_status_and_body_are_the_sites", async () => {
		answer({ status: 417, body: '{"exc_type":"DataError"}' });
		const res = await forward(new Request(HERE + "/api/resource/Employee"), SITE);
		expect(res.status).toBe(417);
		expect(await res.text()).toBe('{"exc_type":"DataError"}');
	});
});

describe("the fingerprint machines", () => {
	test("a_machines_adms_calls_are_forwarded_to_the_site", () => {
		for (const p of ["/iclock/cdata", "/iclock/getrequest", "/iclock"]) {
			expect(forSite(p), p).toBe(true);
		}
		expect(forSite("/iclocks")).toBe(false);
	});

	test("a_machine_posting_punches_over_plain_http_reaches_the_site_over_https_with_the_body_and_serial", async () => {
		answer({ body: "OK: 1" });
		const res = await worker.fetch(
			new Request("http://adms.mannarubber.com/iclock/cdata?SN=CGKK211561350&table=ATTLOG&Stamp=9", { method: "POST", body: "104\t2026-10-27 09:02:11\t0\t1\n" }),
			{ ERP_URL: SITE, ASSETS: { fetch: vi.fn() } },
		);
		expect(sent.url).toBe(SITE + "/iclock/cdata?SN=CGKK211561350&table=ATTLOG&Stamp=9");
		expect(sent.method).toBe("POST");
		expect(await res.text()).toBe("OK: 1");
	});

	test("the_sites_refusal_goes_back_to_the_machine_unchanged_so_it_sends_the_punches_again", async () => {
		answer({ status: 500, body: "ERROR: not stored\n" });
		const res = await worker.fetch(
			new Request("http://adms.mannarubber.com/iclock/cdata?SN=X&table=ATTLOG", { method: "POST", body: "1\t2026-10-27 09:00:00\t0\n" }),
			{ ERP_URL: SITE, ASSETS: { fetch: vi.fn() } },
		);
		expect(res.status).toBe(500);
		expect(await res.text()).not.toMatch(/^OK/);
	});

	test("a_machines_reply_goes_with_a_length_not_chunked_because_old_firmware_cannot_read_chunks", async () => {
		answer({ body: "GET OPTION FROM: NYU7262002047\nStamp=0\n" });
		const res = await worker.fetch(
			new Request("http://adms.mannarubber.com/iclock/cdata.aspx?SN=NYU7262002047&options=all"),
			{ ERP_URL: SITE, ASSETS: { fetch: vi.fn() } },
		);
		expect(sent.url).toBe(SITE + "/iclock/cdata.aspx?SN=NYU7262002047&options=all");
		expect(res.headers.get("content-length")).toBe(String("GET OPTION FROM: NYU7262002047\nStamp=0\n".length));
		expect(res.headers.get("transfer-encoding")).toBeNull();
		expect(await res.text()).toMatch(/^GET OPTION FROM/);
	});
});

describe("Hi-Tech Gate is told its time zone, until the morning of 31 December 2026", () => {
	const GATE = "CGKK211162173";
	const at = (t, day = "30") => vi.setSystemTime(new Date(`2026-12-${day}T${t}+05:30`));
	const ask = async (serial, path = "getrequest", init = {}) => {
		const res = await forward(new Request(`http://adms.mannarubber.com/iclock/${path}?SN=${serial}`, init), SITE);
		return res.text();
	};
	beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
	afterEach(() => { vi.useRealTimers(); });

	test("the_gate_gets_the_zone_and_both_spellings_take_turns", async () => {
		answer({ body: "OK" });
		at("18:20:05");
		const first = await ask(GATE);
		at("18:21:05");
		const second = await ask(GATE);
		expect([first, second].sort()).toEqual([
			"C:5301:SET OPTION MachineTZ=+0530\n",
			"C:5302:SET OPTIONS MachineTZ=+0530\n",
		]);
	});

	test("it_is_sent_once_a_minute_however_fast_the_gate_asks", async () => {
		answer({ body: "OK" });
		at("18:30:01");
		expect(await ask(GATE)).toMatch(/^C:530/);
		at("18:30:02");
		expect(await ask(GATE)).toBe("OK");
		at("18:31:20");
		expect(await ask(GATE)).toBe("OK");
	});

	test("no_other_machine_is_ever_sent_a_command", async () => {
		answer({ body: "OK" });
		at("18:40:01");
		for (const sn of ["CGKK211561350", "NYU7262002047", "6426150300688", "6426150300692", "", GATE + "0"]) {
			expect(await ask(sn), sn).toBe("OK");
		}
	});

	test("a_post_of_punches_and_a_handshake_keep_the_sites_own_answer", async () => {
		at("18:50:01");
		answer({ body: "OK" });
		expect(await ask(GATE, "cdata", { method: "POST", body: "1\t2026-12-30 18:00:00\t0\n" })).toBe("OK");
		expect(await ask(GATE, "devicecmd", { method: "POST", body: "ID=5301&Return=0" })).toBe("OK");
		answer({ body: "GET OPTION FROM: X\n" });
		expect(await ask(GATE, "cdata")).toBe("GET OPTION FROM: X\n");
	});

	test("a_site_that_failed_is_not_covered_up_with_a_command", async () => {
		answer({ body: "ERROR: not stored\n", status: 500 });
		at("18:55:01");
		expect(await ask(GATE)).toBe("ERROR: not stored\n");
	});

	test("it_stops_by_itself_and_nothing_in_the_request_reaches_the_text", async () => {
		answer({ body: "OK" });
		at("19:00:01");
		expect(await ask(GATE + "&cmd=CLEAR%20LOG")).toMatch(/^C:530[12]:SET OPTIONS? MachineTZ=\+0530\n$/);
		at("07:00:01", "31");
		expect(await ask(GATE)).toBe("OK");
	});
});
