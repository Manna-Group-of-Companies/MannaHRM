import { plainName } from "@/lib/sitename";
import axios from "axios";

/* ---------------------------------------------------------------------------
   The one way this app talks to anything, and the thing it talks to is the
   ERPNext site.

   There is no server of ours in between. **ERPNext is the server** — the
   doctypes are the schema, its roles are the permissions, and the rules that
   decide what somebody is paid are Server Scripts in `manna_hr/` running on the
   site's own clock (CLAUDE.md §1). A process of ours in the middle would be a
   second place for those rules to be half-stated, and it held a System Manager
   token to do it, which is the thing that made the old `app/serve.py` read-only
   by necessity rather than by choice.

   So: the browser holds the person's own Frappe session, every read and write
   is logged on the site as *them*, and what they may do is what their roles
   say. Nothing here is a security boundary and nothing here pretends to be. A
   rule enforced in this file would be a rule anybody with this file could skip.

   **One origin, and it has to be.** Frappe pins its CORS header to its own
   origin, so a page anywhere else is refused before ERPNext ever sees the
   request — and a cross-origin request would not carry the session cookie
   anyway. In development Vite proxies `/api`, `/app`, `/files` and `/private`
   to the site and rewrites the cookie for localhost; in production this bundle
   is served *by* the site, so the page and the API are one origin for real.
   Which is why `baseURL` is relative and always will be: an absolute URL here
   is that arrangement coming undone.
   --------------------------------------------------------------------------- */

const dt = (label) => encodeURIComponent(label);

export const http = axios.create({
	/* Relative, always. See above. */
	baseURL: "",
	/* The session cookie is the credential. Without this axios drops it and
	   every read comes back as Guest, which reads on screen as a site with no
	   employees rather than as a page that is not signed in. */
	withCredentials: true,
	headers: { Accept: "application/json" },
	timeout: 30000,
});

/** Where the desk lives, for the New / Edit / Delete links that open a form
    over there.

    In production this bundle is served by the site, so the desk is this same
    origin and no configuration is involved. In development the page is on
    :5173 and the site is behind the proxy, so a link has to name it outright —
    `VITE_DESK_URL` in `client/.env`. An install that must not send anybody to
    the desk sets it to `-` and those controls go quiet with the reason on them. */
const DESK = String(import.meta.env.VITE_DESK_URL || "").trim().replace(/\/+$/, "");

export async function deskBase() {
	if (DESK === "-") return "";
	return DESK || window.location.origin;
}

/** An error that still knows what the site answered. 401/403 is "sign in" or
    "not allowed", 404 is missing, 417 is Frappe's validation refusal — and it
    is also what an unknown field comes back as, which the fallback reads in
    load.js depend on. */
export class ApiError extends Error {
	constructor(message, status, excType) {
		super(message);
		this.name = "ApiError";
		this.status = status;
		this.excType = excType;
	}
}

/** Frappe puts the readable half of an error in `_server_messages` (a JSON
    string of JSON strings) and the traceback in `exception`. */
function reason(e) {
	const d = e?.response?.data;
	if (!d || typeof d !== "object") return e?.message || String(e);
	const msgs = [];
	if (typeof d._server_messages === "string") {
		try {
			for (const m of JSON.parse(d._server_messages)) {
				try { msgs.push(String(JSON.parse(m).message)); } catch { msgs.push(String(m)); }
			}
		} catch { /* not the usual shape */ }
	}
	if (typeof d.message === "string" && d.message) msgs.push(d.message);
	if (!msgs.length && typeof d.exception === "string") msgs.push(d.exception.trim().split("\n").pop());
	if (!msgs.length && d.exc_type) msgs.push(String(d.exc_type));
	return plainName(msgs.join(" ").replace(/<[^>]+>/g, "") || e?.message || String(e));
}

/* ---------------------------------------------------------------------------
   The CSRF token.

   Frappe refuses any session write that arrives without one. It belongs to the
   session rather than to the page, so it cannot be bundled and it changes when
   somebody signs in again — which is the whole reason this is three functions
   rather than a constant.

   Two ways of getting it, because neither is present on every version. The
   whitelisted method is the clean one; the desk page carries the token in its
   bootinfo and always has, and is reachable here because `/app` is one origin
   with this page — proxied in development and by the Cloudflare Worker, and
   served by the site at `/hr`. So is `/desk`, which is where `/app` now
   redirects on this site's Frappe; every one of those forwards both.

   A token that could not be fetched is not fatal: a site running with
   `ignore_csrf` writes perfectly well without one, and a site that does not
   refuses the first write with a message saying so — at which point `retry`
   below fetches a token and sends it again. Nothing is lost by that ordering
   because Frappe raises the CSRF failure before the request does anything.
   --------------------------------------------------------------------------- */

let csrf = "";

const UNSAFE = new Set(["post", "put", "patch", "delete"]);

async function fetchCsrf() {
	/* Set on `window` when this bundle is served from inside a Frappe page,
	   which is the production shape and costs nothing to check first. */
	const booted = window.frappe?.csrf_token;
	if (booted) return String(booted);

	/* Whitelisted on some versions and not on this site — checked against
	   `mannarubber.m.frappe.cloud` on 5 September 2026, which answered
	   "Function frappe.sessions.get_csrf_token is not whitelisted". Tried first
	   anyway because it is one request and it is the only way that does not
	   depend on the desk being reachable. */
	try {
		const r = await axios.get("/api/method/frappe.sessions.get_csrf_token", {
			withCredentials: true,
		});
		if (typeof r.data?.message === "string" && r.data.message) return r.data.message;
	} catch { /* not on this version */ }

	/* The desk's bootinfo, which has carried the token in every version. Guest
	   gets a redirect to the sign-in page and no token, which is the right
	   answer — there is nothing to protect until somebody is signed in. */
	try {
		const r = await axios.get("/app", { withCredentials: true, responseType: "text" });
		const m = /csrf_token"?\s*[:=]\s*"([^"]+)"/.exec(String(r.data));
		if (m) return m[1];
	} catch { /* the desk is not reachable from here */ }

	return "";
}

/** Fetched once and remembered. Cleared on sign-in and sign-out, because the
    token is the session's and a stale one is refused exactly like none. */
async function ensureCsrf() {
	if (!csrf) csrf = await fetchCsrf();
	return csrf;
}

http.interceptors.request.use(async (config) => {
	if (!UNSAFE.has(String(config.method || "get").toLowerCase())) return config;
	const token = await ensureCsrf();
	if (token) config.headers["X-Frappe-CSRF-Token"] = token;
	return config;
});

/** Frappe's own words for the guard, which is the only way to tell a token that
    is missing from a permission that is genuinely absent. */
const CSRF_REFUSAL = /csrf/i;

http.interceptors.response.use(
	(r) => r,
	async (e) => {
		const status = e?.response?.status;
		const body = e?.response?.data;

		/* One retry, and only for the token. The site refused this before doing
		   anything — the check runs before the request is handled — so nothing was
		   created, changed or deleted and sending it again is safe. A retry after
		   any other 403 would not be. */
		if ((status === 400 || status === 403)
			&& !e.config?._csrfRetried
			&& CSRF_REFUSAL.test(JSON.stringify(body ?? ""))) {
			csrf = "";
			const token = await ensureCsrf();
			if (token) {
				e.config._csrfRetried = true;
				e.config.headers["X-Frappe-CSRF-Token"] = token;
				return http.request(e.config);
			}
		}

		/* A session that ended — expired, or ended by the same login signing in
		   somewhere else — comes back as Guest, and a Guest's call to a method
		   gets Frappe's "not whitelisted … Login to access", which read on 30
		   November 2026 as a fault in the button. So any 403 asks who is signed
		   in, once, and Guest is said as what it is and sends the page to the
		   sign-in form. Never for the question itself, which answers Guest
		   with a 403 of its own. */
		if (status === 403 && !String(e.config?.url || "").includes(WHOAMI)) {
			const who = await whoami().catch(() => "");
			if (who === "Guest") {
				for (const fn of [...signedOutListeners]) {
					try { fn(); } catch { /* a listener never turns this into another error */ }
				}
				return Promise.reject(new ApiError(SIGNED_OUT, 403, "SessionEnded"));
			}
		}

		return Promise.reject(new ApiError(reason(e), status, body?.exc_type));
	},
);

/** What a call says when the session has ended. */
export const SIGNED_OUT = "You are signed out. Sign in again.";

const WHOAMI = "/api/method/frappe.auth.get_logged_user";
const signedOutListeners = new Set();

/** `fn` runs when a refused call turns out to be a session that has ended.
    Returns the function that stops it. */
export function onSignedOut(fn) {
	signedOutListeners.add(fn);
	return () => signedOutListeners.delete(fn);
}

/* ---------------------------------------------------------------------------
   Session — Frappe's own three.

   The password crosses this wire once, to the site, over the same origin the
   page came from. Nothing of it is kept here: what the browser holds afterwards
   is the site's `sid` cookie, which is `HttpOnly` and so is not readable from
   this file either.
   --------------------------------------------------------------------------- */

/** Who the session belongs to — "Guest" when nobody is signed in.

    Frappe does not answer this one for Guest: `frappe.auth.get_logged_user` is
    not whitelisted for them, so a browser with no session gets 403 rather than
    the word "Guest". That is not a failure and must not be reported as one —
    the sign-in screen is the correct answer to it. Anything else is a real
    failure and is thrown, so "the site is down" and "you are not signed in"
    stay two different things on screen. */
export async function whoami() {
	try {
		const r = await http.get(WHOAMI);
		return r.data?.message || "Guest";
	} catch (e) {
		if (e.status === 401 || e.status === 403) return "Guest";
		throw e;
	}
}

/** The signed-in person as the site names them — first name, full name and
    photograph off their own User record — for the account button. Null on any
    failure: the button then shows the login, never somebody else's name. */
export async function whoIs(user) {
	if (!user) return null;
	try {
		const r = await http.get("/api/method/frappe.client.get_value", {
			params: { doctype: "User", filters: JSON.stringify({ name: user }), fieldname: JSON.stringify(["first_name", "full_name", "user_image"]) },
		});
		const m = r.data?.message;
		return m && typeof m === "object" ? { first_name: m.first_name || "", full_name: m.full_name || "", user_image: m.user_image || "" } : null;
	} catch {
		return null;
	}
}

/** Whether the signed-in person may `perm` a document, in the site's own words.

    For drawing controls only — a button hidden here is a courtesy, and the
    write it would have made is still refused or allowed by the site. Rounds to
    `false` on any failure: showing an editor to somebody the site will refuse
    costs them a form's worth of work, hiding it from an admin costs a reload. */
export async function canDo(doctype, name = "", perm = "write") {
	try {
		const r = await http.get("/api/method/frappe.client.has_permission", {
			params: { doctype, docname: name, perm_type: perm },
		});
		return r.data?.message?.has_permission === true;
	} catch {
		return false;
	}
}

/** Whether this login is an admin, for the menus: somebody the site lets create
    an Employee. HR User, HR Manager and System Manager can; a login holding only
    the Employee role cannot. A failed check is `false` — the narrower menu. */
export const isAdmin = () => canDo("Employee", "", "create");

/** Sign in with an ERPNext user. Everything the dashboard reads and writes
    afterwards runs under that user's roles, which is the whole security model. */
export async function login(usr, pwd) {
	await http.post("/api/method/login", { usr, pwd },
		{ headers: { "Content-Type": "application/json" } });
	/* The old session's token is not this session's. Cleared before the first
	   read rather than after the first refused write. */
	csrf = "";
	return whoami();
}

export async function logout() {
	await http.post("/api/method/logout").catch(() => {});
	csrf = "";
}

/* ---------------------------------------------------------------------------
   Reads
   --------------------------------------------------------------------------- */

/** One GET. Params are serialised the way Frappe wants them. */
export async function api(path, params) {
	const r = await http.get(path, { params });
	return r.data;
}

/* Frappe pages at whatever `limit_page_length` says; the loop stops at the
   first short page. Kept in one place because getting the last page wrong
   shows up as a headcount quietly 100 short rather than as an error.

   `size` is for the few reads that are big by nature — a month of everybody's
   punches is thousands of rows, and at 100 a page that is dozens of requests
   against a site with a daily compute limit.

   `orFilters` is Frappe's own `or_filters`, ANDed with `filters` as a group —
   for a read like "these thirteen Sundays", which is one request this way and
   thirteen otherwise. */
export async function listAll(label, fields, filters, size = 100, orFilters = null) {
	let out = [];
	let start = 0;
	for (;;) {
		const p = {
			fields: JSON.stringify(fields),
			limit_page_length: size,
			limit_start: start,
		};
		if (filters) p.filters = JSON.stringify(filters);
		if (orFilters) p.or_filters = JSON.stringify(orFilters);
		const page = (await api("/api/resource/" + dt(label), p)).data || [];
		out = out.concat(page);
		if (page.length < size) return out;
		start += size;
	}
}

/** One whole document, child tables included, or null if it cannot be read. */
export async function getDoc(label, name) {
	return api(`/api/resource/${dt(label)}/${encodeURIComponent(name)}`)
		.then((r) => r.data ?? null)
		.catch(() => null);
}

/* ---------------------------------------------------------------------------
   Writes — as the signed-in user, under the site's own permissions.

   **Nothing here submits anything.** Not because this file refuses to — it is a
   client, and a client that refuses is a client somebody can skip — but because
   no screen sends a `docstatus` through it, and a document created without one
   is a draft. Submitting decides that somebody is paid, and it is done on the
   desk where the validation and the audit trail are.

   **One exception, and it is in `api/crud.js`, not here:** Submit Attendance
   submits and cancels `Attendance Submission`, because submitting it is the
   whole of what that page is for. It can, because that doctype's controller —
   not the page — is what checks the month and freezes it (manna_hr/freeze.py).
   The other two are below, each on a short list: `apiCreateSubmitted` and
   `apiDecide`.
   --------------------------------------------------------------------------- */

/** One field change. Frappe's PUT is a partial update; a submitted document
    refuses fields not marked allow-on-submit, with 417.
    @returns {Promise<{ok: boolean, error?: string, status?: number}>} */
export async function apiWrite(label, name, patch) {
	try {
		await http.put(`/api/resource/${dt(label)}/${encodeURIComponent(name)}`, patch, {
			headers: { "Content-Type": "application/json" },
		});
		return { ok: true };
	} catch (e) {
		return { ok: false, error: e.message, status: e.status };
	}
}

/** Create one document. Throws rather than returning `{ok}`: a save is several
    documents in order, and the second must not be attempted when the first was
    refused. */
export async function apiCreate(label, doc) {
	const body = { ...doc };
	delete body.doctype;
	/* Said outright rather than left to the default. A document created without
	   a docstatus is a draft either way, and a screen that grew a `docstatus`
	   field by accident would otherwise submit one. */
	body.docstatus = 0;
	const r = await http.post(`/api/resource/${dt(label)}`, body, {
		headers: { "Content-Type": "application/json" },
	});
	return r.data?.data ?? r.data;
}

/** Remove one document. The site's link validation refuses a master that
    anything still points at, with the count in the message. */
/** Create a document **submitted** — for seven doctypes only.

    Shift Assignment (16 Sep 2026): a draft assignment rosters nobody, so
    creating one and leaving it would read as done and change nothing, which is
    the worst of the outcomes.

    Salary Structure and Salary Structure Assignment (2 Oct 2026, Payroll →
    Salary Setup): a draft of either gives nobody a structure, so it would read
    as done and change nothing. The base pay and the rates are what HR typed;
    hrms's own checks (company, dates, overlap) run on the site.

    Leave Policy and Leave Policy Assignment (24 Sep 2026, Give monthly leave):
    the same shape. A draft policy grants nothing and a draft assignment creates
    no allocation, so a person "given" leave that way still has every
    application refused. **These do touch pay** — paid leave is paid — which is
    why the amount is not in the document sent: it is the policy's twelve a
    year, turned into one a month by hrms on the site, and the allocation
    submit creates is hrms's own arithmetic. The site validates roles (HR User
    and HR Manager) and overlaps. Throws what the site said.

    Leave Application (3 Oct 2026, the office absence rule — api/absencerule.js):
    one approved day of Casual Leave for an office employee's first absence in
    a month. Created and submitted in one request, because a draft that
    reached the site and then failed to submit would be an application nobody
    raised sitting in somebody's queue. hrms checks the balance and overlapping
    leave on the site, and marks the day On Leave itself.

    Leave Adjustment (3 Oct 2026, Sunday leave — api/sundayleave.js): the days
    an office employee's worked Sundays add to their Casual Leave. A draft
    adjustment adds nothing, and hrms allows one submitted adjustment per
    allocation, so it is created submitted, and replaced by cancel-and-amend
    when the total changes. */
/* Employee Onboarding and Employee Separation (29 Oct 2026): hrms makes a
   checklist's Tasks on submit, so a draft one ticks nothing (lib/boarding.js). */
const SUBMITTED_FROM_HERE = new Set(["Shift Assignment", "Leave Policy", "Leave Policy Assignment", "Salary Structure", "Salary Structure Assignment", "Leave Application", "Leave Adjustment",
	"Employee Onboarding", "Employee Separation"]);

export async function apiCreateSubmitted(label, doc) {
	if (!SUBMITTED_FROM_HERE.has(label)) throw new Error(`${label} is not created submitted from here.`);
	const body = { ...doc, docstatus: 1 };
	delete body.doctype;
	const r = await http.post(`/api/resource/${dt(label)}`, body, {
		headers: { "Content-Type": "application/json" },
	});
	return r.data?.data ?? r.data;
}

/** Decide a request: set its status and submit it — for one doctype only.

    Leave Application (25 Sep 2026): **deciding leave is a submit in hrms.** A
    draft is Open; Approved and Rejected only take effect submitted, and hrms
    refuses to submit one that is still Open. So this does what the desk's own
    Submit button does — `savedocs` with the whole document — and hrms's
    controller runs on it there: the balance, overlapping leave, the
    approver's roles and HR Settings' self-approval rule are all checked on the
    site, and an approval books the leave ledger and marks the days On Leave.
    One request, so a refused submit leaves the status as it was. Throws what
    the site said. */
const DECIDED_FROM_HERE = new Set(["Leave Application"]);

export async function apiDecide(label, name, status) {
	if (!DECIDED_FROM_HERE.has(label)) throw new Error(`${label} is not decided from here.`);
	const doc = await getDoc(label, name);
	if (!doc) throw new Error(`${name} could not be read from the site.`);
	if (Number(doc.docstatus) !== 0) throw new Error(`${name} is already ${doc.status || "decided"}.`);
	return apiCall("frappe.desk.form.save.savedocs", { doc: JSON.stringify({ ...doc, status }), action: "Submit" });
}

/** Submit a draft that already exists — for one doctype only.

    Payroll Entry (29 Sep 2026): **submitting one pays nobody.** hrms's
    `on_submit` makes a draft Salary Slip for each person on it, and a draft
    slip books nothing and can be deleted by cancelling the entry. The step
    that pays — submitting the slips, which books the salary to the ledger —
    is Finalize, and it stays on the desk with the other submits that decide
    somebody's pay — except Transferred on Bank Transfer (22 October 2026),
    which submits them through the entry's own `submit_salary_slips`
    (api/payroll.js), never through here. `savedocs` with the whole document, the way the desk's own
    Submit button sends it, so hrms's own checks run: the employees, the
    accounts, an overlapping run. Throws what the site said.

    Additional Salary (2 Oct 2026, the Payroll page): an advance, a loan
    instalment or a bonus is entered on the website and has to be submitted
    before a slip picks it up. Submitting one books nothing and pays nobody — it
    only says what the next slip for that month will carry — and cancelling it
    on the site takes it back. */
const SUBMITTED_HERE = new Set(["Payroll Entry", "Additional Salary"]);

export async function apiSubmitDraft(label, name) {
	if (!SUBMITTED_HERE.has(label)) throw new Error(`${label} is not submitted from here.`);
	const doc = await getDoc(label, name);
	if (!doc) throw new Error(`${name} could not be read from the site.`);
	if (Number(doc.docstatus) !== 0) throw new Error(`${name} is already submitted.`);
	return apiCall("frappe.desk.form.save.savedocs", { doc: JSON.stringify(doc), action: "Submit" });
}

/** A whitelisted method on one saved document, the way the desk's buttons call
    them. Returns the whole answer — `message`, and `docs` holding the document
    as the method left it, which is not saved unless the method saved it. */
export async function apiDocMethod(label, name, method, args) {
	const r = await http.post("/api/method/run_doc_method", { dt: label, dn: name, method, args }, {
		headers: { "Content-Type": "application/json" },
	});
	return r.data || {};
}

export async function apiDelete(label, name) {
	await http.delete(`/api/resource/${dt(label)}/${encodeURIComponent(name)}`);
}

/** One whitelisted method, POSTed. Throws, like apiCreate. */
export async function apiCall(method, body) {
	const r = await http.post(`/api/method/${method}`, body, {
		headers: { "Content-Type": "application/json" },
	});
	return r.data?.message;
}

/* ---------------------------------------------------------------------------
   Attachments
   --------------------------------------------------------------------------- */

/** One scan, filed against a record and optionally against a field.

    Frappe's own upload endpoint, in Frappe's own shape: multipart, with the
    target as fields in the body rather than in the query string. `FormData`
    sets the boundary itself, which is why no `Content-Type` is given here —
    writing that header by hand is the one way to break a multipart body.

    **`is_private` is 1 every time and there is no other branch.** A document
    scan is somebody's passport; a public file in Frappe is served to anyone who
    guesses the URL, with no session behind it at all.

    @returns {Promise<object>} the File row, as the site stored it */
export async function apiUpload(file, { doctype, name, field, optimize = false }) {
	const form = new FormData();
	form.append("file", file, file.name || "upload");
	form.append("is_private", "1");
	form.append("doctype", doctype);
	form.append("docname", name);
	/* Left off rather than sent empty when there is no field: a letter belongs
	   to the person, not to one box on their record, and `fieldname: ""` is a
	   request to file it against a field named "". */
	if (field) form.append("fieldname", field);
	/* Frappe's optimiser re-encodes what it is given. A scan is evidence of a
	   document, and re-encoding one to save bandwidth is the sort of quiet loss
	   that is only noticed when somebody needs to read a serial number — so it is
	   off unless asked for. A profile photograph is the one caller that asks: it
	   is drawn five centimetres wide, and a phone's twelve megapixels of it is a
	   download on every open of the record. */
	form.append("optimize", optimize ? "1" : "0");

	const r = await http.post("/api/method/upload_file", form, {
		/* A scan is bigger than anything else this app sends. The default half
		   minute is for a site that has stopped answering, not for an upload that
		   is still going. */
		timeout: 120000,
	});
	return r.data?.message ?? r.data;
}

/** One scan removed — deleting the File row removes the bytes. */
export async function apiDeleteFile(name) {
	await http.delete("/api/resource/File/" + encodeURIComponent(name));
}
