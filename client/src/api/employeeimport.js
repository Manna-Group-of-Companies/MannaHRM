import { apiCreate, apiWrite, listAll } from "@/api/client";
import { readResponses } from "@/lib/onboardimport";
import { downloadWorkbook } from "@/lib/xlsx";
import { HEAD_FILL } from "@/lib/fills";
import {
	IMPORT_COLUMNS, IMPORT_FIELDS, IMPORT_READ, mapHeaders, planImport, sheetProblem, sheetRow, verifyRow,
} from "@/lib/employeeimport";

/* ---------------------------------------------------------------------------
   Employees → Import from Excel's reads and writes. Employee only: created
   with `apiCreate`, changed with `apiWrite` as a patch of what differs — the
   same two calls Create Employee and Employee Profile make, under the
   signed-in person's own roles, with the site's validation behind each.
   --------------------------------------------------------------------------- */

/* Frappe refuses the whole read for one field it does not have, and names that
   field and no other. The exact sentence, because "status code 500" would
   otherwise read as a site with no `status`. */
const LACKS = /not permitted in query:\s*`?([a-z0-9_]+)/i;

/** People with every importable field the site has, and which it has not.

    **Only the field it names is dropped.** Until 2 January 2027 one missing
    field dropped every custom one: the Head Office tag went out with the
    dashboard before the site had it, and ten people saved correctly were
    reported as holding no Aadhaar, PAN or father's name.
    @returns {Promise<{rows: object[], missing: Set<string>}>} */
async function readEmployees(filters = null) {
	const missing = new Set();
	for (;;) {
		try {
			const rows = await listAll("Employee", IMPORT_READ.filter((f) => !missing.has(f)), filters, 500);
			return { rows, missing };
		} catch (e) {
			const field = LACKS.exec(String(e?.message || ""))?.[1];
			if (!IMPORT_READ.includes(field) || missing.has(field)) throw e;
			missing.add(field);
		}
	}
}

/** Everybody, with every importable field — the list the page loads holds
    only some, and comparing against a field it never read would call every
    filled cell a change. */
export const loadFullEmployees = async () => (await readEmployees()).rows;

/** Download the sheet: headers only, or everybody in `people` to correct. */
export async function downloadSheet(people, everybody, company) {
	const ExcelJS = (await import("exceljs")).default;
	const wb = new ExcelJS.Workbook();
	wb.creator = "Manna HR";
	const ws = wb.addWorksheet("Employees");
	const head = ws.addRow(IMPORT_COLUMNS);
	head.eachCell((c, i) => {
		const req = IMPORT_FIELDS[i - 1].required;
		c.font = { bold: true, color: { argb: "FFFFFFFF" } };
		c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD_FILL } };
		if (req) c.note = "Needed for a new person";
	});
	for (const e of people) ws.addRow(sheetRow(e, everybody));
	IMPORT_FIELDS.forEach((f, i) => {
		ws.getColumn(i + 1).width = Math.max(12, f.label.length + 2);
		if (f.type === "date") ws.getColumn(i + 1).numFmt = "dd-mm-yyyy";
	});
	ws.views = [{ state: "frozen", ySplit: 1 }];
	const what = people.length ? "Employees" : "New employees";
	await downloadWorkbook(wb, `${what}${company ? " " + company : ""}.xlsx`);
}

/** Read an uploaded sheet and plan it against the full records. */
export async function readSheet(file, s, access) {
	const rows = await readResponses(file);
	if (!rows.length) throw new Error("The sheet has no rows under its header.");
	const { map, unknown } = mapHeaders(Object.keys(rows[0]));
	const bad = sheetProblem(map);
	if (bad) throw new Error(bad);
	const full = await readEmployees().catch(() => null);
	const employees = full?.rows || s.employees;
	return { unknown, lines: planImport(rows, map, { ...s, employees }, { ...access, missing: full?.missing }) };
}

/** Write every new and changed row, one at a time and each on its own.
    @returns {Promise<{done: object[], failed: object[]}>} */
export async function applyImport(lines, onStep = () => {}) {
	const done = [];
	const failed = [];
	for (const l of lines.filter((x) => x.status === "new" || x.status === "update")) {
		try {
			if (l.status === "new") {
				const made = await apiCreate("Employee", l.patch);
				done.push({ ...l, employee: made?.name || "" });
			} else {
				const r = await apiWrite("Employee", l.employee, l.patch);
				if (!r.ok) throw new Error(r.error || "refused");
				done.push(l);
			}
		} catch (e) {
			failed.push({ ...l, error: e.message || String(e) });
		}
		onStep(done.length + failed.length);
	}
	return { done, failed };
}

/** Read back every saved row from the site and say whether it holds what the
    sheet said — a new person found by the Emp Code they were given, a changed
    one by their record. One read for all of them.
    @returns {Promise<Map<number, object>>} row number → verifyRow's answer */
export async function verifySaved(done) {
	const out = new Map();
	if (!done.length) return out;
	const codes = done.map((l) => String(l.code));
	const { rows } = await readEmployees([["employee_number", "in", codes]]).catch(() => ({ rows: [] }));
	const byCode = new Map(rows.map((r) => [String(r.employee_number).trim().toUpperCase(), r]));
	for (const l of done) out.set(l.row, verifyRow(l, byCode.get(String(l.code).trim().toUpperCase()) || null));
	return out;
}
