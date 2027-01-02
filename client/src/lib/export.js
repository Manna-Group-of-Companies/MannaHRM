/* ---------------------------------------------------------------------------
   Any report as an .xlsx or a .pdf — one table per report, several reports per
   file.

   `lib/xlsx.js` builds two hand-laid sheets that HR compares cell for cell
   against Factor HR's; this is the other kind, a plain table with a title
   over it, which is what every other report here is. A "sheet" is:

     { title, sub, head: [string], rows: [[string|number]], note, color?, tint? }

   `color` and `tint` are optional `[r, g, b]` for the PDF's header and zebra
   stripe — Export Employees Data gives each of its sections its own.

   and the same list goes to both writers, so an Excel and a PDF of the same
   report cannot disagree about a column.

   Both libraries are imported inside the function that needs them, for the
   reason `lib/xlsx.js` gives: every screen that never exports should not pay to
   parse ExcelJS or jsPDF.
   --------------------------------------------------------------------------- */

import { save } from "./csv.js";
import { rgbOf } from "@/lib/fills";
import { nowStamp } from "@/lib/format";

/** Tags and entities off a spec's HTML note, for a file that cannot draw them. */
export const plain = (html) => String(html || "")
	.replace(/<[^>]+>/g, "")
	.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
	.replace(/\s+/g, " ").trim();

/** A file name from a title: `Present Report` → `present-report`. */
export const slug = (t) => String(t || "report").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Excel's own limits on a sheet name — 31 characters, none of `[]:*?/\`, and
 * unique in the workbook. Breaking any of them is not an error ExcelJS raises
 * but a file Excel offers to "repair" by deleting the sheet.
 */
export function sheetNames(titles) {
	const used = new Set();
	return titles.map((t) => {
		const base = String(t || "Sheet").replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";
		let n = base;
		for (let i = 2; used.has(n.toLowerCase()); i++) n = base.slice(0, 31 - String(i).length - 1) + " " + i;
		used.add(n.toLowerCase());
		return n;
	});
}

/* Local time, not toISOString: at UTC+5:30 that stamped every file five and a
   half hours early, with no zone to say so. */
const stamp = nowStamp;

/* A sheet the way Factor HR writes one (lib/fhreport.js): its bold lines,
   two empty rows, a bold centred heading row frozen under it, then the rows —
   Calibri 11, no fills, no borders. `formats` is a number format per column
   index, `headFormat` the one for a heading that is a Date. */
const CALIBRI = { name: "Calibri", size: 11 };
/* Each report's own variations, as their files have them: `lines` are strings
   (all bold) or `{text, bold}`; `lineCol` is the column they sit in (In / Out
   Activities puts them in C); `gap` the empty rows before the heading (two
   unless said); `borders` draws thin borders on the heading and the rows. A
   `{text, hyperlink}` cell is a link. `headTop` is `[{text, from, to}]`, a
   heading over columns `from`..`to` (0-based): the heading is then two rows,
   and every other column's spans both. A row that is `{band: [[col, text,
   bold], ...]}` is a line across the table, and with `across` it is one cell
   over every column, wrapped — Daily Attendance Detail's total under each
   person's days. */
/* Excel has no time zone: ExcelJS writes a Date's UTC clock, so local midnight
   on 1 November, written in India, was 31 October 18:30 in the file — a day
   heading one day early and a punch five and a half hours early. A Date goes
   in as the UTC instant that reads as its own local clock. */
const wallClock = (v) => (v instanceof Date && !Number.isNaN(v.getTime())
	? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate(), v.getHours(), v.getMinutes(), v.getSeconds()))
	: v);

function factohrSheet(ws, sh) {
	const col = sh.lineCol || 1;
	for (const line of sh.lines || []) {
		const l = typeof line === "string" ? { text: line, bold: true } : line;
		const row = ws.addRow([]);
		row.getCell(col).value = l.text;
		row.getCell(col).font = { ...CALIBRI, bold: Boolean(l.bold) };
	}
	for (let i = 0; i < (sh.gap ?? 2); i++) ws.addRow(i === 0 ? [""] : []);
	const edge = { style: "thin" };
	const box = { top: edge, left: edge, bottom: edge, right: edge };
	const top = sh.headTop ? ws.addRow([]) : null;
	const head = ws.addRow(sh.head.map(wallClock));
	if (top) {
		const under = new Set();
		for (const g of sh.headTop) {
			top.getCell(g.from + 1).value = g.text;
			if (g.to > g.from) ws.mergeCells(top.number, g.from + 1, top.number, g.to + 1);
			for (let i = g.from; i <= g.to; i++) under.add(i);
		}
		sh.head.forEach((h, i) => {
			if (under.has(i)) return;
			top.getCell(i + 1).value = wallClock(h);
			ws.mergeCells(top.number, i + 1, head.number, i + 1);
		});
	}
	for (const row of top ? [top, head] : [head]) {
		for (let i = 1; i <= sh.head.length; i++) {
			const c = row.getCell(i);
			if (!top && c.value == null) continue;
			c.font = { ...CALIBRI, bold: true };
			c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
			if (sh.borders) c.border = box;
			if (c.value instanceof Date && sh.headFormat) c.numFmt = sh.headFormat;
		}
	}
	ws.views = [{ state: "frozen", ySplit: head.number }];
	const across = [];
	for (const cells of sh.rows) {
		if (cells.band) {
			const r = ws.addRow([]);
			for (const [col, text, bold] of cells.band) {
				r.getCell(col).value = text;
				r.getCell(col).font = { ...CALIBRI, bold: Boolean(bold) };
			}
			if (sh.borders) {
				for (let i = 1; i <= sh.head.length; i++) {
					r.getCell(i).border = { top: edge, bottom: edge, ...(i === 1 ? { left: edge } : {}), ...(i === sh.head.length ? { right: edge } : {}) };
				}
			}
			if (cells.across) {
				ws.mergeCells(r.number, 1, r.number, sh.head.length);
				r.getCell(1).alignment = { wrapText: true, vertical: "top" };
				across.push(r);
			}
			continue;
		}
		ws.addRow(cells.map(wallClock)).eachCell({ includeEmpty: Boolean(sh.borders) }, (c, ci) => {
			c.font = c.value && c.value.hyperlink ? { ...CALIBRI, underline: true, color: { argb: "FF0563C1" } } : CALIBRI;
			if (sh.borders) c.border = box;
			if (typeof c.value === "string" && c.value.includes("\n")) c.alignment = { wrapText: true, vertical: "top" };
			const f = sh.formats && sh.formats[ci - 1];
			if (f && c.value instanceof Date) c.numFmt = f;
		});
	}
	const len = (v) => (v instanceof Date ? 12 : v && v.text ? v.text.length : Math.max(...String(v ?? "").split("\n").map((s) => s.length)));
	sh.head.forEach((h, i) => {
		let w = h instanceof Date ? 14 : Math.min(String(h).length, 18);
		for (const r of sh.rows) if (!r.band) w = Math.max(w, len(r[i]));
		ws.getColumn(i + 1).width = Math.min(Math.max(w + 2, 9), 50);
	});
	/* Excel does not grow a merged row to its text, so it is given the lines it
	   needs at these widths. */
	const wide = sh.head.reduce((n, h, i) => n + ws.getColumn(i + 1).width, 0);
	for (const r of across) r.height = 15 * Math.ceil(String(r.getCell(1).value).length / wide);
}

/** One workbook, one worksheet per sheet. */
export async function sheetsXlsx(sheets, name) {
	const ExcelJS = (await import("exceljs")).default;
	const wb = new ExcelJS.Workbook();
	wb.creator = "Manna HR";
	wb.created = new Date();
	const names = sheetNames(sheets.map((s) => s.title));

	sheets.forEach((sh, si) => {
		const width = Math.max(sh.head.length, 1);
		const ws = wb.addWorksheet(names[si], {
			pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
		});
		if (sh.factohr) return factohrSheet(ws, sh);
		const banner = (text, font) => {
			const r = ws.addRow([text]);
			if (width > 1) ws.mergeCells(r.number, 1, r.number, width);
			r.getCell(1).font = font;
			r.getCell(1).alignment = { horizontal: "left", vertical: "middle", wrapText: true };
			return r;
		};
		banner("MANNA GROUP", { bold: true, size: 14 });
		banner(sh.title, { bold: true, size: 12 });
		if (sh.sub) banner(sh.sub, { size: 10 });
		ws.addRow([]);

		const head = ws.addRow(sh.head);
		head.eachCell((c) => {
			c.font = { bold: true, color: { argb: "FFFFFFFF" } };
			c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: sh.headFill || "FF2F5496" } };
			c.alignment = { vertical: "middle", wrapText: true };
			c.border = thin();
		});
		ws.views = [{ state: "frozen", ySplit: head.number }];
		if (sh.rows.length) ws.autoFilter = { from: { row: head.number, column: 1 }, to: { row: head.number, column: width } };

		/* `zebra` bands every other row; `cellFill(value, heading, cells, row,
		   col)` colours a single cell, and wins over the band. Both optional, so
		   every other report's file is unchanged. */
		const solid = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
		sh.rows.forEach((cells, ri) => {
			ws.addRow(cells).eachCell({ includeEmpty: true }, (c, ci) => {
				c.border = thin();
				const t = sh.cellFill ? sh.cellFill(cells[ci - 1], sh.head[ci - 1], cells, ri, ci - 1) : null;
				if (t) c.fill = solid(t);
				else if (sh.zebra && ri % 2) c.fill = solid(sh.zebra);
			});
		});
		if (!sh.rows.length) banner("No rows.", { italic: true, size: 10 });

		ws.addRow([]);
		if (sh.note) {
			const r = banner(sh.note, { italic: true, size: 9 });
			/* A merged, wrapped cell does not grow on its own in Excel; the note
			   is the report's caveat, so it is given the height to be read. */
			r.height = Math.min(120, 14 * Math.ceil(sh.note.length / 140));
		}
		banner(`Generated ${stamp()} from Manna HR.`, { italic: true, size: 8, color: { argb: "FF808080" } });

		/* Widths off the content, capped: a long address should wrap rather than
		   push every column after it off the page. A heading is given room for the
		   filter's arrow, which sits on top of its last letters. */
		sh.head.forEach((h, i) => {
			let w = String(h).length + 3;
			for (const r of sh.rows) w = Math.max(w, String(r[i] ?? "").length);
			ws.getColumn(i + 1).width = Math.min(Math.max(w + 2, 8), 45);
		});
	});

	const buf = await wb.xlsx.writeBuffer();
	save(name, buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

/** One PDF, each sheet starting on a page of its own. Landscape, because
    every report here is wider than it is long. */
export async function sheetsPdf(sheets, name) {
	const { jsPDF } = await import("jspdf");
	const { autoTable } = await import("jspdf-autotable");
	const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
	const W = doc.internal.pageSize.getWidth();
	const M = 36;

	sheets.forEach((sh, si) => {
		if (si > 0) doc.addPage();
		let y = M;
		doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(90);
		doc.text("MANNA GROUP", M, y);
		y += 18;
		doc.setFontSize(14);
		if (sh.color) doc.setTextColor(...sh.color);
		else doc.setTextColor(20);
		doc.text(pdfText(sh.title), M, y);
		y += 14;
		if (sh.sub) {
			doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(90);
			doc.text(pdfText(sh.sub), M, y);
			y += 10;
		}

		autoTable(doc, {
			startY: y + 6,
			margin: { left: M, right: M, bottom: M + 10 },
			head: [(sh.pdfHead || sh.head).map(pdfText)],
			/* A band row (lib/fhreport.js) is one line across the table. */
			body: sh.rows.length ? sh.rows.map((r) => (r.band
				? [{ content: pdfText(r.band.map((b) => b[1]).join("  ")), colSpan: sh.head.length, styles: { fontStyle: r.band.some((b) => b[2]) ? "bold" : "normal" } }]
				: r.map(pdfText))) : [[{ content: "No rows.", colSpan: Math.max(sh.head.length, 1) }]],
			styles: { fontSize: sh.head.length > 10 ? 6.5 : 8, cellPadding: 3, overflow: "linebreak" },
			headStyles: { fillColor: sh.color || rgbOf(sh.headFill) || [47, 84, 150], textColor: 255 },
			alternateRowStyles: { fillColor: sh.tint || rgbOf(sh.zebra) || [245, 247, 250] },
			/* The same cell colours the spreadsheet gets, so the two files agree. */
			didParseCell: sh.cellFill && sh.rows.length ? (h) => {
				if (h.section !== "body") return;
				const cells = sh.rows[h.row.index];
				const c = sh.cellFill(cells[h.column.index], sh.head[h.column.index], cells, h.row.index, h.column.index);
				if (c) h.cell.styles.fillColor = rgbOf(c);
			} : undefined,
		});

		let end = doc.lastAutoTable ? doc.lastAutoTable.finalY + 14 : y + 20;
		if (sh.note) {
			doc.setFont("helvetica", "italic").setFontSize(8).setTextColor(90);
			const lines = doc.splitTextToSize(pdfText(sh.note), W - 2 * M);
			if (end + lines.length * 10 > doc.internal.pageSize.getHeight() - M) { doc.addPage(); end = M; }
			doc.text(lines, M, end);
		}
	});

	/* Page numbers last, once the count is known. */
	const n = doc.getNumberOfPages();
	for (let p = 1; p <= n; p++) {
		doc.setPage(p);
		doc.setFont("helvetica", "normal").setFontSize(7).setTextColor(130);
		const H = doc.internal.pageSize.getHeight();
		doc.text(`Generated ${stamp()} from Manna HR`, M, H - 18);
		doc.text(`Page ${p} of ${n}`, W - M, H - 18, { align: "right" });
	}

	save(name, doc.output("arraybuffer"), "application/pdf");
}

/* jsPDF's built-in fonts are WinAnsi only. A character outside it — an emoji,
   a Tamil or Malayalam name — prints as a run of garbage glyphs rather than
   failing, so it is swapped for `?`, which at least reads as "not shown". */
const PDF_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PDF_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function pdfText(v) {
	/* A Factor HR style sheet carries real dates (lib/fhreport.js); the PDF
	   writes them as Excel shows them, not as a JavaScript Date prints. */
	if (v instanceof Date) {
		const day = `${PDF_DAY[v.getDay()]} ${String(v.getDate()).padStart(2, "0")}-${PDF_MON[v.getMonth()]}-${String(v.getFullYear()).slice(2)}`;
		const t = v.getHours() || v.getMinutes() || v.getSeconds()
			? ` ${[v.getHours(), v.getMinutes(), v.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":")}` : "";
		return day + t;
	}
	if (v && typeof v === "object" && "text" in v) return pdfText(v.text);
	return String(v ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
		.replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff–—•…]/g, "?");
}

function thin() {
	const side = { style: "thin", color: { argb: "FFD0D0D0" } };
	return { top: side, left: side, bottom: side, right: side };
}
