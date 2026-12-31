import { useEffect, useMemo, useState } from "react";

import DeptPick, { useDept } from "@/components/DeptPick";
import { loadSlipsFrom, saveStatutory } from "@/api/pfesi";
import { lastMonth } from "@/lib/payrollrun";
import { statutoryNow, statutoryPlan, statutorySaid } from "@/lib/pfesi";
import EmpPick from "@/components/EmpPick";
import { Note, Panel } from "@/components/ui";

/* SALARY SETUP → PF AND ESI (HR, 16 November 2026). One person, two switches
   and a date. The rule — a switch is a move to the structure with those
   rates — is lib/pfesi.js; what it writes is api/pfesi.js. Nothing is
   saved until HR has read what will change and said yes. */

const rs = (v) => "₹" + Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

function Switch({ label, on, onChange, disabled }) {
	return (
		<label className="ctl prrow">
			<input type="checkbox" role="switch" aria-checked={on} checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
			<span><b>{label}</b> {on ? "ON" : "OFF"}</span>
		</label>
	);
}

export default function PfEsi({ company, people, data, open, onToggle, onSaved }) {
	const [emp, setEmp] = useState("");
	const dept = useDept(people);
	const [from, setFrom] = useState(`${lastMonth()}-01`);
	const [pf, setPf] = useState(false);
	const [esi, setEsi] = useState(false);
	const [slips, setSlips] = useState([]);
	const [confirm, setConfirm] = useState(false);
	const [step, setStep] = useState("");
	const [result, setResult] = useState(null);

	const person = people.find((p) => p.name === emp) || null;
	const name = person ? person.employee_name || person.name : "";
	const at = useMemo(() => statutoryNow(data.assignments || [], emp, from), [data.assignments, emp, from]);

	/* Picking somebody, or another date, starts the switches from where they are. */
	useEffect(() => { setPf(at.pf); setEsi(at.esi); setConfirm(false); }, [emp, at.now && at.now.name, at.pf, at.esi]);
	useEffect(() => {
		let live = true;
		setSlips([]);
		if (emp && /^\d{4}-\d{2}-\d{2}$/.test(from)) loadSlipsFrom(emp, from).then((r) => { if (live) setSlips(r); }, () => {});
		return () => { live = false; };
	}, [emp, from]);
	useEffect(() => { setEmp(""); setResult(null); }, [company]);

	const plan = emp ? statutoryPlan({
		employee: emp, name, company, from, pf, esi,
		assignments: data.assignments || [], structures: data.structures || [], comps: data.components || [], slips,
	}) : null;

	async function onSave() {
		setConfirm(false); setResult(null); setStep("starting");
		const r = await saveStatutory(plan, { employee: emp, company, from }, setStep);
		const fresh = await onSaved();
		setStep("");
		const back = statutoryNow((fresh && fresh.assignments) || [], emp, from);
		const parts = [];
		if (r.error) parts.push(r.error);
		if (r.ok) {
			const right = back.pf === (plan.pfRate > 0) && back.esi === (plan.esiRate > 0);
			parts.push(right
				? `${name}: PF ${back.pf ? "on" : "off"}, ESI ${back.esi ? "on" : "off"} from ${from} (${r.made}).`
				: `${name}: saved as ${r.made}, but the site reads back PF ${back.pf ? "on" : "off"}, ESI ${back.esi ? "on" : "off"}.`);
		}
		if (r.slips.length) parts.push(`Slips made again: ${r.slips.join(", ")}.`);
		if (r.slipErrors.length) parts.push(`Not made again: ${r.slipErrors.join("; ")}.`);
		setResult({ warn: Boolean(r.error || r.slipErrors.length), text: parts.join(" ") });
		setSlips(await loadSlipsFrom(emp, from).catch(() => []));
	}

	const busy = Boolean(step);
	return (
		<Panel title="PF and ESI by employee" ico="%" shut={!open} onToggle={onToggle}>
			<div className="flds">
				<div className="fld">
					<label className="lab" htmlFor="st-dept">Department</label>
					<DeptPick id="st-dept" {...dept.box} onChange={(v) => { dept.box.onChange(v); setEmp(""); setResult(null); }} />
				</div>
				<div className="fld wide">
					<span className="lab">Employee</span>
					<EmpPick people={people.filter(dept.has)} value={emp} onChange={(v) => { setEmp(v); setResult(null); }} all="type a name or code" everyone={false} />
				</div>
				<div className="fld">
					<label className="lab" htmlFor="st-from">Applies from</label>
					<input id="st-from" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setConfirm(false); }} />
				</div>
			</div>

			{person && at.now && (
				<p className="muted">{rs(at.now.base)} on {at.now.salary_structure}, from {at.now.from_date}.</p>
			)}
			{person && (
				<div className="ctl prrow">
					<Switch label="PF" on={pf} disabled={busy || !at.now} onChange={(v) => { setPf(v); setConfirm(false); }} />
					<Switch label="ESI" on={esi} disabled={busy || !at.now} onChange={(v) => { setEsi(v); setConfirm(false); }} />
				</div>
			)}

			{plan && !plan.ok && <Note className="warn">{plan.error}</Note>}
			{plan && plan.ok && plan.notes.length > 0 && <Note className="warn">{plan.notes.join(" ")}</Note>}
			{plan && plan.ok && plan.change && plan.booked.length > 0 && (
				<Note className="warn">
					{plan.booked.length} submitted salary slip{plan.booked.length === 1 ? " is" : "s are"} already paid from {from} on, and {plan.booked.length === 1 ? "is" : "are"} not changed.
				</Note>
			)}
			{step && <p className="muted" role="status">Saving — {step}…</p>}
			{result && <Note className={result.warn ? "warn" : undefined}>{result.text}</Note>}

			{plan && plan.ok && plan.change && (
				<div className="ctl prrow paygo">
					{confirm ? (
						<>
							<span>{statutorySaid(plan, name, from)}</span>
							<button type="button" className="embtn pri" disabled={busy} onClick={() => void onSave()}>Yes, save</button>
							<button type="button" className="embtn" onClick={() => setConfirm(false)}>Cancel</button>
						</>
					) : (
						<button type="button" className="embtn pri" disabled={busy} onClick={() => setConfirm(true)}>Save</button>
					)}
				</div>
			)}
		</Panel>
	);
}
