import { describe, expect, it } from "vitest";

import { bankShareOf } from "@/lib/register";
import { registerBook, registerWorkbook } from "@/lib/registerxlsx";
import { activeOnly, designCompanies, payrollDesignParts, paysCash, withActualSalary, withAttendanceOnly, withLabourPreview, withLateMinutes } from "@/lib/payrolldesign";

/* ---------------------------------------------------------------------------
   How a person's net pay is handed over — part to their bank account, the rest
   in cash — recorded on the register (9 October 2026). The rule pinned here is
   that the split is only that: the wage, ESI, PF and PT on the register stay the
   full figures, whatever share goes by bank.
   --------------------------------------------------------------------------- */

const days = Array.from({ length: 30 }, () => 1);
const slip = (code, net, extra = {}) => ({
	srl: 1, code, name: `Person ${code}`, days, paymentDays: 30, state: "Submitted",
	gross: net + 200, deduction: 200, net, esi: 150, company: "Manna Rubber Products Pvt.Ltd", ...extra,
});

describe("a person's bank share", () => {
	it("is a percentage when the record has one, never above 100", () => {
		expect(bankShareOf({ custom_bank_percent: 50 })).toEqual({ bankPercent: 50, bankAmount: "" });
		expect(bankShareOf({ custom_bank_percent: 150 }).bankPercent).toBe(100);
	});

	it("is a fixed amount when there is no percentage, and nothing when neither is set", () => {
		expect(bankShareOf({ custom_bank_amount: 20000 })).toEqual({ bankPercent: "", bankAmount: 20000 });
		expect(bankShareOf({ custom_bank_percent: 50, custom_bank_amount: 20000 }).bankAmount).toBe("");
		expect(bankShareOf({})).toEqual({ bankPercent: "", bankAmount: "" });
	});
});

describe("the bank and cash columns", () => {
	it("take the person's own cash share off the salary due, so PF and ESI come out of the bank part; the sheet's limit splits the net for everybody else", async () => {
		const rows = [slip("A1", 30000, { bankPercent: 50 }), slip("A2", 30000, { bankAmount: 10000 }), slip("A3", 30000)];
		const ws = (await registerWorkbook(rows, { ym: "2026-09", company: "C", paymentSplit: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(ws.getCell("CV2").value).toBe(20000);
		expect(ws.getCell("CW6").value).toMatchObject({ formula: "MIN(MAX(0,CR6),ROUND(BL6*50%,2))" });
		expect(ws.getCell("CV6").value).toMatchObject({ formula: "MAX(0,MAX(0,CR6)-CW6)" });
		expect(ws.getCell("CW7").value).toMatchObject({ formula: "IF(BE7>0,MIN(MAX(0,CR7),ROUND(BL7*MAX(0,BE7-10000)/BE7,2)),MAX(0,MAX(0,CR7)-10000))" });
		expect(ws.getCell("CV8").value).toMatchObject({ formula: "MIN(MAX(0,CR8),$CV$2)" });
		expect(ws.getCell("CW8").value).toMatchObject({ formula: "MAX(0,CR8-CV8)" });
	});

	it("lay Diff Cash out as HR's sheet — Net Payable, Paid by Bank, and Diff to be paid by Cash in yellow — one row a person", async () => {
		const rows = [slip("A1", 29664, { bankAmount: 19630 }), slip("A2", 15000)];
		const ws = (await registerWorkbook(rows, { ym: "2026-09", company: "C", paymentSplit: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect([ws.getCell("CU5").value, ws.getCell("CV5").value, ws.getCell("CW5").value])
			.toEqual(["Net Payable After Round up", "Paid by Bank", "Diff to be paid by Cash"]);
		expect(ws.getCell("CW5").fill.fgColor.argb).toBe("FFFFFF00");
		expect(ws.getCell("CW6").fill.fgColor.argb).toBe("FFFFFF00");
		expect(ws.getCell("C6").value).toBe("A1");
		expect(ws.getCell("C7").value).toBe("A2");
	});

	it("carry no separate Actual Salary column — Net Payable is the actual salary", async () => {
		const ws = (await registerWorkbook([slip("A1", 18000, { actualSalary: 29000 })], { ym: "2026-09", company: "C", paymentSplit: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(ws.getCell("CX5").value).toBe(null);
		expect(ws.getCell("CU5").value).toBe("Net Payable After Round up");
	});

	it("show the actual salary as Net Payable on Diff Cash only, the payroll net by bank, and the rest as cash", async () => {
		const paul = slip("MRP-293", 18322, { base: 21000, cashPay: 8000, actualSalary: 29000 });
		const diff = (await registerWorkbook([paul], { ym: "2026-09", company: "C", paymentSplit: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(diff.getCell("CU6").value).toMatchObject({ formula: "ROUND(29000*IF(BE6>0,MIN(1,BL6/BE6),1),2)" });
		expect(diff.getCell("CV6").value).toMatchObject({ formula: "MIN(MAX(0,CR6),CU6)" });
		expect(diff.getCell("CW6").value).toMatchObject({ formula: "MAX(0,CU6-CV6)" });
		/* Cash-1 keeps the payroll net, and its cash is the Cash field. */
		const cash1 = (await registerWorkbook([paul], { ym: "2026-09", company: "C", paymentSplit: true, cashTab: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(cash1.getCell("CU6").value).toMatchObject({ formula: "CR6" });
		expect(cash1.getCell("CW6").value).toMatchObject({ formula: "ROUND(8000*IF(BE6>0,MIN(1,BL6/BE6),1),2)" });
	});

	it("leave the actual salary off Cash-1", async () => {
		const ws = (await registerWorkbook([slip("A1", 18000, { cashPay: 8000, actualSalary: 29000 })], { ym: "2026-09", company: "C", paymentSplit: true, cashTab: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(ws.getCell("CX5").value).toBe(null);
	});

	it("leave ESI and the net at the full figures, whatever share goes by bank", async () => {
		const rows = [slip("A1", 30000, { bankPercent: 50 }), slip("A2", 30000)];
		const ws = (await registerWorkbook(rows, { ym: "2026-09", company: "C", paymentSplit: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(ws.getCell("BW6").value).toBe(150);
		expect(ws.getCell("BW7").value).toBe(150);
		expect(ws.getCell("CR6").value).toBe(30000);
		expect(ws.getCell("CU6").value).toMatchObject({ formula: "CR6" });
	});
});

describe("the five-tab workbook's split tab", () => {
	it("carries anybody whose record splits their pay, even with a net under the limit", () => {
		const parts = payrollDesignParts([{ company: "Manna Rubber Products Pvt.Ltd", rows: [
			slip("H1", 15000, { bankPercent: 50 }), slip("U1", 15000), slip("O1", 30000),
		] }], { bankCap: 20000 });
		const diff = parts.find((p) => p.sheet === "MRPPL Diff Cash");
		expect(diff.rows.map((r) => r.code)).toEqual(["H1", "O1"]);
		expect(parts.find((p) => p.sheet === "MRPPL Salary-1").rows.map((r) => r.code)).toEqual(["H1", "U1", "O1"]);
	});
});

describe("MRPPL Cash-1, by each person's own salary structure", () => {
	const MR = "Manna Rubber Products Pvt.Ltd";
	const people = [
		slip("ALLCASH", 12000, { salaryMode: "Cash" }),
		slip("HALF", 26000, { salaryMode: "Bank", bankPercent: 50 }),
		slip("FIXED", 20000, { salaryMode: "Bank", bankAmount: 15000 }),
		slip("ALLBANK", 30000, { salaryMode: "Bank", bankPercent: 100 }),
		slip("NOSPLIT", 30000, { salaryMode: "Bank" }),
		slip("BANKCOVERS", 14000, { salaryMode: "Bank", bankAmount: 15000 }),
	];

	it("takes everybody whose structure pays them some cash, and nobody it pays wholly by bank", () => {
		expect(people.filter(paysCash).map((r) => r.code)).toEqual(["ALLCASH", "HALF", "FIXED"]);
		const parts = payrollDesignParts([{ company: MR, rows: people }], { bankCap: 20000 });
		expect(parts.find((x) => x.sheet === "MRPPL Cash-1").rows.map((r) => r.code)).toEqual(["ALLCASH", "HALF", "FIXED"]);
		expect(parts.find((x) => x.sheet === "MRPPL Salary-1").rows.map((r) => r.code)).toEqual(["HALF", "FIXED", "ALLBANK", "NOSPLIT", "BANKCOVERS"]);
	});

	it("puts a preview row with a fixed bank sum on Cash-1 by its salary, since a preview has no net yet", () => {
		const preview = [
			{ code: "MRP-293", name: "PAUL SUNNY", salaryMode: "Bank", bankAmount: 12000, base: 21000 },
			{ code: "COVERED", name: "Covered", salaryMode: "Bank", bankAmount: 15000, base: 14000 },
			{ code: "NOBASE", name: "No base", salaryMode: "Bank", bankAmount: 12000 },
		];
		expect(preview.filter(paysCash).map((r) => r.code)).toEqual(["MRP-293", "NOBASE"]);
		const parts = payrollDesignParts([{ company: MR, preview: true, rows: preview }], { bankCap: 20000 });
		expect(parts.find((x) => x.sheet === "MRPPL Cash-1").rows.map((r) => r.code)).toEqual(["MRP-293", "NOBASE"]);
	});

	it("works each person's cash take-home out of their own share, never the limit, and none by bank for an all-cash person", async () => {
		const parts = payrollDesignParts([{ company: MR, rows: people }], { bankCap: 20000 });
		const cash = parts.find((x) => x.sheet === "MRPPL Cash-1");
		const ws = (await registerWorkbook(cash.rows, { ym: "2026-09", company: MR, paymentSplit: true, cashTab: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(ws.getCell("CW5").value).toBe("Cash take-home (₹)");
		expect(ws.getCell("CV2").value).toBe(null);
		expect(ws.getCell("CV6").value).toMatchObject({ formula: "0" });
		expect(ws.getCell("CW7").value).toMatchObject({ formula: "MIN(MAX(0,CR7),ROUND(BL7*50%,2))" });
		expect(ws.getCell("CW8").value).toMatchObject({ formula: "IF(BE8>0,MIN(MAX(0,CR8),ROUND(BL8*MAX(0,BE8-15000)/BE8,2)),MAX(0,MAX(0,CR8)-15000))" });
		expect(ws.getCell("CW6").value).toMatchObject({ formula: "MAX(0,CR6-CV6)" });
	});

	it("keeps the cash at the sheet's own figure — ₹29,000 with ₹21,000 by bank is ₹8,000 cash, and PF and ESI come out of the bank part", async () => {
		const paul = { code: "MRP-293", name: "PAUL SUNNY", salaryMode: "Bank", bankAmount: 21000, base: 29000, kind: "Salary", days: [] };
		const ws = (await registerWorkbook([paul], { ym: "2026-09", company: MR, paymentSplit: true, cashTab: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(ws.getCell("BE6").value).toBe(29000);
		/* A full month: BL (salary due) is 29,000, so the cash is 29,000 × 8,000 / 29,000. */
		expect(ws.getCell("CW6").value).toMatchObject({ formula: "IF(BE6>0,MIN(MAX(0,CR6),ROUND(BL6*MAX(0,BE6-21000)/BE6,2)),MAX(0,MAX(0,CR6)-21000))" });
		expect(ws.getCell("CV6").value).toMatchObject({ formula: "MAX(0,MAX(0,CR6)-CW6)" });
	});

	it("shows the Cash field from the salary assignment on Cash-1, beside a net that all goes by bank", async () => {
		const paul = { code: "MRP-293", name: "PAUL SUNNY", salaryMode: "Bank", base: 21000, cashPay: 8000, kind: "Salary", days: [] };
		expect(paysCash(paul)).toBe(true);
		const parts = payrollDesignParts([{ company: MR, preview: true, rows: [paul] }], { bankCap: 20000 });
		expect(parts.find((x) => x.sheet === "MRPPL Cash-1").rows.map((r) => r.code)).toEqual(["MRP-293"]);
		const ws = (await registerWorkbook([paul], { ym: "2026-09", company: MR, paymentSplit: true, cashTab: true, bankCap: 20000 })).getWorksheet("Wages Register");
		expect(ws.getCell("CV6").value).toMatchObject({ formula: "MAX(0,CR6)" });
		/* ₹8,000 on a full month, cut like the salary for days not worked. */
		expect(ws.getCell("CW6").value).toMatchObject({ formula: "ROUND(8000*IF(BE6>0,MIN(1,BL6/BE6),1),2)" });
	});

	it("leaves the wage, ESI and net on Cash-1 at the full Salary Slip figures", async () => {
		const ws = (await registerWorkbook([slip("HALF", 26000, { bankPercent: 50 })], { ym: "2026-09", company: MR, paymentSplit: true, cashTab: true })).getWorksheet("Wages Register");
		expect(ws.getCell("BW6").value).toBe(150);
		expect(ws.getCell("CR6").value).toBe(26000);
	});
});

describe("EPF wages in the 5-tab Excel, by the calculation asked for on download", () => {
	it("puts the chosen calculation on every row of every tab", () => {
		const parts = payrollDesignParts([{ company: "Manna Rubber Products Pvt.Ltd", rows: [slip("A1", 30000), slip("A2", 10000)] }], { pfShare: 50 });
		expect(parts.flatMap((p) => p.rows).every((r) => r.pfShare === 50)).toBe(true);
		const none = payrollDesignParts([{ company: "Manna Rubber Products Pvt.Ltd", rows: [slip("A1", 30000)] }], {});
		expect(none.flatMap((p) => p.rows).some((r) => "pfShare" in r)).toBe(false);
	});

	it("works EPF wages out of the pay due for a PF member on a month with slips, and nothing for anybody else", async () => {
		const rows = [slip("PF", 20000, { pfMember: true, due: 19500, pfShare: 50 }), slip("NOPF", 20000, { pfMember: false, due: 19500, pfShare: 50 })];
		const ws = (await registerWorkbook(rows, { ym: "2026-09", company: "C" })).getWorksheet("Wages Register");
		expect(ws.getCell("BM6").model).toMatchObject({ formula: 'IF(BQ6="Yes",BL6*50%,0)', result: 9750 });
		expect(ws.getCell("BM7").model).toMatchObject({ formula: 'IF(BQ7="Yes",BL7*50%,0)', result: 0 });
		const full = (await registerWorkbook([slip("PF", 20000, { pfMember: true, due: 19500, pfShare: 100 })], { ym: "2026-09", company: "C" })).getWorksheet("Wages Register");
		expect(full.getCell("BM6").model).toMatchObject({ formula: 'IF(BQ6="Yes",BL6*100%,0)', result: 19500 });
	});

	it("leaves EPF wages empty on a month with slips when the file was not asked for a calculation", async () => {
		const ws = (await registerWorkbook([slip("PF", 20000, { pfMember: true, due: 19500 })], { ym: "2026-09", company: "C" })).getWorksheet("Wages Register");
		expect(ws.getCell("BM6").value).toBe(null);
	});
});

describe("which companies the 5-tab Excel covers, by the company in the top bar", () => {
	const companies = [
		{ name: "Manna Rubber Products Private Limited", abbr: "MRPPL" }, { name: "Soorya Rubbers", abbr: "SR" },
		{ name: "Manna Treads", abbr: "MT" }, { name: "Manna Tyre UAE", abbr: "MTU" },
	];

	it("takes every company for All companies", () => {
		expect(designCompanies(companies, "").map((c) => c.abbr)).toEqual(["MRPPL", "SR", "MT", "MTU"]);
	});

	it("takes Soorya Rubbers with Manna Rubber Products, since they are paid together", () => {
		expect(designCompanies(companies, "Manna Rubber Products Private Limited").map((c) => c.abbr)).toEqual(["MRPPL", "SR"]);
		expect(designCompanies([...companies, { name: "Surya Rubber", abbr: "SU" }], "Manna Rubber Products Private Limited").map((c) => c.abbr))
			.toEqual(["MRPPL", "SR", "SU"]);
	});

	it("takes any other company on its own", () => {
		expect(designCompanies(companies, "Manna Treads").map((c) => c.abbr)).toEqual(["MT"]);
	});

	it("gives another company its own tabs under its abbreviation, never MRPPL's", () => {
		const parts = payrollDesignParts([
			{ company: "Manna Rubber Products Private Limited", title: "Manna Rubber Products Pvt.Ltd", abbr: "MRPPL", rows: [slip("M1", 15000)] },
			{ company: "Soorya Rubbers", title: "Soorya Rubbers", abbr: "SR", rows: [slip("S1", 15000, { company: "Soorya Rubbers" })] },
			{ company: "Manna Treads", title: "Manna Treads Pvt.Ltd", abbr: "MT", rows: [slip("T1", 15000, { company: "Manna Treads Pvt.Ltd" })] },
		]);
		const where = (code) => parts.filter((p) => p.rows.some((r) => r.code === code)).map((p) => p.sheet);
		expect(where("M1")).toEqual(["MRPPL Salary-1"]);
		expect(where("S1")).toEqual(["Soorya Rubbers"]);
		expect(where("T1")).toEqual(["MT Salary-1"]);
		expect(parts.map((p) => p.sheet)).toEqual([
			"MRPPL Salary-1", "MRPPL Cash-1", "MRPPL Diff Cash", "Soorya Rubbers", "Labour supply",
			"MT Salary-1", "MT Cash-1", "MT Diff Cash", "MT Labour supply",
		]);
		expect(parts.find((p) => p.sheet === "MT Salary-1").company).toBe("Manna Treads Pvt.Ltd");
	});

	it("makes no MRPPL tabs for a file of another company alone", () => {
		const parts = payrollDesignParts([{ company: "Manna Treads", abbr: "MT", rows: [slip("T1", 15000, { company: "Manna Treads" })] }]);
		expect(parts.some((p) => p.sheet.startsWith("MRPPL") || p.sheet === "Soorya Rubbers")).toBe(false);
	});
});

describe("every company's file has the MRPPL file's tabs, less Soorya Rubbers (HR, 2 January 2027)", () => {
	const HRI = { company: "Hi-Tech Rubber Industries", title: "Hi-Tech Rubber Industries", abbr: "HRI" };
	const bms = (code, company) => ({ employee: code, code, company, kind: "Salary", days });
	/* As PayrollRun sends it: the company, then BMS's workers off each of the others. */
	const registers = [
		{ ...HRI, rows: [slip("HRI-003", 15000), slip("HRI-006", 30000)] },
		{ ...HRI, preview: true, rows: [bms("MRP-251(BMS)", "Manna Rubber Products Private Limited")] },
		{ ...HRI, preview: true, rows: [bms("HPT-099(BMS)", "Manna Treads"), bms("HPT-120(BMS)", "Manna Treads")] },
	];

	it("makes each tab once, with BMS's workers from every company on the one Labour supply tab", async () => {
		const parts = payrollDesignParts(registers);
		const names = ["HRI Salary-1", "HRI Cash-1", "HRI Diff Cash", "Labour supply"];
		expect(parts.map((p) => p.sheet)).toEqual(names);
		expect(parts[3].rows.map((r) => r.code)).toEqual(["MRP-251(BMS)", "HPT-099(BMS)", "HPT-120(BMS)"]);
		expect(parts[0].rows.map((r) => r.code)).toEqual(["HRI-003", "HRI-006"]);
		/* Their attendance is a preview; the company's own slips are still not one. */
		expect(parts.map((p) => p.preview)).toEqual([false, false, false, true]);
		const wb = await registerBook(parts, { ym: "2026-12" });
		expect(wb.worksheets.map((ws) => ws.name)).toEqual(names);
	});

	it("says whose Labour supply it is when the file holds several companies", () => {
		const mt = { company: "Manna Treads", abbr: "MT", rows: [slip("T1", 15000)] };
		expect(payrollDesignParts([...registers, mt]).map((p) => p.sheet)).toEqual([
			"HRI Salary-1", "HRI Cash-1", "HRI Diff Cash", "HRI Labour supply",
			"MT Salary-1", "MT Cash-1", "MT Diff Cash", "MT Labour supply",
		]);
	});
});

describe("SUNNY M J is paid by Soorya Rubbers, though his record is on Manna Rubber (HR, 2 January 2027)", () => {
	const MR = "Manna Rubber Products Private Limited";
	const where = (parts, code) => parts.filter((p) => p.rows.some((r) => r.code === code)).map((p) => p.sheet);

	it("puts him on the Soorya Rubbers tab alone, and leaves everybody else where they were", () => {
		const parts = payrollDesignParts([{ company: MR, abbr: "MRPPL", rows: [
			slip("MRP-150", 15000), slip("MRP-151", 30000, { srl: 21, bankPercent: 50 }), slip("MRP-1510", 15000),
		] }]);
		expect(where(parts, "MRP-151")).toEqual(["Soorya Rubbers"]);
		expect(parts.find((p) => p.sheet === "Soorya Rubbers").rows.map((r) => [r.srl, r.code])).toEqual([[1, "MRP-151"]]);
		expect(parts.find((p) => p.sheet === "MRPPL Salary-1").rows.map((r) => r.code)).toEqual(["MRP-150", "MRP-1510"]);
	});

	it("does so before he has a salary structure too, by his attendance", () => {
		const parts = payrollDesignParts([{ company: MR, abbr: "MRPPL", rows: [{ employee: "E1", code: "MRP-151", days, attendanceOnly: true }] }]);
		expect(where(parts, "MRP-151")).toEqual(["Soorya Rubbers"]);
	});
});

describe("only Active people in the 5-tab Excel", () => {
	it("leaves out anybody whose record is not Active, and names them", () => {
		const { registers, out } = activeOnly([{ company: "MRPPL", title: "Manna Rubber Products Pvt.Ltd", rows: [
			slip("A1", 15000, { status: "Active" }), slip("L1", 15000, { status: "Left" }), slip("S1", 15000, { status: "Suspended" }),
		] }]);
		expect(registers[0].rows.map((r) => r.code)).toEqual(["A1"]);
		expect(out).toEqual([
			{ name: "Person L1", code: "L1", status: "Left", company: "Manna Rubber Products Pvt.Ltd" },
			{ name: "Person S1", code: "S1", status: "Suspended", company: "Manna Rubber Products Pvt.Ltd" },
		]);
	});

	it("keeps somebody whose status could not be read, rather than dropping them from a payment file", () => {
		const { registers, out } = activeOnly([{ company: "C", rows: [slip("U1", 15000)] }]);
		expect(registers[0].rows.map((r) => r.code)).toEqual(["U1"]);
		expect(out).toEqual([]);
	});
});

describe("the actual salary on the 5-tab", () => {
	it("is each person's latest Employee Actual Salary from on or before the month's end", () => {
		const actuals = [
			{ employee: "E1", from_date: "2026-01-01", actual_salary: 25000 },
			{ employee: "E1", from_date: "2026-09-01", actual_salary: 29000 },
			{ employee: "E1", from_date: "2026-10-01", actual_salary: 31000 },
		];
		const [r] = withActualSalary([{ employee: "E1" }], actuals, "2026-09-30");
		expect(r.actualSalary).toBe(29000);
		expect(withActualSalary([{ employee: "E2" }], actuals, "2026-09-30")[0].actualSalary).toBe(undefined);
	});
});

describe("who the 5-tab carries", () => {
	it("is everybody, with pay only for a salary structure assigned by the month's end", () => {
		const rows = [{ employee: "AMAL" }, { employee: "PAUL" }, { employee: "NOSALARY" }, { employee: "LATER" }];
		const assignments = [
			{ employee: "AMAL", from_date: "2026-09-01", docstatus: 1 },
			{ employee: "PAUL", from_date: "2026-09-01", docstatus: 1 },
			{ employee: "LATER", from_date: "2026-10-01", docstatus: 1 },
			{ employee: "NOSALARY", from_date: "2026-09-01", docstatus: 2 },
		];
		const all = withAttendanceOnly(rows, [], assignments, "2026-09-30");
		expect(all.map((r) => [r.srl, r.employee, Boolean(r.attendanceOnly)])).toEqual([
			[1, "AMAL", false], [2, "LATER", true], [3, "NOSALARY", true], [4, "PAUL", false],
		]);
	});

	it("adds whoever has no slip in a month with slips, by attendance and never with a pay no slip carries", () => {
		const ssa = [{ employee: "A", from_date: "2026-09-01", docstatus: 1 }, { employee: "B", from_date: "2026-09-01", docstatus: 1 }];
		const all = withAttendanceOnly([slip("A", 15000, { employee: "A" })], [{ employee: "A", code: "A", kind: "Salary" }, { employee: "B", code: "B", kind: "Salary", base: 9000, days }], ssa, "2026-09-30");
		expect(all.map((r) => [r.code, Boolean(r.attendanceOnly), r.kind])).toEqual([["A", false, undefined], ["B", true, undefined]]);
		const parts = payrollDesignParts([{ company: "Manna Treads", abbr: "MT", rows: all }]);
		expect(parts[0].preview).toBe(false);
	});

	it("puts somebody with no structure on the salary tab and on neither tab that pays cash", () => {
		for (const preview of [true, false]) {
			const rows = [{ employee: "N", code: "N", days, salaryMode: "Cash", actualSalary: 20000, attendanceOnly: true }];
			const parts = payrollDesignParts([{ company: "Manna Rubber Products Pvt.Ltd", preview, rows }]);
			expect(parts.filter((p) => p.rows.length).map((p) => p.sheet)).toEqual(["MRPPL Salary-1"]);
		}
	});

	it("writes their attendance and leaves every pay cell empty, while the next person's pay is worked out", async () => {
		const had = { srl: 1, code: "P", name: "Paid", days, kind: "Salary", base: 17100, pfMember: true, esiMember: true, clBrought: 0, clEarned: 0, otPerDay: 8 };
		const none = { ...had, srl: 2, code: "N", name: "None yet", base: "", kind: undefined, attendanceOnly: true };
		const wb = await registerBook([{ sheet: "S", company: "C", preview: true, rows: [had, none] }], { ym: "2026-09" });
		const ws = wb.getWorksheet("S");
		const heads = new Map();
		ws.getRow(4).eachCell((c, i) => { if (c.value && !heads.has(String(c.value))) heads.set(String(c.value), i); });
		const from = heads.get("ATTENDANCE DETAILS"), pay = heads.get("OT & BATA DATA");
		const filled = (r, a, b) => { let k = 0; for (let i = a; i < b; i++) if (ws.getCell(r, i).value !== null && ws.getCell(r, i).value !== undefined) k++; return k; };
		for (let i = from; i < pay; i++) expect(ws.getCell(7, i).value?.result).toBe(ws.getCell(6, i).value?.result);
		expect(filled(7, from, pay)).toBe(pay - from);
		expect(filled(7, pay, ws.columnCount + 1)).toBe(0);
		expect(filled(6, pay, ws.columnCount + 1)).toBeGreaterThan(20);
		/* The totals are the paid person's alone, and a number. */
		const net = [...Array(ws.columnCount)].map((_, i) => i + 1).filter((i) => i >= pay && ws.getCell(8, i).value?.formula);
		expect(net.length).toBeGreaterThan(10);
		const num = (c) => Number((c.value !== null && typeof c.value === "object" ? c.value.result : c.value) ?? 0);
		for (const i of net) expect(num(ws.getCell(8, i))).toBeCloseTo(num(ws.getCell(6, i)), 2);
		expect(net.some((i) => num(ws.getCell(8, i)) > 15000)).toBe(true);
	});

	it("does not call a register of submitted slips a draft because of them", async () => {
		const rows = [slip("A", 15000), { srl: 2, code: "N", name: "None yet", days, attendanceOnly: true }];
		const wb = await registerBook([{ sheet: "S", company: "C", rows }], { ym: "2026-09" });
		expect(String(wb.getWorksheet("S").getCell("B1").value)).not.toMatch(/DRAFT|PREVIEW/);
	});
});

describe("BMS's workers (HR, 29 October 2026)", () => {
	const MR = "Manna Rubber Products Pvt.Ltd";
	it("go on the Labour supply tab and off every pay tab, by (BMS) on the code or the old code", () => {
		const rows = [
			slip("HPT-103(BMS)", 15000, { employee: "E1", department: "Production" }),
			slip("HPT-200", 15000, { employee: "E2", oldCode: "HPT-099 (BMS)" }),
			slip("MRP-293", 29000, { employee: "E3" }),
		];
		const parts = payrollDesignParts([{ company: MR, rows }], { bankCap: 20000 });
		expect(parts.find((x) => x.sheet === "Labour supply").rows.map((r) => r.code)).toEqual(["HPT-103(BMS)", "HPT-200"]);
		expect(parts.filter((x) => x.sheet !== "Labour supply").flatMap((x) => x.rows.map((r) => r.code)).filter((c) => c !== "MRP-293")).toEqual([]);
	});

	it("are kept for their attendance with no salary structure, since they are paid in cash by hand", () => {
		const rows = [{ employee: "E1", code: "HPT-103(BMS)" }, { employee: "E2", code: "MRP-001" }];
		expect(withAttendanceOnly(rows, [], [], "2026-09-30").map((r) => [r.code, Boolean(r.attendanceOnly)])).toEqual([["HPT-103(BMS)", false], ["MRP-001", true]]);
	});
});

describe("the Labour supply tab in a month with slips (HR, 30 October 2026)", () => {
	it("is BMS's workers' attendance, though they have no slip, and everybody else stays on their slip", () => {
		const slipRows = [{ employee: "E3", code: "MRP-293" }];
		const preview = [
			{ employee: "E1", code: "HPT-103(BMS)", kind: "Salary" },
			{ employee: "E3", code: "MRP-293", kind: "Salary" },
		];
		const rows = withLabourPreview(slipRows, preview);
		expect(rows.map((r) => [r.code, Boolean(r.kind)])).toEqual([["MRP-293", false], ["HPT-103(BMS)", true]]);
		const parts = payrollDesignParts([{ company: "Manna Rubber Products Pvt.Ltd", rows }], { bankCap: 20000 });
		const tab = parts.find((x) => x.sheet === "Labour supply");
		expect([tab.rows.map((r) => r.code), tab.preview]).toEqual([["HPT-103(BMS)"], true]);
	});
});

describe("the Labour supply tab holds only BMS codes (HR, 14 November 2026)", () => {
	const MR = "Manna Rubber Products Pvt.Ltd";
	it("leaves somebody whose department, designation, branch or employment type says labour or contract on the pay tabs", () => {
		const rows = [
			slip("MRP-251(BMS)", 15000, { employee: "E1" }),
			slip("MRP-300", 15000, { employee: "E2", department: "Labour supply" }),
			slip("MRP-301", 15000, { employee: "E3", employmentType: "Contract" }),
			slip("MRP-302", 15000, { employee: "E4", designation: "Manpower helper", branch: "Labour" }),
		];
		const parts = payrollDesignParts([{ company: MR, rows }], { bankCap: 20000 });
		expect(parts.find((x) => x.sheet === "Labour supply").rows.map((r) => r.code)).toEqual(["MRP-251(BMS)"]);
		expect(parts.find((x) => x.sheet === "MRPPL Salary-1").rows.map((r) => r.code)).toEqual(["MRP-300", "MRP-301", "MRP-302"]);
	});

	it("takes a slipless month's labour off the attendance for BMS codes only", () => {
		const rows = withLabourPreview([{ employee: "E2", code: "MRP-300", department: "Labour supply" }], [
			{ employee: "E1", code: "MRP-251(BMS)", kind: "Salary" },
			{ employee: "E2", code: "MRP-300", department: "Labour supply", kind: "Salary" },
		]);
		expect(rows.map((r) => [r.code, Boolean(r.kind)])).toEqual([["MRP-300", false], ["MRP-251(BMS)", true]]);
	});
});

describe("Personal Break, Late Coming and Early Going on the 5-tab (HR, 2 January 2027)", () => {
	const HEADS = ["Loss Of Pay Days", "Personal Break Duration", "Late Coming By", "Early Going By", "Total OT worked Hrs."];
	const MRPPL = "Manna Rubber Products Pvt.Ltd";
	const late = new Map([["A", { late: 95, early: 30 }], ["B", { late: 0 }], ["N", { late: 1500, early: 0 }]]);
	const people = () => [
		slip("A", 30000, { employee: "A", base: 30000, due: 30000, agreed: 30000, bankPercent: 50 }),
		slip("B", 15000, { employee: "B", srl: 2 }),
		slip("C", 15000, { employee: "C", srl: 3 }),
		{ srl: 4, employee: "N", code: "N", name: "None yet", days, attendanceOnly: true, company: MRPPL },
		{ srl: 5, employee: "W", code: "MRP-251 (BMS)", name: "Worker", days, company: MRPPL },
	];
	const book = async (rows, ym = "2026-09") => registerBook(payrollDesignParts([{ company: MRPPL, rows }], { pfShare: 100 }), { ym });
	/* Every cell by its heading, so a moved column is a moved column. */
	const heads = (ws) => { const out = []; ws.getRow(5).eachCell({ includeEmpty: true }, (c, n) => { out[n] = c.value; }); return out; };
	const colOf = (ws, head) => heads(ws).indexOf(head);
	const answer = (v) => (v && typeof v === "object" && "formula" in v ? v.result : v);

	it("stand after Loss Of Pay Days on every tab, in a month of 30 days and one of 31", async () => {
		for (const ym of ["2026-09", "2026-12"]) {
			const wb = await book(withLateMinutes(people(), late), ym);
			expect(wb.worksheets.map((w) => w.name)).toEqual(["MRPPL Salary-1", "MRPPL Cash-1", "MRPPL Diff Cash", "Soorya Rubbers", "Labour supply"]);
			for (const ws of wb.worksheets) {
				const at = colOf(ws, HEADS[0]);
				expect(heads(ws).slice(at, at + 5), `${ws.name} ${ym}`).toEqual(HEADS);
				expect(ws.getRow(4).getCell(at + 3).master.value, ws.name).toBe("ATTENDANCE DETAILS");
				expect(ws.getRow(4).getCell(at + 4).value, ws.name).toBe("OT & BATA DATA");
			}
		}
	});

	it("give each person's time as a length Excel can add up, and show hours past a day", async () => {
		const ws = (await book(withLateMinutes(people(), late))).getWorksheet("MRPPL Salary-1");
		const [l, e] = [colOf(ws, "Late Coming By"), colOf(ws, "Early Going By")];
		const row = (r) => [ws.getCell(r, l).value, ws.getCell(r, e).value];
		expect(row(6)).toEqual([95 / 1440, 30 / 1440]);
		expect(row(9)).toEqual([1500 / 1440, 0]);
		expect([ws.getCell(6, l).numFmt, ws.getCell(6, e).numFmt]).toEqual(["[h]:mm", "[h]:mm"]);
	});

	it("leave empty what nobody can say, never 0 — and Personal Break for everybody", async () => {
		const ws = (await book(withLateMinutes(people(), late))).getWorksheet("MRPPL Salary-1");
		const [b, l, e] = HEADS.slice(1, 4).map((h) => colOf(ws, h));
		expect([ws.getCell(7, l).value, ws.getCell(7, e).value]).toEqual([0, null]);
		expect([ws.getCell(8, l).value, ws.getCell(8, e).value]).toEqual([null, null]);
		expect([6, 7, 8, 9].map((r) => ws.getCell(r, b).value)).toEqual([null, null, null, null]);
	});

	it("leave both empty when the site would not answer", () => {
		expect(withLateMinutes(people(), null)).toEqual(people());
	});

	it("change no other figure on any tab: every other column reads as it did without them", async () => {
		const rows = people();
		const parts = (r) => payrollDesignParts([{ company: MRPPL, rows: r }], { pfShare: 100 });
		const was = await registerBook(parts(rows).map((p) => ({ ...p, lateCols: false })), { ym: "2026-12" });
		const now = await registerBook(parts(withLateMinutes(rows, late)), { ym: "2026-12" });
		for (const a of was.worksheets) {
			const b = now.getWorksheet(a.name);
			const k = colOf(a, "Loss Of Pay Days");
			for (let r = 1; r <= a.rowCount; r++) {
				for (let c = 1; c <= a.columnCount; c++) {
					const moved = b.getCell(r, c > k ? c + 3 : c);
					expect(answer(moved.value) ?? null, `${a.name} row ${r} column ${c}`).toEqual(answer(a.getCell(r, c).value) ?? null);
				}
			}
		}
	});

	it("are not on the company's own wages register", async () => {
		const ws = (await registerWorkbook(people().slice(0, 1), { ym: "2026-09", company: "C" })).getWorksheet("Wages Register");
		expect(colOf(ws, "Late Coming By")).toBe(-1);
		expect(ws.getCell("AV5").value).toBe("Total OT worked Hrs.");
	});
});
