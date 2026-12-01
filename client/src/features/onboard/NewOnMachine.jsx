import { useEffect, useState } from "react";
import { set } from "@/store";
import { NEW_EMP_BLANK } from "@/lib/newemp";
import { go } from "@/routes/router";
import { apiCall } from "@/api/client";
import { everyEmployee, knownKey, readKnown, sayKnown } from "@/api/knownpin";
import EmpPick from "@/components/EmpPick";
import { dmy, initials } from "@/lib/format";
import { likelyEmployees } from "@/lib/knownpin";
import { NAME, NUMBER, formLinkFor, isFormLink, shareText, submittedBy, whatsappLink } from "@/lib/formshare";
import { GOOGLE_CLIENT_ID, JOINING_FORM, JOINING_SHEET, loadGoogle, readGoogleSheet } from "@/lib/googlesheet";

/* The joining Form's pre-filled link; a build can name another
   (VITE_EMPLOYEE_FORM), and a link pasted at the prompt lasts the session —
   not localStorage, which lib/mode.js alone owns. */
let formLink = import.meta.env.VITE_EMPLOYEE_FORM || JOINING_FORM;

function askFormLink() {
	const got = window.prompt(`Google Form pre-filled link (Machine number = ${NUMBER}, Full name = ${NAME})`, formLink);
	if (got == null) return "";
	if (!isFormLink(got)) {
		window.alert(`That is not a Google Form pre-filled link with ${NUMBER} in it.`);
		return "";
	}
	formLink = got.trim();
	return formLink;
}

function shareForm(r) {
	const link = formLink || askFormLink();
	if (!link) return;
	const name = r.name_on_device || "";
	const text = shareText({ pin: r.pin, name, company: r.company }, formLinkFor(link, { pin: r.pin, name }));
	window.open(whatsappLink(text), "_blank", "noopener");
}

/* ---------------------------------------------------------------------------
   New on the machine — somebody enrolled on a fingerprint machine whom no
   Employee carries yet. Their punches wait on the site (`adms_site.py`), HR is
   notified once, and the notification opens this page. Creating the Employee
   with the machine number is what delivers the waiting punches: the site does
   that on save, not this file.
   --------------------------------------------------------------------------- */

/** Create Employee with what the machine knows, and the first punch as the
    date of joining — the earliest day anybody can say they were at work. */
export function toWizardFromMachine(r) {
	const blank = NEW_EMP_BLANK();
	set({ newemp: { ...blank, f: {
		...blank.f,
		company: r.company || "",
		custom_punch_method: "Fingerprint Machine",
		attendance_device_id: r.pin,
		first_name: r.first_name || "",
		last_name: r.last_name || "",
		date_of_joining: String(r.first || "").slice(0, 10),
	} } });
	go({ section: "employees", subtab: "new" });
}

export default function NewOnMachine() {
	const [st, setSt] = useState({ state: "loading", rows: [], err: "" });
	/* Who has sent the form back, read from its Sheet on a click: reading it
	   signs in to Google, and a popup outside a click is blocked. */
	const [sent, setSent] = useState({ state: "unread", by: {}, err: "" });
	useEffect(() => { if (GOOGLE_CLIENT_ID) loadGoogle().catch(() => {}); }, []);
	const checkForm = () => {
		setSent({ state: "reading", by: {}, err: "" });
		readGoogleSheet(JOINING_SHEET).then(
			(rows) => setSent({ state: "ok", by: submittedBy(rows), err: "" }),
			(e) => setSent({ state: "error", by: {}, err: String(e?.message || e) }),
		);
	};

	/* Which pins HR has said are somebody already on file (lib/knownpin.js).
	   Until it is read every card shows: hiding one on a guess would leave a
	   new person's punches waiting with nobody looking. */
	const [known, setKnown] = useState({});
	const [people, setPeople] = useState(null);
	const [marking, setMarking] = useState({ key: "", pick: "", busy: false, err: "" });
	const [showKnown, setShowKnown] = useState(false);

	useEffect(() => {
		let dead = false;
		apiCall("manna_hr.adms_site.new_on_machine")
			.then((rows) => {
				const list = Array.isArray(rows) ? rows : [];
				if (dead) return;
				setSt({ state: "ok", rows: list, err: "" });
				readKnown(list).then((k) => { if (!dead) setKnown(k); }, () => {});
			})
			.catch((e) => { if (!dead) setSt({ state: "error", rows: [], err: String(e?.message || e) }); });
		return () => { dead = true; };
	}, []);

	const startMarking = async (r) => {
		const k = knownKey(r.attendance_device, r.pin);
		setMarking({ key: k, pick: "", busy: !people, err: "" });
		let all = people;
		if (!all) {
			try {
				all = await everyEmployee();
				setPeople(all);
			} catch (e) {
				setMarking({ key: k, pick: "", busy: false, err: String(e?.message || e) });
				return;
			}
		}
		setMarking({ key: k, pick: likelyEmployees(r.name_on_device, all)[0]?.name || "", busy: false, err: "" });
	};

	const save = async (r, emp) => {
		const k = knownKey(r.attendance_device, r.pin);
		const user = known[k]?.user;
		if (!user) {
			setMarking((m) => ({ ...m, err: `Machine no. ${r.pin} has no record on the site to note this on.` }));
			return;
		}
		setMarking((m) => ({ ...m, key: k, busy: true, err: "" }));
		try {
			await sayKnown(user, emp);
			const label = emp ? `${emp.employee_number ? `(${emp.employee_number}) ` : ""}${emp.employee_name || emp.name}` : "";
			setKnown((all) => ({ ...all, [k]: { user, said: emp ? { employee: emp.name, label } : null } }));
			setMarking({ key: "", pick: "", busy: false, err: "" });
		} catch (e) {
			setMarking((m) => ({ ...m, busy: false, err: String(e?.message || e) }));
		}
	};

	/* A site without the app has nobody waiting either — the list is the app's. */
	if (st.state === "error" && /not installed/i.test(st.err)) return null;
	if (st.state === "error") return <div className="onbmsg">New on the machine could not be read: {st.err}</div>;
	if (!st.rows.length) return null;

	const isKnown = (r) => Boolean(known[knownKey(r.attendance_device, r.pin)]?.said);
	const waiting = st.rows.filter((r) => !isKnown(r));
	const already = st.rows.filter(isKnown);
	const shown = showKnown ? st.rows : waiting;

	return (
		<section className="onbsec" aria-label="New on the machine">
			<header>
				<h3>New on the machine</h3>
				<span className="n">{waiting.length}</span>
				{already.length ? (
					<button className="embtn" aria-pressed={showKnown} onClick={() => setShowKnown((v) => !v)}>
						{showKnown ? "Hide already employees" : `Already employees (${already.length})`}
					</button>
				) : null}
				<button className="embtn" onClick={checkForm} disabled={sent.state === "reading" || !GOOGLE_CLIENT_ID}>
					{sent.state === "reading" ? "Checking…" : sent.state === "ok" ? "Check again" : "Check form"}
				</button>
			</header>
			{sent.state === "error" ? <div className="onbmsg">The form's responses could not be read: {sent.err}</div> : null}
			<div className="onblist">
				{shown.map((r) => {
					const who = r.name_on_device || `Machine no. ${r.pin}`;
					const back = sent.by[String(r.pin).trim()];
					const k = knownKey(r.attendance_device, r.pin);
					const said = known[k]?.said;
					const open = marking.key === k;
					if (said) {
						return (
							<article className="onbcard known" key={k}>
								<div className="top">
									<i className="onbav" aria-hidden="true">{initials(who)}</i>
									<span className="who">
										<b>{who}</b>
										<span className="sub">{[r.device_name, `No. ${r.pin}`].join(" · ")}</span>
									</span>
									<span className="tags"><span className="cov off">Already an employee: {said.label}</span></span>
									<span className="acts">
										<button className="embtn" disabled={open && marking.busy}
											aria-label={`Show machine no. ${r.pin} again`}
											onClick={() => save(r, null)}>
											Show again
										</button>
									</span>
								</div>
								{open && marking.err ? <div className="onbmsg">{marking.err}</div> : null}
							</article>
						);
					}
					return (
						<article className="onbcard" key={`${r.attendance_device}-${r.pin}`}>
							<div className="top">
								<i className="onbav" aria-hidden="true">{initials(who)}</i>
								<span className="who">
									<b>{who}</b>
									<span className="sub">
										{/* The machine's company, which is the one Create Employee
										    and the form's message start from — said here so HR sees
										    it before either, and said as missing rather than left
										    out when the machine has none. */}
										{r.company
											? <span className="co" title="The company set on this fingerprint machine. Create Employee starts from it.">{r.company}</span>
											: <span className="co none" title="This fingerprint machine has no company set on the site, so Create Employee will ask for one.">No company on this machine</span>}
										{" · "}
										{[r.device_name, `No. ${r.pin}`, `${r.punches} punch(es) since ${dmy(String(r.first).slice(0, 10))}`].join(" · ")}
									</span>
								</span>
								<span className="tags">
									<span className="cov part">Waiting</span>
									{sent.state === "ok" ? (back
										? <span className="cov live" title={back.name}>Form submitted {dmy(back.at.slice(0, 10))} {back.at.slice(11)}</span>
										: <span className="cov none">Form not submitted</span>) : null}
								</span>
								<span className="acts">
									<button className="embtn"
										aria-label={`Already an employee, machine no. ${r.pin}`}
										aria-expanded={open}
										onClick={() => (open ? setMarking({ key: "", pick: "", busy: false, err: "" }) : startMarking(r))}>
										Already an employee
									</button>
									<button className="embtn"
										aria-label={`Share the form on WhatsApp, no. ${r.pin}`}
										onClick={() => shareForm(r)}>
										Share form
									</button>
									<button className="embtn pri"
										aria-label={`Create Employee for machine no. ${r.pin}`}
										onClick={() => toWizardFromMachine(r)}>
										Create Employee
									</button>
								</span>
							</div>
							{open ? (
								<div className="onbknown" role="group" aria-label={`Who machine no. ${r.pin} is`}>
									{people ? (
										<EmpPick people={people} value={marking.pick} everyone={false} all="Employee"
											ariaLabel={`Employee for machine no. ${r.pin}`}
											onChange={(v) => setMarking((m) => ({ ...m, pick: v, err: "" }))} />
									) : <span className="onbmsg">{marking.err ? "" : "Loading employees…"}</span>}
									<button className="embtn pri" disabled={!marking.pick || marking.busy}
										onClick={() => save(r, people.find((p) => p.name === marking.pick))}>
										{marking.busy && people ? "Saving…" : "Save"}
									</button>
									<button className="embtn" onClick={() => setMarking({ key: "", pick: "", busy: false, err: "" })}>
										Cancel
									</button>
									{marking.err ? <span className="onbmsg">{marking.err}</span> : null}
								</div>
							) : null}
						</article>
					);
				})}
			</div>
		</section>
	);
}
