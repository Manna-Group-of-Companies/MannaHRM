import { patch, useApp } from "@/store";
import { needsOfficeApproval } from "@/lib/correctionscope";
import { load } from "@/api/load";
import { scoped } from "@/lib/scope";
import { PLANT, PLANT_LABEL, categoryLabel, inCategory, onPlant } from "@/lib/plant";
import { useEffect, useRef, useState } from "react";
import { attachFile, saveDayEdit, saveOvertime } from "@/api/punchedit";
import { addShiftForDates, removeShiftForDates, setWorkingTime } from "@/api/shiftassign";
import { isSupervisor, shiftOptions } from "@/lib/worktime";
import { spliceShift, spliceText } from "@/lib/shiftsplice";
import { MON, clock, dayOf, dmy, fmt, thisMonth, tidyDept, todayIso } from "@/lib/format";
import { RATIO_HALF } from "@/lib/attendanceratio";
import { OT_STATE, REGISTER_CODE, ROSTER_STATES, daysOf, minutesText, monthRegister, monthRoster, registerCode, spanHours, stateOf } from "@/lib/roster";
import { loadRegGrid, loadRegMonth, loadShiftWindows, shiftLabel } from "@/api/attendance";
import { decideOvertime } from "@/api/overtime";
import { otLimitMinutes } from "@/lib/overtime";
import { editPlan, endsNextDay, nextDay, outDayFor, spanMinutes } from "@/lib/punchedit";
import { CORRECTION_REASONS, PICK_REASON, correctionReason } from "@/lib/correctionreasons";
import { Desk, Modal, Note } from "@/components/ui";
import TopScroll from "@/components/TopScroll";
import { deskUrl } from "@/lib/desk";
import DownloadReport from "@/features/attendance/DownloadReport";
import { deptsOnce } from "@/lib/oncename";

/* Factor HR's Attendance Regularization screen, photographed 28 Aug 2026:
   the title, then one bar — Attendance Cycle, the status dot, Search Employee,
   Select Categories, and four icons: filter, import, refresh, history. Under
   it, nothing at all until somebody is picked:

       No Employee Selected
       Please select employee for show Regularization

   **Ours does not stay empty.** Until 11 September 2026 that empty state was
   copied word for word; it is now the register — everybody down the side, the
   days across — because HR's first question on this page is rarely about one
   person. Picking somebody still opens their screen: the month a row per day,
   which is the one HR uses to answer "what happened to my 19th of August". */

/* Their cycle picker reads "Aug-2026". Thirteen months ending one ahead of
   today, which is as far as a correction can be raised for. */
function regCycles() {
	const out = [];
	const now = new Date();
	for (let i = 11; i >= -1; i--) {
		const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
		out.push([
			`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
			`${MON[d.getMonth()]}-${d.getFullYear()}`,
		]);
	}
	return out;
}

/** "2026-08" → "Aug-2026", the way their cycle picker writes it. */
const cycleLabel = (cyc) => `${MON[+cyc.slice(5, 7) - 1]}-${cyc.slice(0, 4)}`;

/* Who the search box can offer. Scoped by company like the rest of the page,
   then by the dot and the category box — which is what those two controls are
   for on their screen as well. */
function regMatches(s) {
	const q = (s.reg.q || "").trim().toLowerCase();
	let rows = scoped(s);
	if (s.reg.status) rows = rows.filter((e) => e.status === s.reg.status);
	if (s.reg.cat) rows = rows.filter((e) => inCategory(e, s.reg.cat));
	if (!q) return { rows: [], all: rows.length };
	return {
		rows: rows
			.filter((e) => [e.employee_number, e.employee_name, e.designation]
				.some((v) => (v || "").toLowerCase().includes(q)))
			.slice(0, 8),
		all: rows.length,
	};
}

/* The same coloured dot as Employee Master, because it is the same control on
   their screen — Active, InActive, All, in that order. Its own selection,
   though: a filter set on one screen is not a filter set on another, and
   sharing them would silently hide people here. */
function RegDot({ s }) {
	const opts = [
		["Active", "on", "Active"], ["Inactive", "off", "InActive"], ["", "all", "All"],
	];
	const cur = opts.find((o) => o[0] === s.reg.status) || opts[2];
	return (
		<span className="empdrop">
			<button className="embtn" aria-haspopup="listbox" aria-label="Filter by status"
				aria-expanded={s.reg.menu} title={"Status: " + cur[2]}
				/* Out of the document handler's way, which would otherwise close the
				   menu in the same click that opened it. */
				onClick={(e) => { e.stopPropagation(); patch("reg", { menu: !s.reg.menu }); }}>
				<i className={"sdot " + cur[1]} />
				<b className="cx">▾</b>
			</button>
			<div className="emmenu" role="listbox" aria-label="Status" hidden={!s.reg.menu}>
				{opts.map((o) => (
					<button key={o[0] || "all"} role="option" aria-selected={o[0] === s.reg.status}
						onClick={(e) => { e.stopPropagation(); patch("reg", { status: o[0], menu: false }); }}>
						<i className={"sdot " + o[1]} />
						{o[2]}
					</button>
				))}
			</div>
		</span>
	);
}

/** One of the bar's four icons. `href` sends it to the site; `dead` draws it
    disabled with the reason on it, which is the point of drawing it at all. */
function BarIcon({ path, label, title, dead, href, onClick }) {
	const ico = (
		<svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" fill="none"
			strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
			<path d={path} />
		</svg>
	);
	if (href !== undefined) {
		return <Desk className="embtn ic" href={href} label={label} title={title}>{ico}</Desk>;
	}
	return (
		<button className="embtn ic" disabled={dead} title={title} aria-label={label} onClick={onClick}>
			{ico}
		</button>
	);
}

function RegBar({ s, cyc }) {
	const depts = deptsOnce(scoped(s).map((e) => e.department), s.reg.cat === PLANT ? "" : s.reg.cat);

	return (
		<div className="embar regbar">
			<label className="cyc" title="Factor HR calls the month an attendance cycle. Ours is the calendar month until somebody says the payroll month runs to a different day.">
				<svg className="stroke-ink-3" viewBox="0 0 24 24" width="15" height="15" fill="none" strokeWidth="1.7">
					<path d="M3 5h18v16H3zM3 9h18M8 3v4M16 3v4" />
				</svg>
				Attendance Cycle :
				<select value={cyc} aria-label="Attendance cycle"
					onChange={(e) => patch("reg", { cycle: e.target.value })}>
					{regCycles().map((c) => <option key={c[0]} value={c[0]}>{c[1]}</option>)}
				</select>
			</label>

			<RegDot s={s} />

			<span className="find rev">
				<input type="search" placeholder="Search Employee" aria-label="Search employee"
					value={s.reg.q || ""} onChange={(e) => patch("reg", { q: e.target.value })} />
				<svg className="stroke-ink-3" viewBox="0 0 24 24" width="15" height="15" fill="none"
					strokeWidth="1.8" strokeLinecap="round">
					<circle cx="11" cy="11" r="7" />
					<path d="M20 20l-3.6-3.6" />
				</svg>
			</span>

			<select value={s.reg.cat} aria-label="Select categories"
				title="Factor HR’s Categories is a master of masters — eight category types, three of them ours. Department is the one both systems hold, so it is what this box can offer."
				onChange={(e) => patch("reg", { cat: e.target.value })}>
				<option value="">Select Categories</option>
				{/* Manna Treads' plant helpers (lib/plant.js). */}
				{scoped(s).some(onPlant) && <option value={PLANT}>{PLANT_LABEL}</option>}
				{depts.map((d) => <option key={d} value={d}>{tidyDept(d)}</option>)}
			</select>

			<span className="regicons">
				<BarIcon path="M3 5h18l-7 8v6l-4 2v-8Z" label="Filter" dead
					title="Factor HR's filter panel on this screen has never been opened. The two controls it would hold are already on the bar." />
				<BarIcon path="M12 16V4M7 9l5-5 5 5M4 20h16" label="Import" dead
					title="This writes attendance from a spreadsheet — no shift check, no geofence, no approver. Drawn because it exists over there, refused because it is the most dangerous button in any HR system." />
				<BarIcon path="M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4" label="Refresh"
					title="Reload from the site"
					onClick={() => {
						void load();
						if (s.reg.emp) void loadRegMonth(s.reg.emp, cyc, true);
						else void loadRegGrid(cyc, true);
					}} />
				{/* This page reads open requests only — see pendingRegularizations() —
				    so a decided correction vanishes from it entirely. The list on the
				    site still holds every one, decided included, which is where a
				    question about what happened to a request is actually answered. */}
				<BarIcon path="M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 8v4l3 2" label="History"
					href={s.site && deskUrl(s.site, s.regDoctype)}
					title={`Every correction on the site, decided ones included — opens the ${s.regDoctype} list. This page reads open requests only, so a decided one disappears from it.`} />
			</span>
		</div>
	);
}

/* ---------------------------------------------------------------------------
   The month, once somebody is picked.

   Factor HR's screen draws every day of the cycle — roster, punches, hours,
   and the correction sitting against the day — with a count per state along
   the top. That is the screen HR opens to answer "what happened to my 19th of
   August", and until now this page drew only the *open corrections*, which is
   the one row on the month somebody already knows about.

   The arithmetic is `lib/roster.js` and the read is `api/attendance.js`. What
   is decided here is only how it is drawn.

   **The dots carry a label as well as a colour.** Eight states down a column of
   thirty-one rows is exactly the chart the `dataviz` rules refuse: identity by
   colour alone, at 8px, on a screen somebody is reading to check a wage. So
   every row's dot has its state in a `title`, the count strip spells all eight
   out, and the status column prints the word beside it.
   --------------------------------------------------------------------------- */
function RosterCounts({ counts }) {
	return (
		<div className="rcounts">
			{ROSTER_STATES.map((st) => (
				<span key={st.key} className={counts[st.key] ? "" : "off"}>
					<i className={"rdot " + st.key} aria-hidden="true" />
					{st.label}
					<b>{fmt(counts[st.key] || 0)}</b>
				</span>
			))}
			{/* Counted inside Weekoff as well — a worked Sunday is still the week off. */}
			<span className={counts.offWorked ? "" : "off"}>
				<i className={"rdot " + OT_STATE.key} aria-hidden="true" />
				{OT_STATE.label}
				<b>{fmt(counts.offWorked || 0)}</b>
			</span>
		</div>
	);
}

/** One day. Their columns, in their order, plus the two this side can answer
    that theirs cannot: how many punches the day actually holds, and what the
    correction was decided as.

    **Clicking a time opens the day in a popup** (17 September 2026): the clock,
    the reason and Save together, rather than boxes and a button spread across
    a table wider than the screen. Save changes the time at once — see
    api/punchedit.js, and lib/punchedit.js for why it has to be that shape. A day that has not happened yet is not offered. */
/** Pending overtime on one day: its figure, Approve at it, Reject. The site
    decides who may (a company login only writes its own people's rows). */
function OtPending({ emp, r, onDone, onEdit }) {
	const [busy, setBusy] = useState(false);
	const decide = async (minutes) => {
		setBusy(true);
		const res = await decideOvertime(emp, r.iso, { minutes, autoMin: r.otAutoMin, weekOff: r.weekOff });
		setBusy(false);
		if (!res.ok) { window.alert(res.msg); return; }
		onDone();
	};
	return (
		<span className="otpend">
			<span className="rtflag" title="Overtime from the punches, waiting for approval. Not paid until approved.">
				{minutesText(r.otPendingMin)} pending
			</span>{" "}
			<button type="button" className="embtn" disabled={busy} aria-label={`Approve OT on ${dmy(r.iso)}`}
				onClick={() => void decide(r.otPendingMin)}>Approve</button>{" "}
			<button type="button" className="embtn" disabled={busy} aria-label={`Reject OT on ${dmy(r.iso)}`}
				onClick={() => void decide(0)}>Reject</button>{" "}
			{onEdit ? (
				<button type="button" className="embtn" disabled={busy} aria-label={`Edit OT on ${dmy(r.iso)}`}
					title="Change the hours, then save: saved hours are approved" onClick={onEdit}>Edit</button>
			) : null}
		</span>
	);
}

function RosterRow({ r, label, onOpen, emp, onOtDone }) {
	const st = stateOf(r);
	const time = (field, text, name) => (onOpen ? (
		<button type="button" className="rtbtn" aria-label={`${name}, ${dmy(r.iso)}`}
			title={`Change ${name} for ${dmy(r.iso)}`} onClick={() => onOpen(field)}>
			{text || "—"}
		</button>
	) : text);
	return (
		<tr className={r.display === "absent" ? "bad" : undefined}>
			<td className="mono">
				{dmy(r.iso)} <span className="muted">{dayOf(r.iso).slice(0, 3).toUpperCase()}</span>
			</td>
			<td>
				<i className={"rdot " + st.key} title={st.label} aria-hidden="true" />
				<span className="rlab">{st.label}</span>
				{r.ratio === RATIO_HALF && st.key !== "partial" ? (
					<span className="rratio" title="Incomplete punches: a punch-in with no punch-out, or a punch-out with no punch-in. Shown only — the day's status and counts are unchanged.">
						{RATIO_HALF}
					</span>
				) : null}
			</td>
			<td className="rshift">
				{label ? <b>{label}</b> : <span className="muted">no shift on the record</span>}
				{r.holiday ? <span className="rnote">{r.holiday}</span> : null}
				{r.leave ? (
					<span className="rnote">
						{r.leave.leave_type || "Leave"} · {r.leave.status}
					</span>
				) : null}
			</td>
			<td className="mono">{time("in", clock(r.inAt).replace("—", ""), "Time In")}</td>
			<td className="mono">{time("out", clock(r.outAt).replace("—", ""), "Time Out")}</td>
			<td className="mono">{r.hours}</td>
			<td className="mono">
				{!r.otSec && r.otPendingMin > 0 && emp
					? <OtPending emp={emp} r={r} onDone={onOtDone} onEdit={onOpen ? () => onOpen("ot") : null} />
					: !r.otSec && r.otExtraMin > 0
						? (onOpen ? (
							<button type="button" className="rtbtn muted" aria-label={`OT hours, ${dmy(r.iso)}`}
								title="Worked past the shift, under the 30 minutes that make overtime. Click to give it as OT."
								onClick={() => onOpen("ot")}>{minutesText(r.otExtraMin)}</button>
						) : <span className="muted">{minutesText(r.otExtraMin)}</span>)
						: time("ot", otText(r.otSec), "OT hours")}
			</td>
			{/* Coloured as the register's corners are — red for late coming, blue
			    for early going — asked for on 29 September 2026, so the two
			    columns are found down thirty rows without reading every one. */}
			<td className="mono">
				{r.lateMin ? <span className="rtflag late" title={`Late by ${minutesText(r.lateMin)}`}>{minutesText(r.lateMin)}</span> : null}
			</td>
			<td className="mono">
				{r.earlyMin ? <span className="rtflag early" title={`Left ${minutesText(r.earlyMin)} early`}>{minutesText(r.earlyMin)}</span> : null}
			</td>
			{/* Their four AR columns. Empty on a day nobody asked about, which is
			    most of them — a dash on thirty rows reads as data. */}
			<td className="mono">{r.ar ? clock(r.ar.requested_in).replace("—", "") : ""}</td>
			<td className="mono">{r.ar ? dmy(r.ar.attendance_date) : ""}</td>
			<td className="mono">{r.ar ? clock(r.ar.requested_out).replace("—", "") : ""}</td>
			<td className="mono">{r.ar ? spanHours(r.ar.requested_in, r.ar.requested_out) : ""}</td>
			<td>
				{r.ar ? <span className={"cov " + (r.ar.status === "Approved" ? "live" : r.ar.status === "Rejected" ? "none" : "part")}>{r.ar.status}</span> : null}
			</td>
		</tr>
	);
}

/** The calendar a person is measured against: their own where the record names
    one, otherwise their company's default. "" when neither says. */
function holidayListOf(s, emp) {
	const co = s.companies.find((c) => c.name === emp.company);
	return emp.holiday_list || (co && co.default_holiday_list) || "";
}

/** Everybody the register draws: the company scope, then the status dot, the
    category box and whatever is typed in Search — the same three controls that
    narrow the picker, narrowing the rows. */
function gridPeople(s) {
	const q = (s.reg.q || "").trim().toLowerCase();
	return scoped(s)
		.filter((e) => !s.reg.status || e.status === s.reg.status)
		.filter((e) => inCategory(e, s.reg.cat))
		.filter((e) => !q || [e.employee_number, e.employee_name, e.designation]
			.some((v) => (v || "").toLowerCase().includes(q)))
		.slice()
		.sort((a, b) => String(a.employee_name || "").localeCompare(String(b.employee_name || "")));
}

/** The punches hrms set aside on a day, as one line — "" for none. */
const asideTitle = (a) => (a && (a.inAt || a.outAt)
	? `Set aside: In ${clock(a.inAt)} · Out ${clock(a.outAt)}` : "");

/** What a cell's title says — the day in words, because the code alone is a
    letter somebody has to remember. */
function cellTitle(d) {
	const st = stateOf(d);
	return [
		`${dmy(d.iso)} ${dayOf(d.iso)}`,
		st.label + (d.ratio === RATIO_HALF && st.key !== "partial" ? ` · ${RATIO_HALF}` : ""),
		d.inAt || d.outAt ? `In ${clock(d.inAt)} · Out ${clock(d.outAt)}` : "",
		d.hours ? `${d.hours} hrs` : "",
		d.lateMin ? `Late ${minutesText(d.lateMin)}` : "",
		d.earlyMin ? `Early out ${minutesText(d.earlyMin)}` : "",
		d.otMin ? `OT ${minutesText(d.otMin)} (entered by HR)` : "",
		d.holiday || "",
		d.leave ? `${d.leave.leave_type || "Leave"} · ${d.leave.status}` : "",
		d.ar ? `Correction ${d.ar.status}` : "",
		asideTitle(d.setAside),
	].filter(Boolean).join("\n");
}

/* The four totals at the end of a row. Present is a full day only — a day with
   a punch-in and nothing after it is counted in its own column, because
   whether it is paid is the policy question nobody has answered yet. */
const GRID_TOTALS = [
	["P", "Fullday", (c) => fmt(c.full)],
	["FD", "Half-day leave approved", (c) => fmt(c.halfleave)],
	["½", "Partial — a punch-in with no punch-out, or a punch-out with no punch-in", (c) => fmt(c.partial)],
	["A", "Absent", (c) => fmt(c.absent)],
	["L", "Approved leave", (c) => fmt(c.leave)],
	/* Week off and holiday apart (26 November 2026, asked for by HR): a Sunday
	   is never a holiday, so the two are never added together. */
	["WO", "Week off", (c) => fmt(c.weekoff)],
	["H", "Holiday", (c) => fmt(c.holiday)],
	/* Time, asked for on 16 September 2026: hours worked, overtime past the
	   shift's end, and the days that started late. Blank for somebody with no
	   shift window — there is nothing to measure them against. */
	["Hrs", "Hours worked — first punch-in to last punch-out, each day, added up", (c) => minutesText(c.workMin)],
	["OT", "Overtime HR has entered for the month — click a day to add it", (c) => minutesText(c.otMin)],
	["Late", "Late coming — days the first punch-in was after the shift's start (total late time in the tooltip)", (c) => (c.lateDays ? fmt(c.lateDays) : "")],
	/* Early going, beside it — asked for on 29 September 2026. The same
	   measure the other way round: the last punch-out before the shift's end,
	   on a day that has both punches. A day with only an in is ½, not early. */
	["Early", "Early going — days the last punch-out was before the shift's end (total early time in the tooltip)", (c) => (c.earlyDays ? fmt(c.earlyDays) : "")],
];

/** The tooltip on a row's Late and Early totals: how much time, in all. */
const totalTitle = (key, c) => (key === "Late" && c.lateMin ? `${minutesText(c.lateMin)} late in all`
	: key === "Early" && c.earlyMin ? `${minutesText(c.earlyMin)} early in all` : undefined);

/* OT is picked on a clock, to the second, asked for on 17 September 2026 —
   `01:30:00` rather than typing `1.5`. The clock reads as a duration here, not a
   time of day, and the site stores decimal hours to six places; these two are
   the only conversion. */

const two = (n) => String(n).padStart(2, "0");

/** Open the clock on a click anywhere in a time box, asked for on 17 September
    2026 — Chrome otherwise opens it only from the small icon at the end, and
    clicking the time itself just moves the caret. Typing still works. A browser
    without showPicker, or one that refuses it, keeps its own behaviour. */
const openClock = (e) => {
	try { if (e.currentTarget.showPicker) e.currentTarget.showPicker(); } catch { /* typing still works */ }
};

/** A day's OT, in seconds, as the clock shows it: `01:30:00`, or "" for none. */
const otText = (sec) => (sec > 0
	? `${two(Math.floor(sec / 3600))}:${two(Math.floor((sec % 3600) / 60))}:${two(sec % 60)}`
	: "");

/** The clock's `hh:mm` or `hh:mm:ss` as seconds; 0 for empty, NaN for anything else. */
const otSeconds = (v) => {
	if (v === "" || v == null) return 0;
	const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(v));
	return m && Number(m[2]) < 60 && Number(m[3] || 0) < 60
		? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0)
		: NaN;
};

/** What an edited day needs saving: its times, its OT, both or neither.
    A reason is optional for both (17 September 2026) — see api/punchedit.js.
    A Punch Out Date moved with no time typed is a change of time too: the
    same 06:00 is another punch on another morning. */
function dayChanges(f, base) {
	const times = f.in !== base.in || f.out !== base.out || (Boolean(f.out) && f.outDay !== base.outDay);
	const ot = otSeconds(f.ot) !== otSeconds(base.ot);
	return { times, ot, any: times || ot };
}

const otBadText = (v, limit) => !(otSeconds(v) >= 0 && otSeconds(v) <= limit);

/** Frappe's own ceiling on an upload unless the site raises it. Said before
    anything is saved, rather than after the time went in without the file. */
const MAX_ATTACH_MB = 10;

/** Factor HR's way of writing the day in the form's title: `01-DEC-26 TUE`. */
const fhDay = (iso) => `${iso.slice(8, 10)}-${(MON[+iso.slice(5, 7) - 1] || "").toUpperCase()}-${iso.slice(2, 4)} `
	+ dayOf(iso).slice(0, 3).toUpperCase();

/** A recorded punch for the form's top row: `08:05`, `06:10 (02-Dec)` when it
    is the next morning's, or Factor HR's `--` for none. */
function recordedText(time, stamp, iso) {
	if (!time) return "--";
	const d = String(stamp || "").slice(0, 10);
	return d && d !== iso ? `${time} (${dmy(d).slice(0, 6)})` : time;
}

/** A recorded side, or the punch hrms set aside for it (lib/roster.js
    `setAsideOn`): seen on the day, not counted on it. */
function sideText(time, stamp, aside, iso) {
	if (time || !aside) return recordedText(time, stamp, iso);
	return `${recordedText(clock(aside).replace("—", ""), aside, iso)} (set aside)`;
}

/**
 * Where the form starts: the recorded times, and the Punch Out Date the rule
 * gives them (lib/punchedit.js `outDayFor`). A recorded next-morning out the
 * rule would not have put there — a 24-hour worker with no shift on the
 * record — keeps its own date, as if picked by hand, so typing a new time
 * does not pull it back to the day.
 */
function startForm(pick) {
	const rule = outDayFor(pick.iso, pick.in, pick.out, pick.window);
	const was = pick.out ? String(pick.outAt || "").slice(0, 10) : "";
	const outDay = was === pick.iso || was === nextDay(pick.iso) ? was : rule;
	return { in: pick.in, out: pick.out, outDay, byHand: outDay !== rule, ot: pick.ot, reason: "", remarks: "", file: null };
}

/**
 * Save an edited day: the punches first (they may be refused), then the OT.
 * The attachment goes on the correction the times make, or — with no time
 * changed — on the one the day already has (`attachTo`).
 */
async function saveDay(emp, iso, f, base, attachTo, weekOff) {
	const c = dayChanges(f, base);
	const reason = correctionReason(f.reason, f.remarks);
	const makes = c.times && Boolean(f.in || f.out);
	const said = [];
	if (c.times) {
		const r = await saveDayEdit(emp, iso, { ...f, reason, file: makes ? f.file : null });
		if (!r.ok) return r;
		said.push(r.msg);
	}
	if (f.file && !makes && attachTo) said.push(await attachFile(f.file, attachTo));
	if (c.ot) {
		const r = await saveOvertime(emp, iso, otSeconds(f.ot) / 3600, reason, weekOff);
		if (!r.ok) return { ok: false, msg: said.concat(r.msg).join(" ") };
		said.push(r.msg);
	}
	/* The month is re-read by whoever closes the popup, once and in the
	   background — not here, where it held the popup open. */
	return { ok: true, msg: said.filter(Boolean).join(" ") };
}

/* One person's day in a popup, opened by clicking a time on their month or a
   cell on the register (17 September 2026), saved through api/punchedit.js.

   **Laid out as Factor HR's regularization form** (4 December 2026, asked for
   with a screenshot of theirs): the title `MRP-293 - Mr PAUL SUNNY
   (01-DEC-26 TUE)`; the recorded Punch In and Punch Out, and the Roster
   Shift; then Punch In Date and Time, Punch Out Date and Time, Reason picked
   from their list, Remarks, and an Attachment. Two things are ours: Total
   Hours, worked out as the times are typed, and OT hours (HR grants overtime
   here, 16 September 2026).

   **The Punch Out Date moves by itself** — to the next morning for a night
   shift, a 24-hour shift, or any out before the in (`outDayFor`). Picking the
   date by hand keeps it; emptying the date box hands it back to the rule.
   The Punch In Date is the day being corrected and does not move: a shift
   belongs to the day it started (CLAUDE.md §5). */
function DayPopup({ pick, onClose, onDone }) {
	const { user } = useApp();
	const [base] = useState(() => startForm(pick));
	const [f, setF] = useState(base);
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState("");
	const clicked = useRef(null);
	const fileBox = useRef(null);
	const iso = pick.iso;
	const c = dayChanges(f, base);
	/* Office staff's times wait for the HR office (lib/correctionscope.js). */
	const asks = c.times && needsOfficeApproval(user, pick.emp);
	/* Only the shape is checked here — whether the times make a day. The punches
	   themselves are read again on Save. */
	const shape = c.times ? editPlan(iso, [], f) : null;
	const why = shape ? shape.why : "";
	/* A Sunday is overtime from the first minute, so it may hold more. */
	const otMost = otLimitMinutes(pick.weekOff) * 60;
	const otBad = otBadText(f.ot, otMost);
	const focus = pick.focus || "in";

	/* An attachment needs a correction to sit on: the one these times make, or
	   the one the day already has. */
	const attachTo = (pick.ar && pick.ar.name) || "";
	const fileHome = (c.times && Boolean(f.in || f.out)) || Boolean(attachTo);
	const fileBad = Boolean(f.file) && !fileHome;
	const tooBig = Boolean(f.file) && f.file.size > MAX_ATTACH_MB * 1048576;
	const dirty = c.any || (Boolean(f.file) && fileHome);

	const span = spanMinutes(iso, f.in, f.outDay, f.out);
	/* With nothing typed, the hours between the punches hrms set aside. */
	const aside = pick.aside || {};
	const asideSpan = !f.in && !f.out && aside.inAt && aside.outAt
		? spanMinutes(iso, clock(aside.inAt), String(aside.outAt).slice(0, 10), clock(aside.outAt)) : 0;
	const nextMorning = Boolean(f.out) && f.outDay > iso;
	/* A next-morning out only comes back to this day on a shift that runs past
	   midnight (`endsNextDay`). Said when the day's shift is known not to, or
	   there is none — not while its hours are still being read. */
	const strayOut = nextMorning && (pick.window ? !endsNextDay(pick.window) : !pick.shift);

	/* The click that opened the popup still counts as the person's gesture, so
	   the clock on the time they clicked can open straight away. */
	useEffect(() => {
		const el = clicked.current;
		if (!el) return;
		el.focus();
		try { if (el.showPicker) el.showPicker(); } catch { /* focused is enough */ }
	}, []);

	async function save() {
		setBusy(true);
		setMsg("");
		/* The shift says whether the day is a night, so the night before's
		   leaving on this date is left alone (lib/punchedit.js `ownPunches`). */
		const res = await saveDay(pick.emp, iso, { ...f, night: endsNextDay(pick.window) }, base, attachTo, pick.weekOff);
		setBusy(false);
		if (res.ok) onDone(res.msg);
		else setMsg(res.msg);
	}

	/* A time typed moves the Punch Out Date with it, until HR picks the date. */
	const setTime = (key, v) => setF((cur) => {
		const next = { ...cur, [key]: v };
		if (!next.byHand && key !== "ot") next.outDay = outDayFor(iso, next.in, next.out, pick.window);
		return next;
	});

	/* Clear, beside Punch In Time and Punch Out Time (22 October 2026): an
	   emptied time box reads 00:00 in some browsers, which is a time and not a
	   clear. */
	const field = (key, label, extra = {}, clear = false) => (
		<div className="dpfield">
			<label>
				<span>{label}</span>
				<input type="time" className="rtime" aria-label={label} value={f[key]} disabled={busy}
					ref={focus === key ? clicked : null} onClick={openClock}
					onChange={(e) => setTime(key, e.target.value)} {...extra} />
			</label>
			{/* Outside the label, or the label would name the button, not the box. */}
			{clear && f[key] ? (
				<button type="button" className="dpclear" disabled={busy} aria-label={`Clear ${label}`}
					onClick={() => setTime(key, "")}>Clear</button>
			) : null}
		</div>
	);

	const shown = (label, value, title) => (
		<div className="dpshow">
			<span>{label}</span>
			<b title={title}>{value}</b>
		</div>
	);

	const emp = pick.emp;
	const who = [emp.salutation, emp.employee_name].filter(Boolean).join(" ");
	return (
		<Modal
			title={`${emp.employee_number || emp.name} - ${who} (${fhDay(iso)})`}
			onClose={() => { if (!busy) onClose(); }}
			extra={
				<div className="daypop" role="group" aria-label={`Edit ${emp.employee_name}, ${dmy(iso)}`}>
					<div className="dpform">
						{shown("Punch In", sideText(pick.in, pick.inAt, aside.inAt, iso))}
						{shown("Punch Out", sideText(pick.out, pick.outAt, aside.outAt, iso))}
						{shown("Roster Shift", pick.shift || "No shift on the record", pick.shift || undefined)}
						{shown("Total Hours", span > 0 ? minutesText(span) : asideSpan > 0 ? `${minutesText(asideSpan)} (set aside)` : "--",
							"From Punch In to Punch Out, with the Punch Out Date — a night shift's next morning counted")}

						<div className="dpfield">
							<label>
								<span>Punch In Date</span>
								{/* Fixed: a shift belongs to the day it started, and this is that day. */}
								<input type="date" aria-label="Punch In Date" value={iso} disabled
									title="The day being corrected. A night shift's punch-out moves to the next morning instead." />
							</label>
						</div>
						{field("in", "Punch In Time", {}, true)}

						<div className="dpfield">
							<label>
								<span>Punch Out Date {nextMorning ? <em className="dpnext">next day</em> : null}</span>
								<input type="date" aria-label="Punch Out Date" value={f.outDay} min={iso} max={nextDay(iso)}
									disabled={busy}
									title="Set by itself from the times and the shift. Pick it to change it; empty it to let it be worked out again."
									onChange={(e) => {
										const v = e.target.value;
										setF((cur) => (v
											? { ...cur, outDay: v, byHand: true }
											: { ...cur, outDay: outDayFor(iso, cur.in, cur.out, pick.window), byHand: false }));
									}} />
							</label>
						</div>
						{field("out", "Punch Out Time", {}, true)}

						<label>
							<span>Reason</span>
							<select aria-label="Reason" value={f.reason} disabled={busy}
								onChange={(e) => setF({ ...f, reason: e.target.value })}>
								<option value="">{PICK_REASON}</option>
								{CORRECTION_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
							</select>
						</label>
						<label>
							<span>Remarks</span>
							<input type="text" aria-label="Remarks" value={f.remarks} disabled={busy}
								onChange={(e) => setF({ ...f, remarks: e.target.value })} />
						</label>

						<div className="dpfield dpfile">
							<label>
								<span>Attachment</span>
								<input type="file" ref={fileBox} aria-label="Attachment" accept="image/*,.pdf" disabled={busy}
									onChange={(e) => setF({ ...f, file: (e.target.files && e.target.files[0]) || null })} />
							</label>
							{f.file ? (
								<button type="button" className="dpclear" disabled={busy} aria-label="Remove attachment"
									onClick={() => {
										if (fileBox.current) fileBox.current.value = "";
										setF({ ...f, file: null });
									}}>Remove</button>
							) : null}
						</div>
						{/* Overtime HR grants for this day — the only OT the reports show. */}
						{field("ot", "OT hours", { className: "rtime rot", step: "1", title: `OT as hours:minutes:seconds, up to ${otText(otMost)}` })}
					</div>

					{/* Whenever Save is grey, the popup says why. A grey button with no
					    sentence beside it read as "Save does nothing" (17 September 2026). */}
					{!dirty && !busy ? <p className="rnote" role="status">Pick a new time to turn Save on.</p> : null}
					{why && why !== "Nothing changed." ? <p className="rnote bad">{why}</p> : null}
					{shape && shape.ok && nextMorning
						? <p className="rnote" role="status">Punch Out {f.out} is on {dmy(f.outDay)}, the next morning.</p>
						: null}
					{strayOut ? (
						<p className="rnote dpwarn">
							{pick.shift ? `${pick.shift} ends the same day` : "There is no shift on the record"}, so a punch-out
							on {dmy(f.outDay)} counts on that day, not on {dmy(iso)}. For a night’s work, give {dmy(iso)} a
							night shift — Shift, on {emp.employee_name}’s month — and the day is rebuilt with it.
						</p>
					) : null}
					{fileBad ? <p className="rnote bad">An attachment goes on a correction — change Punch In or Punch Out to save it with one.</p> : null}
					{tooBig ? <p className="rnote bad">The attachment is over {MAX_ATTACH_MB} MB, which the site refuses.</p> : null}
					{otBad ? <p className="rnote bad">OT is hours, minutes and seconds up to {otText(otMost)}, e.g. 01:30:00.</p> : null}
					{msg ? <p className="rnote bad" role="alert">{msg}</p> : null}
				</div>
			}
			foot={
				<button type="button" className="btn tpl" onClick={save}
					disabled={busy || !dirty || otBad || fileBad || tooBig || Boolean(why && why !== "Nothing changed.")}>
					{busy ? "Saving…" : asks ? "Send for approval" : "Save"}
				</button>
			}
		/>
	);
}

/** Punches made in the month itself — the read reaches the next morning for
    the last night's leaving, and that is not this month's punch to count. */
const inCycle = (punches, cyc) => punches.filter((c) => String(c.time || "").startsWith(cyc)).length;

/* ---------------------------------------------------------------------------
   The register: everybody down the side, the days of the cycle across.

   What the page shows before anybody is picked. It used to show nothing —
   Factor HR's "No Employee Selected" — and HR's first question on opening
   Attendance is rarely about one person; it is who is missing this month. A
   name opens that person's month underneath, which is the screen theirs goes
   straight to.

   Every cell is `monthRoster`, the same function the one-person month runs,
   over one read of everybody's punches. So a cell and that person's row for
   the day cannot disagree.
   --------------------------------------------------------------------------- */
function RegGrid({ s, cyc, onPick }) {
	const g = s.regGrid;
	const mine = g.key === cyc ? g : null;
	const people = gridPeople(s);
	const days = daysOf(cyc);
	const today = todayIso();

	if (!mine || mine.state === "loading") {
		return <div className="regload">Reading {cycleLabel(cyc)} for everybody…</div>;
	}

	const reg = monthRegister({
		ym: cyc,
		people,
		punches: mine.punches,
		leave: mine.leave,
		corrections: mine.ar,
		overtime: mine.overtime,
		assignments: mine.assignments,
		windows: s.shiftWindows,
		holidaysOf: (e) => s.holidays[holidayListOf(s, e)] || [],
		today,
		windowOf: (e) => (s.shiftWindows || {})[e.default_shift] || null,
	});

	/* Nobody on the list has a calendar at all: every Sunday is an absence to
	   the rule. Said once, above the grid, rather than once per row. */
	const noCal = people.filter((e) => !holidayListOf(s, e)).length;

	return (
		<>
			{mine.err ? <div className="deerr" role="alert"><b>{mine.err}</b></div> : null}

			{noCal ? (
				<Note>
					<b>{fmt(noCal)} of {fmt(people.length)} have no holiday list</b> on their record or their
					company. Their Sundays and holidays read as working days, and a day nobody punched on reads
					as absent — fix the list before anybody is paid from this.
				</Note>
			) : null}

			<div className="rgkey">
				{ROSTER_STATES.filter((st) => REGISTER_CODE[st.key]).map((st) => (
					<span key={st.key}>
						<b className={"rgc " + st.key}>{REGISTER_CODE[st.key]}</b>
						{st.label}
					</span>
				))}
				<span><b className={"rgc " + OT_STATE.key}>{registerCode({ offWorked: true })}</b>{OT_STATE.label}</span>
				<span><b className="rgc full ar">P</b>a correction is filed for the day</span>
				<span><b className="rgc full late">P</b>late coming</span>
				<span><b className="rgc full early">P</b>early going</span>
			</div>

			{people.length ? (
				<TopScroll>
					<table className="muster rgrid">
						<thead>
							<tr>
								<th className="rgname">Employee</th>
								{days.map((iso) => (
									<th className={"d" + (iso === today ? " now" : "")} key={iso}>
										{+iso.slice(8)}
										<small>{dayOf(iso).slice(0, 2)}</small>
									</th>
								))}
								{GRID_TOTALS.map((t) => <th className="d tot" key={t[0]} title={t[1]}>{t[0]}</th>)}
							</tr>
						</thead>
						<tbody>
							{reg.map(({ emp, rows, counts }) => {
								const list = holidayListOf(s, emp);
								const waiting = list && !s.holidays[list];
								return (
									<tr key={emp.name}>
										<td className="rgname">
											<button type="button" className="rgwho"
												title={`Open ${emp.employee_name}'s month`}
												onClick={() => patch("reg", { emp: emp.name, q: "" })}>
												<i className={"sdot " + (emp.status === "Active" ? "on" : "off")} />
												<b>{emp.employee_name}</b>
												<span className="mono">{emp.employee_number || emp.name}</span>
											</button>
										</td>
										{/* Until this person's calendar is read, every Sunday is a day
										    nobody punched on. The row waits rather than calling four
										    of them absent. */}
										{waiting ? (
											<td className="muted" colSpan={days.length + GRID_TOTALS.length}>
												Reading the {list} calendar…
											</td>
										) : (
											<>
												{rows.map((d) => (
													<td key={d.iso} title={cellTitle(d)}
														className={"d rgc " + stateOf(d).key + (d.ar ? " ar" : "")
															+ (d.lateMin ? " late" : "") + (d.earlyMin ? " early" : "")
															+ (d.iso === today ? " now" : "")}>
														{/* A past day opens its Time In / Time Out editor. */}
														{d.iso <= today ? (
															<button type="button" className="rgedit"
																aria-label={`Edit ${emp.employee_name}, ${dmy(d.iso)}`}
																onClick={() => onPick({
																	emp, iso: d.iso, focus: "in", ar: d.ar,
																	in: clock(d.inAt).replace("—", ""),
																	out: clock(d.outAt).replace("—", ""),
																	inAt: d.inAt, outAt: d.outAt, aside: d.setAside,
																	/* The day's own shift — a dated one where it has one. */
																	shift: shiftLabel(d.shift, s.shiftWindows),
																	window: (s.shiftWindows || {})[d.shift] || null,
																	ot: otText(d.otSec), weekOff: d.weekOff,
																})}>
																{registerCode(d) || "·"}
															</button>
														) : registerCode(d)}
													</td>
												))}
												{GRID_TOTALS.map((t) => (
													<td className="d tot" key={t[0]} title={totalTitle(t[0], counts)}>{t[2](counts)}</td>
												))}
											</>
										)}
									</tr>
								);
							})}
						</tbody>
					</table>
				</TopScroll>
			) : (
				<div className="regnone">
					<b>Nobody matches</b>
					<span>No employee is left after the status, category and search on the bar.</span>
				</div>
			)}

			<div className="regfoot">
				<span className="cnt">
					{fmt(people.length)} people · {fmt(days.length)} days · {fmt(inCycle(mine.punches, cyc))} punches ·{" "}
					{fmt(mine.ar.length)} correction(s), every status
				</span>
			</div>
		</>
	);
}

/* Give the picked person a shift — their working time, or a shift for dates.
   See api/shiftassign.js for the difference. */
function ShiftPanel({ s, emp, cyc }) {
	/* Day and Night — and General too for a supervisor — of this person's company
	   first, then every other shift on the site. */
	const { suggested, others } = shiftOptions(emp, s.shiftTypes, s.companies, s.employees);
	const opt = (n) => <option key={n} value={n}>{shiftLabel(n, s.shiftWindows)}</option>;
	const [f, setF] = useState({ shift: emp.default_shift || "", from: todayIso(), to: "", back: false });
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState({ text: "", bad: false });
	useEffect(() => { setF({ shift: emp.default_shift || "", from: todayIso(), to: "", back: false }); setMsg({ text: "", bad: false }); }, [emp.name]);
	const mine = s.regMonth.key === `${emp.name}|${cyc}` ? s.regMonth.assignments || [] : [];
	/* One shift, the last one given, however many weeks came before it (HR, 30
	   December 2026): a shift changes every week, and a row for each read as
	   somebody on three shifts. The earlier ones stay on the site, because the
	   days already worked are paid on them, and each day below names its own. */
	const given = mine.reduce((last, a) => (!last || String(a.start_date) > String(last.start_date) ? a : last), null);
	/* What the new shift will do to the ones already there — said before the
	   button rather than discovered after it. The site's own list is read again
	   when it is pressed; this is the month on screen. */
	const plan = f.shift && f.from && (!f.to || f.to >= f.from) ? spliceShift(mine, f) : null;
	const ahead = plan && !plan.same ? spliceText(plan, dmy) : "";
	/* Only somebody with an open-ended shift under these dates has one to go back to. */
	const canGoBack = Boolean(f.to && plan && (plan.ended.length || f.back));

	const run = async (fn) => {
		setBusy(true);
		const r = await fn();
		setBusy(false);
		setMsg({ text: r.msg, bad: !r.ok });
	};

	return (
		<section className="shcard" aria-label={`Shift for ${emp.employee_name}`}>
			<header>
				<h3>Shift</h3>
				<span className="muted">{isSupervisor(emp) ? "Supervisor — Day, Night or General" : "Day or Night"}</span>
				<span className="shnow"><small>Working time</small>{shiftLabel(emp.default_shift, s.shiftWindows) || "None"}</span>
			</header>

			{/* Two ways to give one shift, a row each where they do not fit on one:
			    the working time takes no dates, so its button stands by the shift and
			    not after them. */}
			<div className="shrow">
				<div className="shgrp grow">
					<label className="grow"><span className="lab">Shift</span>
						<select value={f.shift} disabled={busy} aria-label="Shift" onChange={(e) => setF({ ...f, shift: e.target.value })}>
							<option value="">— choose —</option>
							{others.length && suggested.length ? (
								<>
									<optgroup label={emp.company || "This person"}>{suggested.map(opt)}</optgroup>
									<optgroup label="All other shifts">{others.map(opt)}</optgroup>
								</>
							) : suggested.concat(others).map(opt)}
						</select>
					</label>
					<button type="button" className="embtn" disabled={busy || f.shift === (emp.default_shift || "")}
						title="Every day from now on, unless a shift for dates says otherwise"
						onClick={() => run(() => setWorkingTime(emp, f.shift, cyc))}>Set as working time</button>
				</div>
				<div className="shgrp">
					<span className="shor">or for dates</span>
					<label><span className="lab">From</span>
						<input type="date" value={f.from} disabled={busy} aria-label="Shift from" onChange={(e) => setF({ ...f, from: e.target.value })} />
					</label>
					<label><span className="lab">To</span>
						<input type="date" value={f.to} disabled={busy} aria-label="Shift to" onChange={(e) => setF({ ...f, to: e.target.value })} />
					</label>
					<button type="button" className="btn tpl" disabled={busy || !f.shift || !f.from}
						title="A Shift Assignment between these dates; leave To empty for open-ended"
						onClick={() => run(() => addShiftForDates(emp, f, cyc))}>{busy ? "Saving…" : "Add shift"}</button>
				</div>
			</div>
			{canGoBack ? (
				<label className="shback"><input type="checkbox" checked={f.back} disabled={busy}
					onChange={(e) => setF({ ...f, back: e.target.checked })} /> Back to the earlier ongoing shift after this</label>
			) : null}
			{ahead ? <Note className="warn">Adding this shift will also change: {ahead}.</Note> : null}
			{msg.text ? <div className={"note" + (msg.bad ? " bad" : "")} role="status">{msg.text}</div> : null}

			{given ? (
				<div className="shgiven">
					<small>Shift given</small>
					<b>{shiftLabel(given.shift_type, s.shiftWindows)}</b>
					<span className="dates">
						{dmy(given.start_date)} – {given.end_date ? dmy(given.end_date) : "ongoing"}
						{given.end_date && given.end_date < todayIso() ? " · ended" : ""}
					</span>
					<button type="button" className="embtn bad" disabled={busy}
						aria-label={`Remove ${given.shift_type} from ${dmy(given.start_date)}`}
						onClick={() => run(() => removeShiftForDates(emp, given, cyc))}>Remove</button>
				</div>
			) : null}
		</section>
	);
}

/** The whole month for one person. */
function RegMonth({ s, emp, cyc, onPick }) {
	const m = s.regMonth;
	const mine = m.key === `${emp.name}|${cyc}` ? m : null;

	/* The holiday list this person is measured against: their own where the
	   record names one, otherwise their company's default. A site that names
	   neither leaves every Sunday looking like an absence, which is worth
	   saying rather than drawing. */
	const co = s.companies.find((c) => c.name === emp.company);
	const listName = emp.holiday_list || (co && co.default_holiday_list) || "";
	const holidays = s.holidays[listName] || [];

	const label = shiftLabel(emp.default_shift, s.shiftWindows);

	const { rows, counts } = monthRoster({
		ym: cyc,
		punches: mine ? mine.punches : [],
		leave: mine ? mine.leave : [],
		corrections: mine ? mine.ar : [],
		overtime: mine ? mine.overtime : [],
		assignments: mine ? mine.assignments : [],
		windows: s.shiftWindows,
		holidays,
		shift: emp.default_shift || "",
		today: todayIso(),
		window: (s.shiftWindows || {})[emp.default_shift] || null,
	});

	if (!mine || mine.state === "loading") {
		return <div className="regload">Reading {cycleLabel(cyc)} for {emp.employee_name}…</div>;
	}

	/* **The calendar is read after the first paint**, one holiday list at a
	   time — see `loadHolidayDates`. Until this person's has arrived, every
	   Sunday is a day nobody punched on, and this table would call four of them
	   absent. Waiting is the honest answer: a month of wrong absences on a
	   screen somebody is paid from is worse than a second of nothing. */
	if (listName && !s.holidays[listName]) {
		return <div className="regload">Reading the {listName} calendar…</div>;
	}

	return (
		<>
			<RosterCounts counts={counts} />

			{mine.err ? <div className="deerr" role="alert"><b>{mine.err}</b></div> : null}

			{!listName ? (
				<Note>
					<b>No holiday list on this record or on {emp.company}.</b> Every Sunday and every
					holiday therefore reads as an ordinary working day, and a day nobody punched on
					reads as absent. That is the list to fix before anybody is paid from this.
				</Note>
			) : null}

			<TopScroll>
				<table style={{ minWidth: 1640 }}>
					<thead>
						<tr>
							<th>Date</th><th>Status</th><th>Shift</th>
							<th>Time In</th><th>Time Out</th><th>Total Hrs</th><th>OT</th>
							<th>Late By</th><th>Early Out</th>
							<th>AR In</th><th>AR Date</th><th>AR Out</th><th>AR Hrs</th><th>AR Status</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((r) => (
							<RosterRow key={r.iso} r={r} label={r.assigned ? shiftLabel(r.shift, s.shiftWindows) : label}
								emp={emp} onOtDone={() => void loadRegMonth(emp.name, cyc, "quiet")}
								onOpen={r.iso <= todayIso() ? (focus) => onPick({
									emp, iso: r.iso, focus, ar: r.ar,
									in: clock(r.inAt).replace("—", ""),
									out: clock(r.outAt).replace("—", ""),
									inAt: r.inAt, outAt: r.outAt, aside: r.setAside,
									/* The day's own shift — a dated one where it has one. */
									shift: shiftLabel(r.shift, s.shiftWindows),
									window: (s.shiftWindows || {})[r.shift] || null,
									/* The figure the cell shows: approved, else pending, else
									   the minutes past the shift — edited from there. */
									ot: otText(r.otSec || (r.otPendingMin || r.otExtraMin || 0) * 60), weekOff: r.weekOff,
								}) : null} />
						))}
					</tbody>
				</table>
			</TopScroll>

			<div className="regfoot">
				<span className="cnt">
					{fmt(rows.length)} days · {fmt(inCycle(mine.punches, cyc))} punches ·{" "}
					{counts.workMin ? `${minutesText(counts.workMin)} worked · ` : ""}
					{counts.otMin ? `${minutesText(counts.otMin)} OT · ` : ""}
					{counts.lateDays ? `${fmt(counts.lateDays)} late (${minutesText(counts.lateMin)}) · ` : ""}
					{counts.earlyDays ? `${fmt(counts.earlyDays)} early (${minutesText(counts.earlyMin)}) · ` : ""}
					{fmt(mine.ar.length)} correction(s), every status
				</span>
			</div>
		</>
	);
}

export default function Regularization() {
	const s = useApp();
	/* The register cell being edited, and the site's answer to the last save. */
	const [pick, setPick] = useState(null);
	const [saved, setSaved] = useState("");
	const emp = s.reg.emp ? s.byName[s.reg.emp] : null;
	const { rows: matches, all } = regMatches(s);
	const cyc = s.reg.cycle || thisMonth();
	const searching = !emp && (s.reg.q || "").trim();

	/* The month is read when somebody is picked and again when the cycle
	   changes, and not before: most people who open this page open it to look
	   somebody up, and the ones who do not never pay for four reads. The loader
	   is keyed on `employee|month` and guards itself, so the re-render it causes
	   cannot ask twice. */
	useEffect(() => {
		if (emp) void loadRegMonth(emp.name, cyc);
	}, [emp && emp.name, cyc]);

	/* The register, when nobody is picked — the page's resting state, so it is
	   read on arrival and again when the cycle changes. Keyed on the month, so
	   coming back from somebody's month does not read it again. */
	useEffect(() => {
		if (!emp) void loadRegGrid(cyc);
	}, [Boolean(emp), cyc]);

	/* The shift windows, once, and only for somebody who has actually opened a
	   roster — they are what turn `Office Shift` into `Office Shift
	   (08:30-17:30)`, and nothing else on this dashboard needs them. */
	useEffect(() => {
		void loadShiftWindows();
	}, []);

	/* Only requests for the picked person, in the picked cycle. Their screen
	   never shows anybody else's, which is the whole difference from the backlog
	   on Dashboard → Approvals. */
	/* The open corrections for this person and cycle — the queue's population,
	   which is a narrower thing than the roster below shows. */
	const mine = emp
		? (s.approvals.attendance || [])
			.filter((r) => r.employee === emp.name && String(r.attendance_date || "").slice(0, 7) === cyc)
			.sort((a, b) => String(a.attendance_date).localeCompare(String(b.attendance_date)))
		: [];

	return (
		<>
			<div className="fhscreen">
				<div className="pgtitle">
					Attendance Regularization
					{/* The eleven reports, as files (21 October 2026) — here as well as on
					    Team Attendance, because this is the one Attendance page every
					    login with Attendance has. */}
					<span style={{ marginLeft: "auto" }}><DownloadReport /></span>
				</div>
				<RegBar s={s} cyc={cyc} />
				{/* No "Waiting for approval" box here since 29 September 2026. A
				    correction raised from the phone app is decided on Dashboard →
				    Approvals, through the same decideCorrection, and the header's
				    bell lists it; repeating the queue on this page was a box that
				    said "Nothing waiting" most days. */}

				{/* The picker Factor HR opens under its search box. Ours says how many
				    people it is searching, because the dot and the category box can
				    empty it and a search that finds nobody should say which filter did it. */}
				{searching && (
					matches.length ? (
						<div className="regfind">
							{matches.map((e) => (
								<button key={e.name} onClick={() => patch("reg", { emp: e.name, q: "" })}>
									<i className={"sdot " + (e.status === "Active" ? "on" : "off")} />
									<b>{e.employee_name}</b>
									<span className="mono">{e.employee_number || "—"}</span>
									<span className="muted">{tidyDept(e.department)}</span>
								</button>
							))}
						</div>
					) : (
						<div className="regfind">
							<span className="none">
								Nobody matches, out of {fmt(all)} searched
								{s.reg.status ? ` · status ${s.reg.status}` : ""}
								{s.reg.cat ? ` · ${categoryLabel(s.reg.cat, tidyDept)}` : ""}
							</span>
						</div>
					)
				)}

				{pick ? (
					<DayPopup key={pick.emp.name + pick.iso} pick={pick} onClose={() => setPick(null)}
						onDone={(m) => {
							setPick(null);
							setSaved(m);
							if (emp) void loadRegMonth(emp.name, cyc, "quiet");
							else void loadRegGrid(cyc, "quiet");
						}} />
				) : null}
				{saved ? (
					<Note>{saved} <button type="button" className="embtn" onClick={() => setSaved("")}>OK</button></Note>
				) : null}

				{!emp ? (
					<RegGrid s={s} cyc={cyc} onPick={(p) => { setSaved(""); setPick(p); }} />
				) : (
					<>
						<div className="regwho">
							<i className={"sdot " + (emp.status === "Active" ? "on" : "off")} />
							<b>{emp.employee_name}</b>
							<span className="mono">{emp.employee_number || "—"}</span>
							<span className="muted">{tidyDept(emp.department)} · {emp.company}</span>
							{/* The *open* ones, which is what the approval queue holds. The
							    roster below shows every correction on the month, decided
							    included, so the two numbers differ on purpose and this one
							    says which it is. */}
							<span className="n">{fmt(mine.length)} open in {cycleLabel(cyc)}</span>
							<button className="embtn" onClick={() => patch("reg", { emp: "", q: "" })}>Clear</button>
						</div>

						{/* **The month, not the backlog.** This drew only the open
						    corrections until 5 September 2026 — one row on a month, the
						    one row somebody already knew about. Their screen draws every
						    day of the cycle, which is what makes it the screen HR opens
						    to answer "what happened to my 19th of August"; a correction
						    is one column of that answer rather than the whole of it. */}
						<ShiftPanel s={s} emp={emp} cyc={cyc} />
						<RegMonth s={s} emp={emp} cyc={cyc} onPick={(p) => { setSaved(""); setPick(p); }} />
					</>
				)}
			</div>

			<div className="mt-[1rem]">
			</div>
		</>
	);
}
