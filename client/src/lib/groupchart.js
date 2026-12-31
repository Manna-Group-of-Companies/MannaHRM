/* ---------------------------------------------------------------------------
   Where everything on the group's organisation chart goes: boxes and lines in
   pixels, from the rows and columns of data/groupchart.js. Pure — the screen
   is features/employees/HierarchyChart.jsx.
   --------------------------------------------------------------------------- */

import { BESIDE, COLS, FUNCTIONAL, HEAD_COUNT, LINES, POSITIONS, ROWS, UNITS } from "../data/groupchart.js";

export const BOX_W = 118;
export const BOX_H = 82;
export const COL_GAP = 14;
export const ROW_GAP = 36;
const PAD = 20;
/* A row the sheet has no box on is still a grade, so it keeps a short band. */
const EMPTY_H = 26;

const pax = new Map(HEAD_COUNT);

/** Left edge of each column, and the chart's width. */
function columns() {
	const x = {};
	let at = PAD;
	for (const c of COLS) {
		if (typeof c === "number") at += c;
		else { x[c] = at; at += BOX_W + COL_GAP; }
	}
	return { x, w: at - COL_GAP + PAD };
}

/** Top edge and height of each row, and the chart's height. */
function rows() {
	const used = new Set([...POSITIONS.map((p) => p.row), "UNIT"]);
	const y = {};
	let at = PAD;
	for (const r of ROWS) {
		const h = r === "UNIT" ? 54 : used.has(r) ? BOX_H : EMPTY_H;
		y[r] = { y: at, h };
		at += h + ROW_GAP;
	}
	return { y, h: at - ROW_GAP + PAD };
}

/** The chart laid out: `{w, h, boxes, units, lines, grades}`. */
export function layout() {
	const { x, w } = columns();
	const { y, h } = rows();
	const boxes = POSITIONS.map((p) => ({ ...p, x: x[p.col], y: y[p.row].y, w: BOX_W, h: BOX_H }));
	const units = UNITS.map((u) => ({
		...u, x: x[u.from], y: y.UNIT.y, w: x[u.to] + BOX_W - x[u.from], h: y.UNIT.h, cx: x[u.at] + BOX_W / 2,
	}));
	const at = new Map([...boxes, ...units].map((b) => [b.id, { ...b, cx: b.cx ?? b.x + b.w / 2 }]));

	const lines = [];
	const add = (from, to, d, kind = "") => lines.push({ id: `${from}>${to}${kind}`, from, to, d, kind });
	for (const [from, tos, opt = {}] of LINES) {
		const a = at.get(from);
		const y1 = a.y + a.h;
		for (const to of tos) {
			const b = at.get(to);
			if (opt.beside) {
				/* Round the box above it: down the gap to its right, then back in. */
				const gx = b.x + b.w + COL_GAP / 2;
				const ty = b.y - ROW_GAP / 2;
				add(from, to, `M ${a.cx} ${y1} V ${y1 + ROW_GAP / 2} H ${gx} V ${ty} H ${b.cx} V ${b.y}`);
				continue;
			}
			const run = opt.run === "low" ? b.y - ROW_GAP / 2
				: opt.run === "over" ? y[opt.row].y - ROW_GAP / 2
					: y1 + ROW_GAP / 2;
			add(from, to, a.cx === b.cx ? `M ${a.cx} ${y1} V ${b.y}` : `M ${a.cx} ${y1} V ${run} H ${b.cx} V ${b.y}`);
		}
	}
	for (const [from, to, side] of FUNCTIONAL) {
		const a = at.get(from);
		const b = at.get(to);
		const mid = b.y + b.h / 2;
		const edge = side === "left" ? b.x : b.x + b.w;
		const gx = side === "left" ? b.x - COL_GAP / 2 - 4 : edge + COL_GAP / 2;
		/* Accounts' run is under the heads, the Technical Head's under the band
		   of units, as on the sheet — so the two never lie on one another. */
		const run = from.startsWith("E") ? a.y + a.h + ROW_GAP / 2 : y.UNIT.y + y.UNIT.h + ROW_GAP / 2;
		add(from, to, `M ${a.cx} ${a.y + a.h} V ${run} H ${gx} V ${mid} H ${edge}`, "dash");
	}
	for (const [left, right] of BESIDE) {
		const a = at.get(left);
		const b = at.get(right);
		add(left, right, `M ${a.x + a.w} ${a.y + a.h / 2} H ${b.x}`, "beside");
	}

	return {
		w, h, boxes, units, lines,
		grades: ROWS.filter((r) => pax.has(r)).map((grade) => ({ grade, n: pax.get(grade), ...y[grade] })),
	};
}

/** How many the positions on one grade add up to. */
export const gradeTotal = (grade) =>
	POSITIONS.filter((p) => p.row === grade).reduce((t, p) => t + (p.n || 0), 0);

export const headCountTotal = () => HEAD_COUNT.reduce((t, [, n]) => t + n, 0);
