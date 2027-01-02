import { useEffect, useMemo, useState } from "react";

import { useApp } from "@/store";
import { addLateSlips, loadPayroll, payKey, createSalarySlips, retrySalarySlips, startSalaryProcess } from "@/api/payroll";
import { addLoanDeductions, loadCompanyInfo, loadLoansDue } from "@/api/salarysheet";
import { loadRunReads, makeComponents, submitExtras } from "@/api/payrollrun";
import { entryFor, periodOf, runState, slipless, structureFor } from "@/lib/payroll";
import { exportWhy, homeSteps } from "@/lib/payrollhome";
import {
	componentsToMake, extraState, lastMonth, monthChoices, sortExtras, startWhy,
} from "@/lib/payrollrun";
import { buildSheet, periodLabel, postingState } from "@/lib/salarysheet";
import { salarySheetXlsx } from "@/lib/salarysheetxlsx";
import { loadActualSalaries, loadPreviewReads, loadRegisterReads } from "@/api/register";
import { registerChecks, registerRows } from "@/lib/register";
import { previewRows, previewSummary } from "@/lib/registerpreview";
import { registerBookXlsx, registerDesignBookXlsx, registerXlsx } from "@/lib/registerxlsx";
import { activeOnly, bmsRow, designCompanies, isMrppl, payrollDesignParts, withActualSalary, withAttendanceOnly, withLabourPreview, withLateMinutes } from "@/lib/payrolldesign";
import { EPF_METHODS, companyMethod, methodOf } from "@/lib/salaryupload";

/** What goes to the bank on Diff Cash for anybody without a share of their own. */
const DIFF_CASH_CAP = 20000;
import { MONTHS, thisMonth } from "@/lib/format";
import { loadLateMinutes } from "@/features/attendance/latemonth";
import { payRows } from "@/features/payroll/shared";
import SheetTable, { money } from "@/features/payroll/SheetTable";
import { Note, Panel, Scroll, Tile, Tiles } from "@/components/ui";
import { salaryLocked } from "@/data/menus";
import { navigate } from "@/routes/router";

/* PAYROLL → PAYROLL. Ours, 2 October 2026 — the one page payroll is run from.

   HR picks the month and goes down the page: check the set-up, add what is
   owed or taken (an advance, a loan instalment, leave encashment, a bonus), run
   the salary, and read the whole month in one table that goes into Excel.
   Every step is done here, on the website; ERPNext only holds the documents —
   Salary Component, Additional Salary, Payroll Entry, Salary Slip.

   **It computes nothing.** Every figure in the table is hrms's own, off the
   Salary Slip (lib/salarysheet.js says why that matters). What the page writes
   is a Salary Component (once), an Additional Salary (an advance, loan or
   bonus, which a slip reads once it is submitted), and the two steps of a run
   that api/payroll.js already takes — a Payroll Entry, then its slips.

   Before there are slips, the wages register is a preview: the sheet's own
   formulas in the cells, so Excel works the month out from attendance and what
   the site holds (lib/registerpreview.js). Not this page and not hrms — which
   is why the file and the message both say it is not to be paid from.

   **The last step is not on this page: submitting the slips.** That books the
   pay to the ledger, and since 22 October 2026 it is Transferred on Bank
   Transfer, pressed once the bank has been paid (features/payroll/BankSheet.jsx). */

const rupees = (v) => "₹" + Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });

/** The month's state in a word short enough for a tile. */
const MONTH_IS = { none: "Not run", draft: "Picked", queued: "Making", slips: "In draft", final: "Final", failed: "Failed" };

const CHIP = { done: "Done", warn: "Needs you", wait: "Working", todo: "To do", unknown: "Not known" };

/** The month's tile in the colour of where it stands: final is done, failed
    is trouble, anything part-way is work in progress. */
const MONTH_CLS = { final: "good", failed: "bad", draft: "warn", queued: "warn", slips: "warn" };


export default function PayrollRun() {
	const s = useApp();
	const { company } = s;

	const [ym, setYm] = useState(lastMonth);
	const [reads, setReads] = useState({ components: undefined, all: undefined, extras: undefined });
	const [loans, setLoans] = useState({ state: "loading", due: [], groups: [], components: [], err: "" });
	const [info, setInfo] = useState(null);
	const [address, setAddress] = useState("");
	const [busy, setBusy] = useState("");
	/* The 5-tab download's question: null while not asking, else the EPF
	   calculation ticked so far ("" for none yet). */
	const [epfAsk, setEpfAsk] = useState(null);
	const [msg, setMsg] = useState(null);
	const [confirm, setConfirm] = useState("");
	const [folded, setFolded] = useState({});

	const [start, end] = periodOf(ym).iso;
	const now = thisMonth();
	const label = periodLabel(ym);
	const pay = (s.pay || {})[payKey(company, start, end)];
	const people = payRows(s);

	const readExtras = async () => setReads(await loadRunReads(company, start, end));
	const readPay = (fresh) => loadPayroll(company, start, end, { details: true, fresh });

	useEffect(() => { void readPay(false); }, [company, start, end]);
	useEffect(() => {
		let live = true;
		setReads({ components: undefined, all: undefined, extras: undefined });
		loadRunReads(company, start, end).then((r) => { if (live) setReads(r); });
		return () => { live = false; };
	}, [company, start, end]);
	useEffect(() => {
		let live = true;
		setLoans((l) => ({ ...l, state: "loading" }));
		loadLoansDue(company, ym).then((d) => { if (live) setLoans(d); });
		return () => { live = false; };
	}, [company, ym]);
	useEffect(() => {
		let live = true;
		loadCompanyInfo(company).then((i) => { if (live) setInfo(i); });
		return () => { live = false; };
	}, [company]);

	const ok = pay && pay.state === "ok";
	const entry = ok ? entryFor(pay.entries) : null;
	const run = ok ? runState(entry, pay.slips) : "none";
	/* A run is one company's, so the late slips are too. */
	const late = company && (run === "slips" || run === "final") ? slipless(people, pay.assignments, pay.slips, end) : [];

	const view = useMemo(
		() => homeSteps({ setup: { components: reads.components }, extras: reads.extras, pay, people, end }),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[reads, pay, s.employees, company, end],
	);
	const sheet = useMemo(
		() => buildSheet({ slips: ok ? pay.slips : [], details: ok ? pay.details : [], loanComponents: loans.components }),
		[pay, ok, loans.components],
	);
	const groups = loans.groups.map((g) => ({ ...g, state: postingState(g, sheet.rows) }));
	const loansToAdd = groups.filter((g) => !g.existing);

	const extras = sortExtras(reads.extras);
	const drafts = extras.filter((x) => Number(x.docstatus) === 0);
	const toMake = componentsToMake(reads.components);
	const t = view.totals;
	const doing = view.steps[view.current];
	const why = startWhy({ company, ym, now, ok, entry });
	const exp = exportWhy({ company, label, slips: sheet.rows.length, state: pay && pay.state });

	const who = (id) => (people.find((p) => p.name === id) || {}).employee_name || id;
	/* `at` puts the message under that step's own buttons. The run step sits far
	   below the tiles, and an error printed up there was never seen: the button
	   stopped saying "Creating…" and the run read as having done nothing. */
	const say = (kind, text, at) => setMsg({ kind, text, at });

	const reload = async () => {
		setConfirm("");
		await Promise.all([readPay(true), readExtras(), loadLoansDue(company, ym).then(setLoans)]);
	};

	async function onMake() {
		setBusy("make"); setMsg(null);
		const r = await makeComponents(toMake);
		await readExtras();
		setBusy("");
		if (r.failed.length) say("warn", `${r.failed.map((f) => `${f.name} — ${f.error}`).join("; ")}`);
		else say("ok", `Made ${r.made.join(", ")}. You can change them later.`);
	}

	async function onSubmitDrafts() {
		setBusy("submit"); setMsg(null);
		const r = await submitExtras(drafts.map((d) => d.name));
		await readExtras();
		setConfirm(""); setBusy("");
		say(r.failed.length ? "warn" : "ok", r.failed.length
			? `${r.done.length} submitted; ${r.failed.map((f) => `${f.name} — ${f.error}`).join("; ")}`
			: `${r.done.length} submitted. The next salary slips will carry them.`);
	}

	async function onLoans() {
		setBusy("loans"); setMsg(null);
		const r = await addLoanDeductions(loans.groups, ym);
		const sub = r.made.length ? await submitExtras(r.made.map((m) => m.name).filter(Boolean)) : { done: [], failed: [] };
		await reload();
		setBusy("");
		const bits = [];
		if (sub.done.length) bits.push(`${sub.done.length} loan instalment${sub.done.length === 1 ? "" : "s"} added and submitted.`);
		if (r.existed.length) bits.push(`${r.existed.length} already had one.`);
		if (r.failed.length) bits.push(`Could not add: ${r.failed.map((f) => `${f.employee_name} — ${f.error}`).join("; ")}`);
		if (sub.failed.length) bits.push(`Could not submit: ${sub.failed.map((f) => `${f.name} — ${f.error}`).join("; ")}`);
		say(r.failed.length || sub.failed.length ? "warn" : "ok", bits.join(" ") || "Nothing to add.");
	}

	async function onStart() {
		setBusy("start"); setMsg(null);
		try {
			const name = await startSalaryProcess(company, start, end, end);
			say("ok", `${name} made, and the site has picked who is on it. Create the salary slips when you are ready.`, "run");
		} catch (e) {
			say("warn", e.message || String(e), "run");
		}
		await readPay(true);
		setBusy("");
	}

	/* A run hrms marked Failed: its own Create Salary Slips again, once whatever
	   the reason named has been put right. */
	async function onRetry() {
		setBusy("retry"); setMsg(null);
		try {
			await retrySalarySlips(entry.name);
			say("ok", `${entry.name} is making the salary slips again.`, "run");
		} catch (e) {
			say("warn", e.message || String(e), "run");
		}
		await readPay(true);
		setBusy("");
	}

	async function onSlips() {
		setBusy("slips"); setMsg(null);
		try {
			await createSalarySlips(entry.name);
			say("ok", `${entry.name} submitted — the site is making the draft salary slips. Nothing is paid until they are submitted.`, "run");
		} catch (e) {
			say("warn", e.message || String(e), "run");
		}
		setConfirm("");
		await readPay(true);
		setBusy("");
	}

	async function onLate() {
		setBusy("late"); setMsg(null);
		try {
			const r = await addLateSlips(company, start, end, end, late.map((p) => p.name));
			say("ok", `${r.name}: ${r.count} salary slip${r.count === 1 ? "" : "s"} made, in draft.`, "run");
		} catch (e) {
			say("warn", e.message || String(e), "run");
		}
		setConfirm("");
		await readPay(true);
		setBusy("");
	}

	async function onDownload() {
		setBusy("xlsx"); setMsg(null);
		try {
			await salarySheetXlsx(sheet, { ym, company, info, address, loans: groups });
		} catch (e) {
			say("warn", "The Excel file could not be made: " + (e.message || e));
		}
		setBusy("");
	}

	/* The wages register (Form 25) — the same month's slips in the company's own
	   register layout, with the days from Attendance. Read when asked for. */
	async function onRegister() {
		if (exp.mode === "all") return onRegisterAll();
		if (exp.mode === "preview") return onPreview();
		setBusy("register"); setMsg(null);
		try {
			const reads = await loadRegisterReads(company, ym, start, end);
			const rows = registerRows({
				sheet, ym, company, people: reads.people, attendance: reads.attendance, calendar: reads.calendar,
				assignments: pay && pay.state === "ok" ? pay.assignments : [], structureFor, ledger: reads.ledger,
			});
			await registerXlsx(rows, { ym, company: (info && info.name) || company, address });
			const issues = [...reads.warnings, ...registerChecks(rows, sheet.rows, { peopleRead: reads.people.size > 0 })];
			say(issues.length ? "warn" : "ok", issues.length
				? "The register was made. Check before paying from it: " + issues.join(" ")
				: "The register was made. The checks found nothing wrong: every slip is submitted, each slip's lines add up and attendance was found for everyone. Still compare the first month with your old sheet before paying.");
		} catch (e) {
			say("warn", "The register could not be made: " + (e.message || e));
		}
		setBusy("");
	}

	/* No slips yet: the same register as a preview, every computed cell the
	   sheet's own formula, so Excel works the month out from the attendance and
	   what the site holds. Nothing is worked out here, and the file says at the
	   top that it is not from salary slips. */
	async function onPreview() {
		setBusy("register"); setMsg(null);
		try {
			const reads = await loadPreviewReads(company, ym, start, end);
			const { rows, notes } = previewRows({
				ym, company, people: reads.people, attendance: reads.attendance, attendanceRead: reads.attendanceRead,
				calendar: reads.calendar, assignments: ok ? pay.assignments : [], overtime: reads.overtime, shifts: reads.shifts,
				ledger: reads.ledger, extras: reads.extras, loans: reads.loans, loanComponents: reads.loanComponents,
			});
			if (!rows.length) {
				say("warn", [`Nobody in ${company} could be listed for ${label}, so no register was made.`, ...reads.warnings].join(" "));
			} else {
				await registerXlsx(rows, { ym, company: (info && info.name) || company, address, preview: true });
				say("warn", previewSummary({ label, rows, notes, warnings: reads.warnings }));
			}
		} catch (e) {
			say("warn", "The register could not be made: " + (e.message || e));
		}
		setBusy("");
	}

	/* Every company in one file, a sheet each — what HR pays from when the whole
	   group is paid at once. Each company's sheet is built exactly as its own
	   button would build it: from its slips when it has any, as a preview when it
	   has none. The month's read for "all companies" already holds every slip, so
	   only the days and the preview's inputs are read per company. */
	async function onRegisterAll() {
		setBusy("register"); setMsg(null);
		try {
			const all = (s.companies || []).filter((c) => c && c.name);
			const live = ok ? pay.slips.filter((x) => Number(x.docstatus) < 2) : [];
			const parts = [];
			const said = [];
			for (const c of all) {
				const co = c.name;
				const info = await loadCompanyInfo(co).catch(() => null);
				const title = (info && info.name) || co;
				const sheetFor = title.length <= 31 ? title : c.abbr || title;
				const theirs = live.filter((x) => x.company === co);
				const assignments = ok ? pay.assignments.filter((a) => !a.company || a.company === co) : [];
				if (theirs.length) {
					const names = new Set(theirs.map((x) => x.name));
					const slipSheet = buildSheet({ slips: theirs, details: (pay.details || []).filter((d) => names.has(d.parent)), loanComponents: loans.components });
					const reads = await loadRegisterReads(co, ym, start, end);
					const rows = registerRows({
						sheet: slipSheet, ym, company: co, people: reads.people, attendance: reads.attendance, calendar: reads.calendar,
						assignments, structureFor, ledger: reads.ledger,
					});
					parts.push({ company: title, sheet: sheetFor, rows });
					const issues = [...reads.warnings, ...registerChecks(rows, slipSheet.rows, { peopleRead: reads.people.size > 0 })];
					said.push(`${title}: from ${rows.length} salary slip${rows.length === 1 ? "" : "s"}. ${issues.length ? "Check before paying: " + issues.join(" ") : "The checks found nothing wrong."}`);
				} else {
					const reads = await loadPreviewReads(co, ym, start, end);
					const { rows, notes } = previewRows({
						ym, company: co, people: reads.people, attendance: reads.attendance, attendanceRead: reads.attendanceRead,
						calendar: reads.calendar, assignments, overtime: reads.overtime, shifts: reads.shifts,
						ledger: reads.ledger, extras: reads.extras, loans: reads.loans, loanComponents: reads.loanComponents,
					});
					if (!rows.length) {
						said.push(`${title}: nobody could be listed for ${label}, so it has no sheet.`);
						continue;
					}
					parts.push({ company: title, sheet: sheetFor, rows, preview: true });
					said.push(`${title}: ${previewSummary({ label, rows, notes, warnings: reads.warnings })}`);
				}
			}
			if (!parts.length) {
				say("warn", [`No company had anybody to put on ${label}'s register.`, ...said].join(" "));
			} else {
				await registerBookXlsx(parts, { ym, address });
				const previews = parts.filter((p) => p.preview).length;
				say(previews ? "warn" : "ok", [`The wages register for ${label} was made with ${parts.length} sheet${parts.length === 1 ? "" : "s"}, one per company.`, ...said].join(" "));
			}
		} catch (e) {
			say("warn", "The register could not be made: " + (e.message || e));
		}
		setBusy("");
	}

	/* The five-tab workbook uses the attached register layout. Its Salary/Cash
	   tabs follow Employee Salary Mode; Diff Cash is a full-pay reconciliation
	   view, the Soorya tab follows company and branch, and Labour supply is
	   the (BMS) codes only (lib/payrolldesign.js labourRow). */
	/* Which EPF calculation a company's salary structures use, off the
	   assignments' structure names (Salary Setup's upload writes it there). */
	const methodIn = (assignments) => companyMethod((assignments || []).map((a) => ({ name: a.salary_structure })), "");

	async function onDesignWorkbook(epfKey) {
		const epf = methodOf(epfKey);
		if (!epf) return say("warn", "Choose the EPF calculation for the file.");
		setEpfAsk(null);
		const pfShare = epf.share * 100;
		const named = epf.label.split(" — ")[0];
		const differs = [];
		let fromPunches = 0;
		/* No box for it on the page: everybody's limit is the same, and the file
		   carries it in one cell at the top of Diff Cash for HR to change there. */
		const cap = DIFF_CASH_CAP;
		/* The company in the top bar decides who is in the file: all of them, MRPPL
		   with Soorya Rubbers (paid together), or the one company on its own. */
		const companies = designCompanies(s.companies, company);
		if (!companies.length) return say("warn", company ? `${company} is not among the companies this login can read.` : "The site did not return any companies for this login.");
		setBusy("design"); setMsg(null);
		try {
			const registers = [];
			for (const c of companies) {
				const data = await loadPayroll(c.name, start, end, { details: true, fresh: true });
				if (data.state !== "ok") throw new Error(`${c.name}: ${data.err || "payroll could not be read"}`);
				const own = methodIn(data.assignments);
				if (methodOf(own) && own !== epfKey) differs.push(`${c.name}'s salary structures use ${methodOf(own).label.split(" — ")[0]}`);
				const live = (data.slips || []).filter((x) => Number(x.docstatus) < 2);
				let rows;
				let everybody = [];
				let preview = false;
				if (live.length) {
					const names = new Set(live.map((x) => x.name));
					const slipSheet = buildSheet({
						slips: live,
						details: (data.details || []).filter((d) => names.has(d.parent)),
						loanComponents: loans.components,
					});
					const reads = await loadRegisterReads(c.name, ym, start, end);
					fromPunches += reads.punchDays || 0;
					rows = registerRows({
						sheet: slipSheet, ym, company: c.name, people: reads.people, attendance: reads.attendance,
						calendar: reads.calendar, assignments: data.assignments || [], structureFor, ledger: reads.ledger,
					});
					/* Labour supply has no slips: its tab is its attendance. */
					const pre = await loadPreviewReads(c.name, ym, start, end);
					everybody = previewRows({
						ym, company: c.name, people: pre.people, attendance: pre.attendance,
						attendanceRead: pre.attendanceRead, calendar: pre.calendar,
						assignments: data.assignments || [], overtime: pre.overtime, shifts: pre.shifts,
						ledger: pre.ledger, extras: pre.extras, loans: pre.loans, loanComponents: pre.loanComponents,
					}).rows;
					rows = withLabourPreview(rows, everybody);
				} else {
					const reads = await loadPreviewReads(c.name, ym, start, end);
					fromPunches += reads.punchDays || 0;
					rows = previewRows({
						ym, company: c.name, people: reads.people, attendance: reads.attendance,
						attendanceRead: reads.attendanceRead, calendar: reads.calendar,
						assignments: data.assignments || [], overtime: reads.overtime, shifts: reads.shifts,
						ledger: reads.ledger, extras: reads.extras, loans: reads.loans, loanComponents: reads.loanComponents,
					}).rows;
					preview = true;
				}
				const companyInfo = await loadCompanyInfo(c.name).catch(() => null);
				const title = (companyInfo && companyInfo.name) || c.name;
				const actuals = await loadActualSalaries(c.name);
				const all = withAttendanceOnly(rows, everybody, data.assignments, end);
				registers.push({ company: c.name, title, abbr: c.abbr, preview, rows: withActualSalary(all, actuals, end).map((r) => ({ ...r, company: title })) });
			}
			/* BMS's workers are on several companies' books — MRP-251 (BMS) on
			   Manna Rubber, HPT-103(BMS) on Manna Treads — and are one Labour
			   supply (HR, 30 October 2026). A file for one company also takes them
			   off every other company, by their attendance, onto its Labour supply
			   tab; each keeps the company they are on. */
			const read = new Set(companies.map((c) => c.name));
			for (const c of (s.companies || []).filter((x) => x && x.name && !read.has(x.name))) {
				const pre = await loadPreviewReads(c.name, ym, start, end);
				const bms = previewRows({
					ym, company: c.name, people: pre.people, attendance: pre.attendance,
					attendanceRead: pre.attendanceRead, calendar: pre.calendar,
					overtime: pre.overtime, shifts: pre.shifts, ledger: pre.ledger, extras: pre.extras,
					loans: pre.loans, loanComponents: pre.loanComponents,
				}).rows.filter(bmsRow);
				if (!bms.length) continue;
				fromPunches += pre.punchDays || 0;
				registers.push({ company: companies[0].name, title: registers[0]?.title || companies[0].name, abbr: companies[0].abbr, preview: true, rows: bms });
			}
			/* Active people only — the file pays them (lib/payrolldesign.js activeOnly). */
			const { registers: active } = activeOnly(registers);
			/* Beside the pay, never in it: a site that will not answer for these
			   leaves two empty columns, not no file. */
			const late = await loadLateMinutes(start, end).catch(() => null);
			const parts = payrollDesignParts(active.map((p) => ({ ...p, rows: withLateMinutes(p.rows, late) })), { bankCap: cap, pfShare });
			await registerDesignBookXlsx(parts, { ym, address, bankCap: cap });
			/* One line (HR, 30 October 2026): the notes on Salary Mode, punches,
			   empty tabs and EPF that used to follow read as errors to HR. */
			if (late) say("ok", `5-tab Excel for ${label} downloaded.`);
			else say("warn", `5-tab Excel for ${label} downloaded. Late Coming By and Early Going By could not be read, so they are empty.`);
		} catch (e) {
			say("warn", "The five-tab Excel workbook could not be made: " + (e.message || e));
		}
		setBusy("");
	}

	/* The four company logins run the month and download it, and change no
	   pay (16 October 2026): for them Setup and Extras say where the month
	   stands and offer nothing to make, add or submit. See data/menus.js. */
	const locked = salaryLocked(s.user);

	const extrasTable = extras.length > 0 && (
		<Scroll>
			<table className="fptable prtable" aria-label={`Added to ${label}`}>
				<thead><tr><th>Person</th><th>What</th><th>Amount</th><th>State</th></tr></thead>
				<tbody>
					{extras.map((x) => (
						<tr key={x.name}>
							<td>{x.employee_name || who(x.employee)}</td>
							<td>{x.salary_component}</td>
							<td className="num">{money(x.amount)}</td>
							<td><span className={"fpstate " + extraState(x).toLowerCase()}>{extraState(x)}</span></td>
						</tr>
					))}
				</tbody>
			</table>
		</Scroll>
	);

	/** Each step's body. */
	const bodies = {
		setup: (st) => (locked ? <p>{st.text}</p> : (
			<>
				<p>{st.text}</p>
				{toMake.length > 0 && (
					<div className="ctl prrow">
						<button type="button" className="embtn pri" disabled={busy === "make"} onClick={() => void onMake()}>
							{busy === "make" ? "Making…" : `Make ${toMake.map((c) => c.name).join(", ")}`}
						</button>
					</div>
				)}
				{st.bare && st.bare.length > 0 && (
					<>
						<small className="muted block prwho">
							{st.bare.slice(0, 12).map((e) => e.employee_name || e.name).join(", ")}
							{st.bare.length > 12 ? ` and ${st.bare.length - 12} more` : ""}
						</small>
						<div className="ctl prrow">
							<button type="button" className="embtn pri" onClick={() => navigate("payroll", "setup")}>Assign salary structures</button>
						</div>
					</>
				)}
			</>
		)),
		extras: (st) => (locked ? <><p>{st.text}</p>{extrasTable}</> : (
			<>
				<p>{st.text}</p>
				{/* Advances and loans are given on their own page, which spreads one over
				   months (HR, 29 October 2026: the form here was a second way in). */}
				<div className="ctl prrow">
					<button type="button" className="embtn pri" onClick={() => navigate("payroll", "advances")}>Advances &amp; Loans</button>
				</div>
				{extrasTable}
				{drafts.length > 0 && (
					<div className="ctl prrow">
						{confirm === "drafts" ? (
							<>
								<button type="button" className="embtn pri" disabled={busy === "submit"} onClick={() => void onSubmitDrafts()}>
									{busy === "submit" ? "Submitting…" : `Yes, submit ${drafts.length}`}
								</button>
								<button type="button" className="embtn" onClick={() => setConfirm("")}>Cancel</button>
							</>
						) : (
							<button type="button" className="embtn pri" onClick={() => setConfirm("drafts")}>
								Submit {drafts.length} draft{drafts.length === 1 ? "" : "s"}
							</button>
						)}
					</div>
				)}
				{loans.state === "ok" && groups.length > 0 && (
					<div className="ctl prcallout">
						<span>
							<b>{groups.length}</b> loan instalment{groups.length === 1 ? "" : "s"} fall due in {label},{" "}
							{rupees(groups.reduce((n, g) => n + g.amount, 0))} in all — {loansToAdd.length} still to add.
						</span>
						<button type="button" className="embtn pri" disabled={!loansToAdd.length || busy === "loans"} onClick={() => void onLoans()}>
							{busy === "loans" ? "Adding…" : "Add loan instalments"}
						</button>
					</div>
				)}
				{loans.state === "error" && (
					<small className="muted block">Loans are not on this site, so give each one on Advances &amp; Loans.</small>
				)}
			</>
		)),
		run: (st) => (
			<>
				<p>{st.text}</p>
				<div className="ctl prrow">
					{!entry && (
						<button type="button" className="embtn pri" disabled={Boolean(why) || busy === "start"} onClick={() => void onStart()}>
							{busy === "start" ? "Starting…" : "Start the salary run"}
						</button>
					)}
					{run === "failed" && entry && (
						<button type="button" className="embtn pri" disabled={busy === "retry"} onClick={() => void onRetry()}>
							{busy === "retry" ? "Trying…" : "Try again"}
						</button>
					)}
					{run === "draft" && (confirm === "slips" ? (
						<>
							<button type="button" className="embtn pri" disabled={busy === "slips"} onClick={() => void onSlips()}>
								{busy === "slips" ? "Creating…" : `Yes, create ${entry.number_of_employees || ""} salary slips`.replace("  ", " ")}
							</button>
							<button type="button" className="embtn" onClick={() => setConfirm("")}>Cancel</button>
						</>
					) : (
						<button type="button" className="embtn pri" onClick={() => setConfirm("slips")}>Create salary slips</button>
					))}
					{run === "slips" && entry && (
						<button type="button" className="embtn pri" onClick={() => navigate("payroll", "transfer")}>Bank Transfer</button>
					)}
					<button type="button" className="embtn" onClick={() => void reload()}>Refresh</button>
				</div>
				{late.length > 0 && (
					<div className="ctl prcallout">
						<span>
							<b>{late.length}</b> {late.length === 1 ? "person has" : "people have"} a salary for {label} and no salary slip:{" "}
							{late.map((p) => p.employee_name || p.name).join(", ")}.
						</span>
						{confirm === "late" ? (
							<>
								<button type="button" className="embtn pri" disabled={busy === "late"} onClick={() => void onLate()}>
									{busy === "late" ? "Creating…" : `Yes, create ${late.length} salary slip${late.length === 1 ? "" : "s"}`}
								</button>
								<button type="button" className="embtn" onClick={() => setConfirm("")}>Cancel</button>
							</>
						) : (
							<button type="button" className="embtn pri" onClick={() => setConfirm("late")}>
								Create their salary slip{late.length === 1 ? "" : "s"}
							</button>
						)}
					</div>
				)}
				{msg && msg.at === "run" && <Note className={msg.kind === "warn" ? "warn" : undefined}>{msg.text}</Note>}
				{!entry && why && <small className="muted block">{why}</small>}
				{run === "slips" && (
					<small className="muted block">
						Submitting the slips is what books the pay: it is done on Bank Transfer, once the bank has been sent the money.
					</small>
				)}
			</>
		),
		review: (st) => (
			<>
				<p>{st.text}</p>
				<div className="ctl prform praddr">
					<label className="lab" htmlFor="pr-address">Address line for the Excel heading</label>
					<input id="pr-address" type="text" className="wide" value={address} placeholder="e.g. Industrial Estate, Perumbavoor, Kerala"
						onChange={(e) => setAddress(e.target.value)} />
					<button type="button" className="embtn pri" disabled={!sheet.rows.length || busy === "xlsx"} onClick={() => void onDownload()}
						title={exp.sheet || undefined}>
						{busy === "xlsx" ? "Making the file…" : "Download Excel"}
					</button>
					<button type="button" className="embtn" disabled={Boolean(exp.register) || busy === "register"} onClick={() => void onRegister()}
						title={exp.hint}>
						{busy === "register" ? "Making the register…" : "Wages register (Excel)"}
					</button>
					<button type="button" className="embtn" disabled={busy === "design" || !s.companies?.length}
						onClick={() => setEpfAsk(epfAsk === null ? (methodOf(methodIn(pay && pay.assignments)) ? methodIn(pay.assignments) : "") : null)}
						title="Build the five tabs from payroll, branch, Salary Mode and Employment Type data">
						{busy === "design" ? "Making five tabs…" : "Download 5-tab Excel"}
					</button>
				</div>
				{epfAsk !== null && (
					<div className="ctl prcallout prepf" role="group" aria-label="EPF calculation for the 5-tab Excel">
						<div role="radiogroup" aria-label="EPF calculation">
							<span className="lab">EPF calculation for this file</span>
							{EPF_METHODS.map((m) => (
								<label key={m.key} className="block">
									<input type="radio" name="pr-epf" checked={epfAsk === m.key} onChange={() => setEpfAsk(m.key)} />
									{" "}{m.label}
								</label>
							))}
						</div>
						<span className="fldrow">
							<button type="button" className="embtn pri" disabled={!epfAsk} onClick={() => void onDesignWorkbook(epfAsk)}>Download</button>
							<button type="button" className="embtn" onClick={() => setEpfAsk(null)}>Cancel</button>
						</span>
					</div>
				)}
				{sheet.rows.length > 0 && <SheetTable sheet={sheet} label={label} />}
				<div className="ctl prlinks">
					<button type="button" className="embtn" onClick={() => navigate("payroll", "slips")}>Payslips</button>
					<button type="button" className="embtn" onClick={() => navigate("payroll", "register")}>Salary Register</button>
					<button type="button" className="embtn" onClick={() => navigate("payroll", "transfer")}>Bank Transfer</button>
				</div>
			</>
		),
	};

	return (
		<div className="paypage prun">
			<div className="emhead">
				<h2>Payroll</h2>
				<span className="n">{label} · {company || "all companies"}</span>
				<span className="right">
					<label className="sr-only" htmlFor="prmonth">Month</label>
					<select id="prmonth" value={ym} onChange={(e) => { setYm(e.target.value); setMsg(null); setConfirm(""); }}>
						{monthChoices().map((m) => <option key={m} value={m}>{MONTHS[Number(m.slice(5, 7)) - 1]} {m.slice(0, 4)}</option>)}
					</select>
					<button type="button" className="embtn" onClick={() => void reload()}>Refresh</button>
				</span>
			</div>

			<Tiles>
				<Tile k="People to pay" n={people.length} s={company || "all companies"} />
				<Tile k="Slips made" n={t ? t.count : "—"} s={t && t.count ? `${t.submitted} submitted` : ""} />
				<Tile k="Gross" n={t && t.count ? rupees(sheet.totals.gross) : "—"} />
				<Tile k="Net pay" n={t && t.count ? rupees(sheet.totals.net) : "—"} cls={t && t.count ? "good" : ""} />
				<Tile k="Month is" n={MONTH_IS[run] || "—"} cls={"word " + (MONTH_CLS[run] || "")} s={doing ? `Next: ${doing.title}` : "All done"} />
			</Tiles>

			{msg && !msg.at && <Note className={msg.kind === "warn" ? "warn" : undefined}>{msg.text}</Note>}

			<ol className="prsteps">
				{view.steps.map((st, i) => {
					/* The run step is done once there are slips, and shut — but the
					   late slips' button is on it, and a shut panel hides them — and
					   hides what the button answered, the moment there are none left. */
					const kept = st.id === "run" && (late.length > 0 || (msg && msg.at === "run"));
					const open = folded[st.id] === undefined ? i === view.current || kept : !folded[st.id];
					const now = i === view.current;
					return (
						<li key={st.id} className={"prstep " + (st.state || "unknown") + (now ? " now" : "")}>
							<Panel ico={st.state === "done" ? "✓" : String(i + 1)} title={st.title} tag={CHIP[st.state]}
								shut={!open} onToggle={() => setFolded({ ...folded, [st.id]: open })}>
								{now ? <p className="prnext">Do this next.</p> : null}
								{bodies[st.id](st)}
							</Panel>
						</li>
					);
				})}
			</ol>
		</div>
	);
}
