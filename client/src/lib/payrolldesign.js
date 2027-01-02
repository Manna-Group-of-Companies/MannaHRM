/* The five-sheet payroll workbook from the September 2026 reference. The source
   rows remain the full Salary Slip/register rows; these tabs are views for the
   payment workflow, not alternate wage or ESI calculations.

   The five tabs are Manna Rubber Products' (MRPPL), and Soorya Rubbers is paid
   with it: picking MRPPL in the top bar brings Soorya in too. Every other
   company gets the same tabs but Soorya's, under its own abbreviation — never MRPPL's, which
   is where they landed while "Manna" in a name was enough to count as MRPPL
   (12 October 2026). */

const text = (v) => String(v || "").trim().toLowerCase();
const money = (v) => Number(v) || 0;
const has = (v, re) => re.test(text(v));

/** Manna Rubber Products, under any spelling the site or the sheet uses —
    HR has called it "Manna Rubber Park" as well. */
export const isMrppl = (name) => has(name, /manna rubber (products|park)|\bmrppl\b/);
/** Soorya Rubbers — "Surya" too, as HR writes it. */
export const isSoorya = (name) => has(name, /soo?rya|surya/);

/** The companies a 5-tab download covers for the company picked in the top
    bar: every one for "All companies", MRPPL with Soorya, any other on its own. */
export function designCompanies(companies, picked) {
	const all = (companies || []).filter((c) => c && c.name);
	if (!picked) return all;
	if (isMrppl(picked)) return all.filter((c) => c.name === picked || isSoorya(c.name));
	return all.filter((c) => c.name === picked);
}

/** Who Soorya Rubbers pays while their record is on Manna Rubber's books (HR, 2
    January 2027): SUNNY M J, and nobody else. By code, because nothing on the
    record says it, and moving him to another company there would take his leave
    and attendance with him. Anybody whose record does name Soorya is on the tab
    without being listed. */
const SOORYA_CODES = new Set(["MRP-151"]);

function sooryaRow(r) {
	return SOORYA_CODES.has(String(r.code || "").trim().toUpperCase()) || isSoorya(r.company) || isSoorya(r.branch) || isSoorya(r._co);
}

/** BMS's workers (HR, 29 October 2026): Factor HR wrote "(BMS)" after their
    code — HPT-103(BMS) — and kept it in the old code. They are labour supply,
    paid in cash by hand, so they go on the Labour supply tab with their
    attendance whatever their record's department says. */
const BMS = /\(\s*bms\s*\)/i;
export const bmsRow = (r) => BMS.test(`${r.code || ""} ${r.oldCode || ""}`);

/** Who goes on a Labour supply tab: the BMS codes and nobody else (HR, 14
    November 2026). It used to take anybody whose employment type, department,
    designation or branch said contract, labour or manpower as well, which put
    the company's own people on a tab that is paid in cash by hand. */
export const labourRow = bmsRow;

/** Whether a person takes any of their net pay home in cash, by their own
    salary structure — what Salary Setup's upload put on their Employee record:
    Salary Mode Cash (all cash), or a bank share or bank amount that leaves some
    of the net over (9 October 2026). Somebody with neither is paid by bank, and
    only the Diff Cash limit can send part of their pay to cash. */
export function paysCash(r) {
	if (text(r.salaryMode) === "cash") return true;
	/* The Cash field on their salary assignment: cash beside the salary. */
	if (Number(r.cashPay) > 0) return true;
	const pct = Number(r.bankPercent);
	if (pct > 0) return pct < 100;
	const amt = Number(r.bankAmount);
	if (!(amt > 0)) return false;
	/* The split is of the salary (registerxlsx `writePaymentSplit`), so there
	   is cash whenever the salary is more than the bank sum — whatever the net,
	   which a preview row does not even have. A row with neither stays on:
	   on Cash-1 its cash comes to 0 by formula, while left off it a person's
	   cash goes unpaid, the expensive way round (13 October 2026, ₹29,000 with
	   ₹21,000 by bank that never reached Cash-1). */
	const known = (v) => v !== undefined && v !== null && v !== "";
	if (known(r.base) && money(r.base) > 0) return money(r.base) > amt;
	if (known(r.net)) return money(r.net) > amt;
	return true;
}

/** Everybody on the month's register, with pay only where a salary structure
    gives one (HR, 1 January 2027): somebody with no submitted Salary Structure
    Assignment from on or before the month's last day is `attendanceOnly`, and
    the sheet shows their attendance and no money. From 14 October 2026 they
    were left out of the file, so a company still being given its salaries
    downloaded three people.

    `preview` is previewRows' rows. In a month with slips it is where somebody
    with no slip comes from, and they are attendance only whether or not they
    have a structure: that month's figures are the slips', and a pay worked out
    beside them would be one no slip carries. */
export function withAttendanceOnly(rows, preview, assignments, end) {
	const has = new Set((assignments || [])
		.filter((a) => Number(a.docstatus ?? 1) === 1 && (!end || String(a.from_date) <= String(end)))
		.map((a) => a.employee));
	/* `kind` is what marks a row, and the sheet it is on, as the preview's sums. */
	const bare = (r) => ({ ...r, kind: undefined, attendanceOnly: true });
	const on = new Set((rows || []).map((r) => r.employee));
	const codeOf = (r) => String(r.code || r.employee || "");
	/* Labour supply is paid in cash by hand, not from a salary structure, so
	   its rows are left as they are. */
	return [
		...(rows || []).map((r) => (has.has(r.employee) || labourRow(r) ? r : bare(r))),
		...(preview || []).filter((r) => !on.has(r.employee)).map(bare),
	].sort((a, b) => codeOf(a).localeCompare(codeOf(b), "en", { numeric: true }))
		.map((r, i) => ({ ...r, srl: i + 1 }));
}

/** A month with slips, with its labour supply off the attendance instead
    (HR, 30 October 2026). Labour supply — BMS's workers above all — is paid in
    cash by hand and has no slip, so a register built from slips alone leaves
    the Labour supply tab empty. Its people come from the preview, which is the
    attendance; everybody else stays on their slip.
    @param slipRows registerRows' rows  @param preview previewRows' rows */
export function withLabourPreview(slipRows, preview) {
	const labour = (preview || []).filter(labourRow);
	const ids = new Set(labour.map((r) => r.employee));
	return [...(slipRows || []).filter((r) => !labourRow(r) && !ids.has(r.employee)), ...labour];
}

/** Each row with the person's actual salary (Employee Actual Salary, 14 October
    2026): their latest row from on or before the month's last day. Shown on
    Diff Cash beside the payroll figures and read by nothing that pays. */
export function withActualSalary(rows, actuals, end) {
	const latest = new Map();
	for (const a of actuals || []) {
		if (!a.employee || !(Number(a.actual_salary) > 0) || String(a.from_date) > String(end)) continue;
		const had = latest.get(a.employee);
		if (!had || String(a.from_date) > String(had.from_date)) latest.set(a.employee, a);
	}
	return (rows || []).map((r) => (latest.has(r.employee) ? { ...r, actualSalary: Number(latest.get(r.employee).actual_salary) } : r));
}

/** Each row with the person's late coming and early going over the month, in
    minutes (HR, 2 January 2027) — shown on every tab, and no pay is worked out
    from it. `late` is features/attendance/latemonth.js's map, or null when the
    site would not answer; a side it has nothing for stays off the row, and its
    cell empty, because 0 would say the person was never late. */
export function withLateMinutes(rows, late) {
	return (rows || []).map((r) => {
		const m = late && late.get(r.employee);
		return m ? { ...r, lateMin: m.late, earlyMin: m.early } : r;
	});
}

/** A short name for a company's tabs: its abbreviation, else its initials. */
const shortOf = (p) => String(p.abbr || "").trim()
	|| String(p.title || p.company || "").split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0].toUpperCase()).join("").slice(0, 8)
	|| "Co";

/** Salary, Cash and Diff Cash for one set of rows. */
function payTabs(rows, { prefix, company, bankCap, allPreview }) {
	/* Cash-1 is everybody whose own structure pays them some cash, with their
	   take-home cash worked out per person on the sheet (registerxlsx `cashTab`). */
	/* The two cash tabs hand pay over, so somebody with none yet is on Salary-1
	   alone, whatever their record says about cash. */
	const paid = rows.filter((r) => !r.attendanceOnly);
	const cash = paid.filter(paysCash);
	const salary = rows.filter((r) => r.attendanceOnly || text(r.salaryMode) !== "cash");
	/* Somebody whose record splits their pay (half by bank, say) is on the split
	   tab whatever their net, as well as anybody the limit splits. */
	const ownSplit = (r) => Number(r.bankPercent) > 0 || Number(r.bankAmount) > 0 || Number(r.cashPay) > 0 || Number(r.actualSalary) > 0;
	const diffCash = paid.filter((r) => r._preview || ownSplit(r) || money(r.net) > bankCap);
	return [
		{ sheet: `${prefix} Salary-1`, company, rows: salary, preview: allPreview(salary) },
		{ sheet: `${prefix} Cash-1`, company, rows: cash, preview: allPreview(cash), paymentSplit: true, cashTab: true, bankCap },
		{ sheet: `${prefix} Diff Cash`, company, rows: diffCash, preview: allPreview(diffCash), paymentSplit: true, bankCap },
	];
}

/** Split the full payroll-register rows into the reference workbook's tabs.
    @param registers [{company, title?, abbr?, preview?, rows}] — one a company
    read, and one more for each other company BMS's workers were taken from */
export function payrollDesignParts(registers, { bankCap = 20000, pfShare } = {}) {
	/* `pfShare` is the EPF calculation HR chose for this file — 100 or 50, Basic
	   + DA as a share of the pay due — and it decides EPF wages on every tab. */
	const tag = (p) => (r) => ({
		...r,
		company: r.company || p.company || "",
		_co: p.company || r.company || "",
		_preview: Boolean(p.preview) || Boolean(r.kind),
		...(pfShare === 100 || pfShare === 50 ? { pfShare } : {}),
	});
	const allPreview = (group) => group.length > 0 && group.every((r) => r._preview);
	const inGroup = (p) => isMrppl(p.company) || isSoorya(p.company) || (!p.company && (p.rows || []).some((r) => isMrppl(r.company)));

	const parts = [];
	const group = (registers || []).filter(inGroup);
	if (group.length) {
		const rows = group.flatMap((p) => (p.rows || []).map(tag(p)));
		const mrppl = rows.filter((r) => !sooryaRow(r) && !labourRow(r));
		/* Numbered from 1, as on HR's sheet, not by their place among MRPPL's. */
		const soorya = rows.filter((r) => sooryaRow(r) && !labourRow(r)).map((r, i) => ({ ...r, srl: i + 1 }));
		const labour = rows.filter(labourRow);
		parts.push(
			...payTabs(mrppl, { prefix: "MRPPL", company: "Manna Rubber Products Pvt.Ltd", bankCap, allPreview }),
			{ sheet: "Soorya Rubbers", company: "Transferred to Soorya Rubbers", rows: soorya, preview: allPreview(soorya) },
			{ sheet: "Labour supply", company: "Manna Rubber Products Pvt.Ltd", rows: labour, preview: allPreview(labour) },
		);
	}
	/* One set of tabs a company, however many registers came for it. The
	   download adds BMS's workers from every other company as a register of their
	   own, and each one made the whole set again — "HRI Salary-1 (2)", "(3)" —
	   empty but for a worker or two (HR, 2 January 2027). */
	const others = new Map();
	for (const p of (registers || []).filter((x) => !inGroup(x))) {
		const key = p.company || p.title || "";
		others.set(key, [...(others.get(key) || []), p]);
	}
	/* The names are MRPPL's own, so a company's file has a plain "Labour supply"
	   too. A workbook cannot hold two of one name, so with several companies in
	   it the tab says whose it is. */
	const alone = !group.length && others.size === 1;
	for (const own of others.values()) {
		const rows = own.flatMap((p) => (p.rows || []).map(tag(p)));
		const title = own[0].title || own[0].company;
		const prefix = shortOf(own[0]);
		const labour = rows.filter(labourRow);
		parts.push(
			...payTabs(rows.filter((r) => !labourRow(r)), { prefix, company: title, bankCap, allPreview }),
			{ sheet: alone ? "Labour supply" : `${prefix} Labour supply`, company: title, rows: labour, preview: allPreview(labour) },
		);
	}
	return parts.map((p) => ({ ...p, lateCols: true, count: p.rows.length }));
}

/** The 5-tab Excel is the month's payment file, so it carries Active people
    only (HR, 12 October 2026). Somebody whose record says Left, Suspended or
    Inactive is taken out and named, so their last pay goes through Full & Final
    rather than missing. A row whose status could not be read stays in: a
    payment file that silently dropped somebody is the costlier mistake.
    @returns {{registers: object[], out: {name, code, status, company}[]}} */
export function activeOnly(registers) {
	const out = [];
	const kept = (registers || []).map((p) => ({
		...p,
		rows: (p.rows || []).filter((r) => {
			if (!r.status || r.status === "Active") return true;
			out.push({ name: r.name, code: r.code, status: r.status, company: p.title || p.company });
			return false;
		}),
	}));
	return { registers: kept, out };
}
