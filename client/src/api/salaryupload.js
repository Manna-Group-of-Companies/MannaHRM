import { apiCreate, apiCreateSubmitted, apiDelete, apiSubmitDraft, apiWrite, getDoc, listAll } from "@/api/client";
import { cancel } from "@/api/crud";
import { addLateSlips } from "@/api/payroll";
import { parseCsv } from "@/lib/basepayfile";
import { assignmentDoc } from "@/lib/salarysetup";
import {
	UPLOAD_HEADS, cellValue, insuranceDoc, setupFor, uploadComponentDoc, uploadRow, uploadStructureDoc,
} from "@/lib/salaryupload";
import { downloadWorkbook } from "@/lib/xlsx";
import { HEAD_FILL } from "@/lib/fills";

/* ---------------------------------------------------------------------------
   Salary Setup → Upload salaries: the reads and writes. The rules are in
   lib/salaryupload.js; this file only fetches and saves, under the signed-in
   person's own roles, with the site checking every document.
   --------------------------------------------------------------------------- */

const BASE = ["name", "employee_number", "employee_name", "company", "status", "department", "salary_mode"];
const BANK = ["custom_bank_percent", "custom_bank_amount"];

/** Everybody, with how they are paid. A site without the two bank fields
    refuses the whole read, so it is asked again without them, and the page
    says the split cannot be saved yet instead of saving it nowhere. */
export async function loadUploadPeople() {
	try {
		return { people: await listAll("Employee", [...BASE, ...BANK], null, 500), bankFields: true };
	} catch {
		return { people: await listAll("Employee", BASE, null, 500), bankFields: false };
	}
}

const bytesOf = (file) => (file.arrayBuffer
	? file.arrayBuffer()
	: new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsArrayBuffer(file); }));

/** The first sheet with anything in it, as rows — a cell formatted as a
    percentage comes back as "12%", not 0.12. */
export async function readUploadTable(file) {
	if (/\.csv$/i.test(file.name || "")) return parseCsv(new TextDecoder().decode(await bytesOf(file)).replace(/^﻿/, ""));
	const ExcelJS = (await import("exceljs")).default;
	const wb = new ExcelJS.Workbook();
	await wb.xlsx.load(await bytesOf(file));
	const ws = wb.worksheets.find((w) => w.actualRowCount > 0);
	if (!ws) return [];
	const out = [];
	ws.eachRow({ includeEmpty: true }, (row, r) => {
		const cells = [];
		row.eachCell({ includeEmpty: true }, (c, i) => { cells[i - 1] = cellValue(c); });
		out[r - 1] = cells;
	});
	return Array.from(out, (r) => r || []);
}

/** The list to fill in: everybody in the company, with what the site holds. */
export async function downloadUploadList(people, assignments, company, insurance = []) {
	const ExcelJS = (await import("exceljs")).default;
	const wb = new ExcelJS.Workbook();
	wb.creator = "Manna HR";
	const ws = wb.addWorksheet("Salaries");
	ws.addRow(UPLOAD_HEADS).eachCell((c) => {
		c.font = { bold: true, color: { argb: "FFFFFFFF" } };
		c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD_FILL } };
	});
	ws.getCell("E1").note = "The part of the salary paid by bank; the rest of the salary is paid in cash. Empty leaves it as it is. A Bank % column works too.";
	ws.getCell("F1").note = "Rupees a month paid in cash on top of the salary. Not on the slip, no PF or ESI on it. Empty leaves it as it is; 0 clears it.";
	ws.getCell("G1").note = "12 for 12%. 0 for somebody who is not in PF. Empty leaves somebody who already has a salary as they are.";
	ws.getCell("H1").note = "0.75 for 0.75%. 0 for somebody who is not in ESI. Empty leaves somebody who already has a salary as they are.";
	ws.getCell("I1").note = "Rupees a month, taken from the pay. Empty for nobody.";
	for (const p of people) ws.addRow(uploadRow(p, assignments || [], insurance || []));
	[14, 30, 20, 16, 14, 14, 10, 10, 18].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
	for (const c of [4, 5, 6, 9]) ws.getColumn(c).numFmt = "#,##0.00";
	ws.views = [{ state: "frozen", ySplit: 1 }];
	await downloadWorkbook(wb, `Salaries${company ? " " + company : ""}.xlsx`);
}

/** The company's draft and submitted slips a salary changed from this date
    reaches. */
export const loadSlipsReached = (company, from) => listAll("Salary Slip",
	["name", "employee", "start_date", "end_date", "docstatus"],
	[["company", "=", company], ["end_date", ">=", from], ["docstatus", "<", 2]], 500);

/** One person's salary changed: a new assignment from the date, carrying what
    the old one said beside the salary. One starting that very day is cancelled
    first, and put back if the site refuses the new one. */
async function changeSalary(l, company) {
	const { from, replace } = l.change;
	const was = await getDoc("Salary Structure Assignment", l.current.name);
	if (!was || Number(was.docstatus) !== 1 || Number(was.base) !== l.current.base || was.salary_structure !== l.current.structure) {
		throw new Error("the salary on the site changed after the sheet was read — choose the file again");
	}
	const doc = (base, structure, cash) => {
		const d = assignmentDoc({ employee: l.employee, base }, structure, from, company);
		for (const k of ["variable", "income_tax_slab", "payroll_payable_account"]) if (was[k]) d[k] = was[k];
		if (Number(cash) > 0) d.custom_cash_amount = Number(cash);
		return d;
	};
	const next = doc(l.salary, l.structure, l.cashSet ?? was.custom_cash_amount);
	if (!replace) return void await apiCreateSubmitted("Salary Structure Assignment", next);

	const c = await cancel("Salary Structure Assignment", was.name);
	if (!c.ok) throw new Error(`the salary starting ${from} could not be cancelled — ${c.error}. Nothing was changed`);
	try {
		await apiCreateSubmitted("Salary Structure Assignment", next);
	} catch (e) {
		const why = e.message || String(e);
		try {
			await apiCreateSubmitted("Salary Structure Assignment", doc(was.base, was.salary_structure, was.custom_cash_amount));
		} catch (e2) {
			throw new Error(`the new salary was refused — ${why} — and the old one could not be made again (${e2.message || e2}). They have no salary from ${from}: upload one for them`);
		}
		throw new Error(`the new salary was refused — ${why}. The old one was made again as it was`);
	}
}

/** The draft slips of the salaries just changed, made again by one run a month.
    A draft is a calculation, not a payment. */
async function remakeSlips(lines, company, step) {
	const out = { slips: 0, slipErrors: [] };
	const months = new Map();
	for (const l of lines) for (const s of l.change.drafts) {
		const k = `${s.start_date}|${s.end_date}`;
		months.set(k, [...(months.get(k) || []), { l, s }]);
	}
	for (const [k, rows] of [...months].sort()) {
		const [start, end] = k.split("|");
		const ym = start.slice(0, 7);
		step(`making the draft slips for ${ym} again`);
		const gone = [];
		for (const { l, s } of rows) {
			try {
				await apiDelete("Salary Slip", s.name);
				gone.push(l);
			} catch (e) {
				out.slipErrors.push(`${l.name}, ${ym}: still on the old salary — ${e.message || e}`);
			}
		}
		if (!gone.length) continue;
		try {
			const r = await addLateSlips(company, start, end, end, gone.map((l) => l.employee));
			out.slips += r.count;
			for (const l of gone.filter((x) => !r.employees.includes(x.employee))) out.slipErrors.push(`${l.name}, ${ym}: the draft was removed and not made again`);
		} catch (e) {
			out.slipErrors.push(`${gone.map((l) => l.name).join(", ")}, ${ym}: the draft was removed and not made again — ${e.message || e}`);
		}
	}
	return out;
}

/** Save these lines of a plan: the missing components, then the missing structures, then each
    person on their own — a refusal for one does not stop the rest, and the
    page can say which it was. Nothing is undone on a failure; every document
    made is one hrms accepted.
    @param lines toSave(plan, ticked)
    @returns {Promise<{made: object[], failed: {employee, name, error}[], slips: number, slipErrors: string[], setupError?: string}>} */
export async function saveUpload(plan, lines, from, company, comps, onStep = () => {}) {
	const made = [];
	const failed = [];
	const setup = setupFor(plan, lines);
	const newComps = setup.components.filter((x) => !x.exists);
	const structs = setup.structures.filter((x) => !x.exists);
	/* The count is every document written, components and structures included,
	   so the percentage does not sit at 0% while those are made. */
	const total = newComps.length + structs.length + lines.length;
	let done = 0;
	const step = (text) => onStep(text, done++, total);

	for (const c of newComps) {
		step(`making the ${c.name} component`);
		try {
			await apiCreate("Salary Component", uploadComponentDoc(c));
		} catch (e) {
			return { made, failed, slips: 0, slipErrors: [], setupError: `The ${c.name} salary component could not be made — ${e.message || e}. Nothing else was saved.` };
		}
	}

	const moved = [];
	const broken = new Map();
	for (const s of structs) {
		step(`making ${s.name}`);
		try {
			await apiCreateSubmitted("Salary Structure", uploadStructureDoc(s.pf, s.esi, company, plan.roles, plan.method));
		} catch (e) {
			broken.set(s.name, e.message || String(e));
		}
	}

	for (const l of lines) {
		step(`saving ${l.name}`);
		try {
			if ((l.assign || l.change) && broken.has(l.structure)) throw new Error(`${l.structure} could not be made — ${broken.get(l.structure)}`);
			if (l.change) {
				await changeSalary(l, company);
				moved.push(l);
			} else if (l.assign) {
				const doc = assignmentDoc({ employee: l.employee, base: l.salary }, l.structure, from, company);
				if (l.cashSet !== null && l.cashSet !== undefined) doc.custom_cash_amount = l.cashSet;
				await apiCreateSubmitted("Salary Structure Assignment", doc);
			} else if (l.cashSet !== null && l.cashSet !== undefined) {
				/* On the salary in force: the field may change after submit. */
				const r = await apiWrite("Salary Structure Assignment", l.current.name, { custom_cash_amount: l.cashSet });
				if (!r.ok) throw new Error(`the cash beside the salary was refused — ${r.error || "no reason given"}`);
			}
			if (Object.keys(l.patch).length) {
				const r = await apiWrite("Employee", l.employee, l.patch);
				if (!r.ok) throw new Error(`${l.assign || l.change ? "the salary is saved, but " : ""}the bank and cash split was refused — ${r.error || "no reason given"}`);
			}
			if (l.insure) {
				/* Made, then submitted: a draft takes nothing from anybody's pay. */
				try {
					const ins = await apiCreate("Additional Salary", insuranceDoc(l, from, company, plan.roles));
					await apiSubmitDraft("Additional Salary", ins.name);
				} catch (e) {
					throw new Error(`${l.assign || l.change || Object.keys(l.patch).length ? "the rest is saved, but " : ""}the health insurance was refused — ${e.message || e}`);
				}
			}
			made.push(l);
		} catch (e) {
			failed.push({ employee: l.employee, name: l.name, error: e.message || String(e) });
		}
	}
	const redone = await remakeSlips(moved, company, (text) => onStep(text, done, total));
	onStep("reading it back", total, total);
	return { made, failed, ...redone };
}
