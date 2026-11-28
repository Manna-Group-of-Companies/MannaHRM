import { useEffect, useState } from "react";

import { apiCall } from "@/api/client";
import { EmptyState, Pill } from "@/components/kit/ui";
import { KitModal, ModalFoot, toast } from "@/components/kit/overlay";

/* Employee Profile → Apps & access (27 October 2026, asked for by HR): every
   app this person's one ERPNext login opens, each with its own switch. What a
   switch writes, and who may flip it, is decided by the site —
   manna_hr/appaccess.py — so this page only asks and draws the answer. Shown to
   HR Manager and System Manager alone (`can_manage`). */

const why = (e) => String(e?.message || e || "The site would not do that.").slice(0, 240);

export const loadAccess = (employee) => apiCall("manna_hr.appaccess_site.get_access", { employee });
const setAccess = (employee, key, value) => apiCall("manna_hr.appaccess_site.set_access", { employee, key, value });
const allowPhone = (employee) => apiCall("manna_hr.appaccess_site.allow_phone_punch", { employee });
const setAppPassword = (employee, password) => apiCall("manna_hr.appaccess_site.set_app_password", { employee, password });
const changeAppEmail = (employee, email) => apiCall("manna_hr.appaccess_site.change_app_email", { employee, email });

/* The early, kind copies of manna_hr/appaccess.py password_problem and
   email_problem. The site decides. */
const passwordProblem = (p) => (String(p || "").length < 6 ? "The app password needs at least 6 characters." : "");
function emailProblem(e) {
	const t = String(e || "").trim().toLowerCase();
	if (!t) return "Type an email.";
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return `${t} is not an email address.`;
	if (t.endsWith(".invalid")) return `${t} never receives mail, and the Manna HR app does not sign in with it.`;
	return "";
}

const isPhone = (method) => method === "Mobile App" || method === "Both";
/** Already on a phone method, so the button only makes the app its own login. */
const appLoginOnly = (phone) => Boolean(phone.make_app_login) && isPhone(phone.method);

const optLabel = (o) => (typeof o === "string" ? o : o.label);
const optValue = (o) => (typeof o === "string" ? o : o.value);

export default function AppAccess({ emp }) {
	const [st, setSt] = useState({ state: "loading", data: null, err: "" });
	const [busy, setBusy] = useState("");
	const [ask, setAsk] = useState(null);

	useEffect(() => {
		let dead = false;
		setSt({ state: "loading", data: null, err: "" });
		loadAccess(emp)
			.then((data) => { if (!dead) setSt({ state: "ok", data, err: "" }); })
			.catch((e) => { if (!dead) setSt({ state: "error", data: null, err: why(e) }); });
		return () => { dead = true; };
	}, [emp]);

	async function phoneOn() {
		setAsk(null);
		setBusy("phone");
		try {
			const data = await allowPhone(emp);
			setSt({ state: "ok", data, err: "" });
			toast("Phone punch allowed.");
		} catch (e) {
			toast(why(e));
		}
		setBusy("");
	}

	async function change(key, value) {
		setAsk(null);
		setBusy(key);
		try {
			const data = await setAccess(emp, key, value);
			setSt({ state: "ok", data, err: "" });
			toast("Access changed.");
		} catch (e) {
			toast(why(e));
		}
		setBusy("");
	}

	/** Set password or Change email on the app login: the site judges, and
	    answers the tab as it now is. */
	async function editLogin(kind, value) {
		setBusy(kind);
		try {
			const data = kind === "password" ? await setAppPassword(emp, value) : await changeAppEmail(emp, value.trim().toLowerCase());
			setSt({ state: "ok", data, err: "" });
			setAsk(null);
			toast(kind === "password" ? "App password set." : "App email changed.");
		} catch (e) {
			setAsk((a) => (a ? { ...a, err: why(e) } : a));
		}
		setBusy("");
	}

	if (st.state === "loading") return <EmptyState title="Reading access…" />;
	if (st.state === "error") return <EmptyState title="Access could not be read">{st.err}</EmptyState>;
	const { login, why: locked, apps, phone, app_login: appLogin = "", app_why: appWhy = "" } = st.data || {};
	const appCard = appLogin ? (
		<AppLogin login={appLogin} locked={appWhy} busy={busy === "password" || busy === "email"}
			onAsk={(key) => setAsk({ key, value: "", err: "" })} />
	) : null;
	/* One Frappe login is one email and one password in every app it opens.
	   When the app login is their own login on User ID, Set password and
	   Change email change it in all of those too, so the dialog names them.
	   A login of its own beside theirs (App Login) opens the Manna HR app
	   alone. */
	const alsoOpens = appLogin && appLogin === login
		? (apps || []).filter((a) => a.on && a.key !== "login" && a.key !== "hr_app").map((a) => a.label)
		: [];
	const loginAsk = ask?.key === "password" || ask?.key === "email" ? (
		<EditLogin kind={ask.key} login={appLogin} also={alsoOpens} value={ask.value} err={ask.err} busy={busy === ask.key}
			onChange={(value) => setAsk({ ...ask, value, err: "" })}
			onSave={() => {
				const bad = ask.key === "password" ? passwordProblem(ask.value) : emailProblem(ask.value);
				if (bad) setAsk({ ...ask, err: bad });
				else void editLogin(ask.key, ask.value);
			}}
			onClose={() => setAsk(null)} />
	) : null;
	const phoneCard = phone ? (
		<PhonePunch phone={phone} locked={login ? locked : ""} busy={busy === "phone"}
			onAsk={() => setAsk({ key: "phone" })} />
	) : null;
	const phoneAsk = ask?.key === "phone" ? (
		<KitModal title={appLoginOnly(phone) ? "Make app login?" : "Allow phone punch?"} onClose={() => setAsk(null)}>
			<form noValidate onSubmit={(e) => { e.preventDefault(); void phoneOn(); }}>
				<ul style={{ margin: "0 0 12px", paddingLeft: 18, lineHeight: 1.6 }}>
					{isPhone(phone.method) ? null : (
						<li>Punch Method: <b>{phone.method || "not set"}</b> → <b>Both</b>. The machine keeps working.</li>
					)}
					{phone.make_login ? (
						<li>
							{phone.stand_in
								? <>A new login is made with the Employee role. The record has no email, so the site names it <b>{phone.login}</b>, an address that never receives mail.</>
								: <>A new login <b>{phone.login}</b> is made with the Employee role.</>}
							{" "}They sign in to the Manna HR app with <b>{phone.login}</b> and their date of birth (DDMMYYYY).
						</li>
					) : phone.make_app_login ? (
						<>
							<li>A new login is made for the Manna HR app, with the Employee role. They sign in to it with <b>{phone.sign_in_as}</b> and their date of birth (DDMMYYYY).</li>
							{phone.free_username ? (
								<li>Their own login <b>{phone.own_login}</b> keeps its password. Its user name <b>{phone.sign_in_as}</b> moves to the app login, and every other app still signs in with its email.</li>
							) : (
								<li>Their own login <b>{phone.own_login}</b> is not changed: every other app still signs in with its email and its own password.</li>
							)}
						</>
					) : (
						<li>Their login <b>{phone.login}</b> is linked. They sign in as <b>{phone.sign_in_as}</b>.</li>
					)}
				</ul>
				<ModalFoot ok={appLoginOnly(phone) ? "Make app login" : "Allow phone punch"} onCancel={() => setAsk(null)} busy={busy === "phone"} />
			</form>
		</KitModal>
	) : null;
	if (!login) {
		return (
			<div>
				{phoneCard}
				{appCard}
				<EmptyState title="No login">This employee has no login on the site.</EmptyState>
				{phoneAsk}
				{loginAsk}
			</div>
		);
	}

	return (
		<div>
			{phoneCard}
			{appCard}
			<p style={{ margin: "0 0 12px" }}><b>{login}</b>{locked ? <small style={{ display: "block", color: "rgb(var(--ink-3))" }}>{locked}</small> : null}</p>
			<table className="k-rt" aria-label="Apps & access">
				<thead><tr>{["App", "Access", ""].map((c, i) => <th key={i}><span>{c}</span></th>)}</tr></thead>
				<tbody>
					{apps.map((a) => {
						const fixed = a.kind === "desk" || a.kind === "follows_login";
						const chosen = a.options.find((o) => optValue(o) === a.value);
						return (
							<tr key={a.key}>
								<td className="k-title-cell"><b>{a.label}</b></td>
								<td data-label="Access">
									{a.on ? <Pill status="Active">On{chosen ? ` · ${optLabel(chosen)}` : ""}</Pill> : <Pill status="Suspended">Off</Pill>}
								</td>
								<td data-label="">
									{locked || fixed ? null : a.options.length ? (
										<select aria-label={`${a.label} access`} value={a.value} disabled={busy === a.key}
											onChange={(e) => change(a.key, e.target.value)}>
											<option value="">Off</option>
											{a.options.map((o) => <option key={optValue(o)} value={optValue(o)}>{optLabel(o)}</option>)}
										</select>
									) : (
										<button type="button" className={`k-btn k-btn-sm ${a.on ? "k-btn-line" : "k-btn-ink"}`}
											aria-label={`${a.on ? "Turn off" : "Turn on"} ${a.label}`} disabled={busy === a.key}
											onClick={() => (a.key === "login" && a.on ? setAsk(a) : change(a.key, !a.on))}>
											{a.on ? "Turn off" : "Turn on"}
										</button>
									)}
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
			{phoneAsk}
			{loginAsk}
			{ask && ask.key === "login" ? (
				<KitModal title="Turn off the login?" onClose={() => setAsk(null)}>
					<form noValidate onSubmit={(e) => { e.preventDefault(); void change("login", false); }}>
						<p style={{ margin: "0 0 12px" }}>{login} will be signed out of every app and website.</p>
						<ModalFoot ok="Turn off" danger onCancel={() => setAsk(null)} busy={busy === "login"} />
					</form>
				</KitModal>
			) : null}
		</div>
	);
}

/** Phone punch (25 November 2026, asked for by HR): somebody who punches on
    the machine can punch on the phone as well. What it needs and what it does
    are the site's answer (manna_hr/appaccess.py phone_punch); this draws it
    and offers the one button. */
function PhonePunch({ phone, locked, busy, onAsk }) {
	const { on, method, sign_in_as: as, problems = [], warnings = [], make_app_login: second } = phone;
	/* The button writes the app's own login, never the person's — except when
	   their user name moves off it (`free_username`), which the site judges
	   like any change to that login. `locked` is the site's word on it. */
	const blocked = Boolean(locked) && Boolean(phone.free_username);
	const offer = !blocked && (!on || second);
	return (
		<section aria-label="Phone punch" style={{ border: "1px solid rgb(var(--line))", borderRadius: 14, padding: "14px 16px", margin: "0 0 16px" }}>
			<div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
				<div style={{ flex: "1 1 220px" }}>
					<b>Phone punch</b>{" "}
					{on ? <Pill status="Active">On · {method}</Pill> : <Pill status="Suspended">Off</Pill>}
					<small style={{ display: "block", color: "rgb(var(--ink-3))", marginTop: 4 }}>
						{on && second
							? <>Signs in to the Manna HR app with their own login, <b>{phone.own_login || phone.own_sign_in_as}</b>.</>
							: on && phone.stand_in
								/* App 2.1.5 signs in with an email only, and refuses these. */
								? <>Their app login <b>{phone.login}</b> has no email, so the Manna HR app cannot sign in with it.</>
								: on
									? <>Signs in to the Manna HR app with <b>{phone.login || as}</b>.</>
								: <>Punches on <b>{method || "nothing set"}</b>.</>}
					</small>
				</div>
				{offer ? (
					<button type="button" className={`k-btn k-btn-sm ${on ? "k-btn-line" : "k-btn-ink"}`} disabled={busy || problems.length > 0} onClick={onAsk}>
						{busy ? "Allowing…" : appLoginOnly(phone) ? "Make app login" : "Allow phone punch too"}
					</button>
				) : null}
			</div>
			{(!on || second) && problems.length ? (
				<ul style={{ margin: "10px 0 0", paddingLeft: 18, color: "rgb(var(--bad))" }}>
					{problems.map((p) => <li key={p}>{p}</li>)}
				</ul>
			) : null}
			{warnings.length ? (
				<ul style={{ margin: "10px 0 0", paddingLeft: 18, color: "rgb(var(--ink-3))" }}>
					{warnings.map((w) => <li key={w}>{w}</li>)}
				</ul>
			) : null}
		</section>
	);
}

/** The login the Manna HR app signs in with (manna_hr/appaccess.py
    app_login_of), with HR's Set password and Change email (28 November 2026).
    `locked` is the site's word on whether this HR login may write it. */
function AppLogin({ login, locked, busy, onAsk }) {
	return (
		<section aria-label="App login" style={{ border: "1px solid rgb(var(--line))", borderRadius: 14, padding: "14px 16px", margin: "0 0 16px" }}>
			<div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
				<div style={{ flex: "1 1 220px", minWidth: 0 }}>
					<b>App login</b>
					<small style={{ display: "block", color: "rgb(var(--ink-3))", marginTop: 4, overflowWrap: "anywhere" }}>{login}</small>
				</div>
				{locked ? null : (
					<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
						<button type="button" className="k-btn k-btn-sm k-btn-line" disabled={busy} onClick={() => onAsk("password")}>Set password</button>
						<button type="button" className="k-btn k-btn-sm k-btn-line" disabled={busy} onClick={() => onAsk("email")}>Change email</button>
					</div>
				)}
			</div>
			{locked ? <small style={{ display: "block", color: "rgb(var(--ink-3))", marginTop: 8 }}>{locked}</small> : null}
		</section>
	);
}

/** The dialog behind Set password and Change email. */
function EditLogin({ kind, login, also = [], value, err, busy, onChange, onSave, onClose }) {
	const pw = kind === "password";
	return (
		<KitModal title={pw ? "Set app password" : "Change app email"} onClose={onClose}>
			<form noValidate onSubmit={(e) => { e.preventDefault(); onSave(); }}>
				<p style={{ margin: "0 0 12px", overflowWrap: "anywhere" }}><b>{login}</b></p>
				{also.length ? (
					<p role="note" style={{ margin: "0 0 12px", color: "rgb(var(--bad))" }}>
						{pw ? "The new password is" : "The new email is"} also their sign-in for: <b>{also.join(", ")}</b>.
					</p>
				) : null}
				<div className={`k-field${err ? " k-bad" : ""}`} style={{ margin: "0 0 12px" }}>
					<label htmlFor="al-value">{pw ? "New password" : "New email"}</label>
					<input id="al-value" className="k-inp" type={pw ? "text" : "email"} autoComplete="off"
						value={value} onChange={(e) => onChange(e.target.value)} />
					{err ? <small className="k-err">{err}</small> : null}
				</div>
				<ModalFoot ok={pw ? "Set password" : "Change email"} onCancel={onClose} busy={busy} />
			</form>
		</KitModal>
	);
}

/** The Who card's Apps row: the names of the apps this login opens, from the
    same answer the Apps & access tab draws. Empty for a login with none. */
export function AppNames({ emp }) {
	const [names, setNames] = useState(null);
	useEffect(() => {
		let dead = false;
		setNames(null);
		loadAccess(emp)
			.then((d) => {
				if (dead) return;
				const on = (d?.apps || []).filter((a) => a.on && a.key !== "login");
				setNames(d?.login ? on.map((a) => a.label) : []);
			})
			.catch(() => { if (!dead) setNames(undefined); });
		return () => { dead = true; };
	}, [emp]);
	if (names === undefined) return null;
	return (
		<div className="profield long">
			<span className="k">Apps</span>
			<span className={names && names.length ? "v" : "v off"}>
				{names === null ? "…" : names.length ? names.join(" · ") : "none"}
			</span>
		</div>
	);
}
