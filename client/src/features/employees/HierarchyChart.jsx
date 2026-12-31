import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/store";
import { go } from "@/routes/router";
import { fmt } from "@/lib/format";
import { peopleOf, branchesOf, headOfficeOf } from "@/lib/hierarchy";
import { CHART_TITLE } from "@/data/groupchart";
import { headCountTotal, layout } from "@/lib/groupchart";
import "@/styles/groupchart.css";

/* Employees → Org Chart: the group's organisation chart, as HR's sheet has it
   (31 December 2026, replacing the head office with a box to each company).

   The sheet is positions and how many each holds, not people, so it is drawn
   from data/groupchart.js and not from the site. The companies are the strip
   over it: each still opens that company's own chart of people
   (`/employees/chart`, CompanyChart.jsx), which is where resumes are added and
   where HR draws — the chart this replaced was the only way there.

   Not scoped by the company picker: it is a chart of the group. */

const open = (name) => go({ hcCompany: name, section: "employees", subtab: "chart" });

/** The grade column at the left edge, as wide as `.gcgrades` draws it. */
const GRADES_W = 88;

const STEPS = [0.4, 0.5, 0.65, 0.8, 1, 1.25];

function Companies() {
	const s = useApp();
	const head = headOfficeOf(s.companies);
	if (!head) return null;
	return (
		<nav className="gccos" aria-label="Company charts">
			{[head, ...branchesOf(s.companies)].map((c) => {
				const n = peopleOf(s.employees, c, head).length;
				return (
					<button key={c} type="button" className="embtn" onClick={() => open(c)}>
						{c}<span className="gcn">{fmt(n)}</span>
					</button>
				);
			})}
		</nav>
	);
}

export default function HierarchyChart() {
	const chart = useMemo(layout, []);
	const [zoom, setZoom] = useState(1);
	const wrap = useRef(null);
	const pan = useRef(null);
	const [panning, setPanning] = useState(false);

	/* Opens on the Managing Director: at the left edge the top of the chart is
	   empty, and the page would look like nothing had been drawn. */
	useLayoutEffect(() => {
		const w = wrap.current;
		const top = chart.boxes.find((b) => b.row === "MD");
		if (w && top) w.scrollLeft = top.x + top.w / 2 - (w.clientWidth - GRADES_W) / 2;
	}, [chart]);

	/* Zooming keeps what is in the middle of the box in the middle. */
	const zoomTo = (z) => {
		const w = wrap.current;
		const next = Math.min(1.25, Math.max(0.3, z));
		const by = next / zoom;
		const cx = w ? (w.scrollLeft + w.clientWidth / 2) * by - w.clientWidth / 2 : 0;
		const cy = w ? (w.scrollTop + w.clientHeight / 2) * by - w.clientHeight / 2 : 0;
		setZoom(next);
		if (w) requestAnimationFrame(() => { w.scrollLeft = cx; w.scrollTop = cy; });
	};
	const step = (dir) => zoomTo(dir > 0 ? STEPS.find((z) => z > zoom + 0.01) ?? zoom : STEPS.findLast((z) => z < zoom - 0.01) ?? zoom);
	const fit = () => { if (wrap.current) zoomTo((wrap.current.clientWidth - 4) / (chart.w + GRADES_W)); };

	const grab = (e) => {
		if (e.button > 0 || e.pointerType === "touch" || !wrap.current) return;
		e.currentTarget.setPointerCapture?.(e.pointerId);
		pan.current = { x: e.clientX, y: e.clientY, l: wrap.current.scrollLeft, t: wrap.current.scrollTop };
		setPanning(true);
	};
	const move = (e) => {
		if (!pan.current || !wrap.current) return;
		wrap.current.scrollLeft = pan.current.l - (e.clientX - pan.current.x);
		wrap.current.scrollTop = pan.current.t - (e.clientY - pan.current.y);
	};
	const drop = () => { pan.current = null; setPanning(false); };

	return (
		<div className="gcpage">
			<Companies />
			<div className="gcbar">
				<h2>{CHART_TITLE}</h2>
				<span className="gcsub">Head count {fmt(headCountTotal())}</span>
				<div className="gczoom" role="group" aria-label="Zoom">
					<button type="button" className="embtn" aria-label="Zoom out" onClick={() => step(-1)}>−</button>
					<button type="button" className="embtn" aria-label="Actual size" onClick={() => zoomTo(1)}>{Math.round(zoom * 100)}%</button>
					<button type="button" className="embtn" aria-label="Zoom in" onClick={() => step(1)}>+</button>
					<button type="button" className="embtn" onClick={fit}>Fit</button>
				</div>
			</div>
			<div className={"gcwrap" + (panning ? " gcpanning" : "")} ref={wrap} tabIndex={0} role="region" aria-label={CHART_TITLE}
				onPointerDown={grab} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
				<div className="gccanvas" style={{ zoom, width: chart.w + GRADES_W, height: chart.h }}>
					<div className="gcgrades" style={{ height: chart.h }} aria-label="Head count by grade">
						{chart.grades.map((g) => (
							<div key={g.grade} className="gcgrade" style={{ top: g.y, height: g.h }}>
								<b>{g.grade}</b><span>{fmt(g.n)}</span>
							</div>
						))}
					</div>
					<div className="gcchart" style={{ width: chart.w, height: chart.h }}>
						{chart.units.map((u) => (
							<div key={u.id} className="gcband" style={{ left: u.x - 6, top: u.y - 6, width: u.w + 12, height: chart.h - u.y }} />
						))}
						<svg className="gclines" width={chart.w} height={chart.h} aria-hidden="true">
							{chart.lines.map((l) => <path key={l.id} className={l.kind || undefined} d={l.d} />)}
						</svg>
						{chart.units.map((u) => (
							<div key={u.id} className="gcunit" style={{ left: u.x, top: u.y, width: u.w, height: u.h }}>{u.title}</div>
						))}
						{chart.boxes.map((b) => (
							<div key={b.id} className={"gcbox" + (["MD", "ED", "CXO"].includes(b.row) ? " gctop" : "")}
								style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>
								<b>{b.title}</b>
								{b.n ? <span className="gcpax">{fmt(b.n)}</span> : null}
								{b.note ? <small>{b.note}</small> : null}
							</div>
						))}
					</div>
				</div>
			</div>
		</div>
	);
}
