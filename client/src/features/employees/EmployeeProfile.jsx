import { shiftsOfCompany } from "@/lib/bulkshift";
import { hoursOfListed } from "@/lib/companyshifts";
import { getState, set, useApp } from "@/store";
import { go } from "@/routes/router";
import { loadEmployeeFiles, loadOnBoard } from "@/api/load";
import { loadProfileLeave } from "@/api/profileleave";
import { isTaggedHeadOffice } from "@/lib/headoffice";
import { managerTag } from "@/lib/managertag";
import { isTaggedOffice, leavePlans } from "@/lib/monthlyleave";
import { apiCall, apiDeleteFile, apiUpload } from "@/api/client";
import { forgetEmployeeDoc, useEmployeeDoc } from "@/features/employees/useEmployeeDoc";
import { needsDetails, scoped } from "@/lib/scope";
import { clock, dmy, filled, fmt, tidyDept, todayIso } from "@/lib/format";
import { Fragment, useEffect, useRef, useState } from "react";

import { Desk, Empty, Scroll } from "@/components/ui";
import { saveEmployee, saveEmployeePhoto } from "@/api/employee";
import { activatePatch, deactivateDateProblem, deactivatePatch } from "@/lib/deactivate";
import { handoverChoices, handoverPlan, reportsOf } from "@/lib/handover";
import {
	CHOICES, LINK_LISTS, approverOptions, boxValue, changedCount, controlFor, patchFrom, reportsToOptions, whyNotEditable, withEdit,
} from "@/lib/profedit";
import { deskUrl } from "@/lib/desk";
import { useActiveInView, useStripArrows } from "@/lib/activeinview";
import People from "@/components/People";
import KitIcon from "@/components/kit/KitIcon";
import { PageHead } from "@/components/kit/ui";
import { toast } from "@/components/kit/overlay";
import Avatar from "@/components/Avatar";
import { LocCell } from "@/components/PunchMap";
import { DATE_FIELD } from "@/data/employees";
import { accessFor, fixedWhy } from "@/lib/fieldaccess";
import { employeesLocked } from "@/data/menus";
import AppAccess, { AppNames } from "@/features/employees/AppAccess";
import { fieldLabel, PROFILE_CHECKS, PROFILE_CHIPS, PROFILE_FIRST_CHILD, PROFILE_HEAD, PROFILE_LONG, PROFILE_MAPPED, PROFILE_PANES, PROFILE_PLUMBING, PROFILE_TABS } from "@/data/profile";
import { departmentsFor, titleChoices } from "@/lib/oncename";

/* Factor HR's **Employee Profile** — the record page, screenshotted 29 Aug 2026.
   See docs/FACTOHR_SCREENS.md §23 and the field map in `src/data/profile.js`.

   §15 established that Employee Detail is a *report builder* and not a record
   page. This is the record page: the header card, the thirteen-item sidebar,
   and one pane at a time on the right. Clicking a card on Employee Master lands
   here, which is what the → on those cards always looked like it did. */

/** Whether a missing key in this document means anything.

    Frappe's document endpoint returns every column of the doctype, `null`
    included — so a key that is *absent* means the site has no such field, which
    is a different finding from a field that is merely empty and the one this
    screen exists to show. That inference is only safe while nulls are actually
    coming back, so it is checked rather than assumed: a document with no null
    in it anywhere is one we cannot read that way, and every missing key is
    reported as unknown instead. */
const keepsNulls = (doc) => Object.values(doc).some((v) => v === null);

/** The first of a row's fieldnames that holds something, else the first that
    exists at all. Rows carry alternatives because the 25 Aug backfill landed
    Factor HR's own values under `custom_`, beside ERPNext's empty ones. */
function pick(doc, field) {
	const names = field == null ? [] : Array.isArray(field) ? field : [field];
	for (const k of names) {
		const v = doc[k];
		if (v != null && v !== "") return { how: "set", key: k, v };
	}
	for (const k of names) if (k in doc) return { how: "blank", key: k };
	return { how: "absent", key: names[0] || null };
}

/** One value, written the way the rest of the app writes that kind of value. */
function say(key, v) {
	if (PROFILE_CHECKS.has(key)) return v ? "Yes" : "No";
	if (key === "reports_to") return getState().byName[v]?.employee_name || String(v);
	if (key === "department") return tidyDept(v);
	if (key === "ctc") return fmt(v);
	if (DATE_FIELD.test(key)) return dmy(v);
	return String(v);
}

/* Settings → Security → Employee fields, for this login, on this page.
   Read from the store rather than passed down: every Field is redrawn by the
   page, which does subscribe, so a rule saved elsewhere reaches it anyway. */
const LOCKED_WHY = "Read only for this login — HR set it in Settings → Security.";
const editAccess = (field) => {
	const names = field == null ? [] : Array.isArray(field) ? field : [field];
	const { fieldAccess, user } = getState();
	return names.length ? accessFor(fieldAccess, "edit", names, user) : "write";
};
const shownRow = (row) => editAccess(row[1]) !== "hidden";

function Field({ doc, row, nulls, edit }) {
	const [label, field, why] = row;
	const access = editAccess(field);
	if (access === "hidden") return null;
	const got = pick(doc, field);
	const long = got.key && PROFILE_LONG.has(got.key);

	/* In edit mode a field is either a box or the same read-only line it always
	   was, with the reason on it. **A field the site has no column for never
	   gets a box**, and that is the whole reason this screen tells "not set"
	   from "no such field here": Frappe accepts a key its doctype does not have
	   and drops it, so the box would look saved and be gone on reload. */
	if (edit && access === "write") {
		const kind = controlFor(got.key, got.how);
		if (kind) return <EditField doc={doc} label={label} field={got.key} kind={kind} edit={edit} />;
	}

	/* Three states, and telling the last two apart is the point of the screen.
	   *Not set* is the migration's finding — it loaded the master and not the
	   paperwork. *No such field* is ERPNext's, and it is a decision waiting to
	   be taken about what Manna needs built. */
	let cls = "v";
	let text;
	let hint = why || undefined;
	if (got.how === "set") {
		text = say(got.key, got.v);
	} else if (got.how === "blank" || (got.how === "absent" && !nulls && field)) {
		cls = "v off";
		text = "not set";
		hint = why || "The field is on this site and nothing is in it.";
	} else {
		cls = "v gone";
		text = field ? "no such field here" : "not on this site";
		hint = why || "The site's Employee has no field by this name.";
	}

	/* Why there is no box here, for somebody looking for one.

	   Only where the row does not already say it. "no such field here" is its
	   own explanation and three of them in a header is three paragraphs saying
	   the same thing — so `absent` keeps its line and carries the rest in the
	   tooltip. What is written out is the case nothing on the row explains:
	   a field that exists, holds a value, and still cannot be typed. */
	const locked = edit ? whyNotEditable(got.key, got.how) || (access === "read" ? fixedWhy(field) || LOCKED_WHY : "") : "";
	const sayLocked = locked && got.how !== "absent";

	return (
		<div className={"profield" + (long ? " long" : "") + (locked ? " locked" : "")}>
			<span className="k">{label}</span>
			<span className={cls} title={locked || hint}>{text}</span>
			{sayLocked && <span className="lockwhy">{locked}</span>}
		</div>
	);
}

/** One field as a box.

    Built on `.lvf`, the form field the rest of the app uses, so a profile in
    edit mode looks like Apply Leave rather than like a second design. The
    marker beside the label is the only addition: thirteen panes are one
    document and one Save, so a change made two panes ago has to be findable
    without remembering where it was made. */
function EditField({ doc, label, field, kind, edit }) {
	const { draft, lists, onSet } = edit;
	const changed = field in draft;
	const value = changed ? draft[field] : boxValue(doc, field, kind);
	const id = "pe-" + field;
	const put = (v) => onSet(field, v);
	const box = { id, value, onChange: (e) => put(e.target.value) };

	let control;
	if (kind === "check") {
		control = (
			<label className="onoff">
				<input id={id} type="checkbox" checked={!!Number(value)}
					onChange={(e) => put(e.target.checked ? 1 : 0)} />
				<span>{Number(value) ? "Yes" : "No"}</span>
			</label>
		);
	} else if (kind === "long") {
		control = <textarea rows={3} {...box} />;
	} else if (kind === "date") {
		control = <input type="date" {...box} />;
	} else if (kind === "number") {
		control = <input type="number" {...box} />;
	} else if (kind === "choice") {
		control = (
			<select {...box}>
				{CHOICES[field].map((o) => <option key={o} value={o}>{o || "—"}</option>)}
			</select>
		);
	} else if (kind === "employee" || kind === "approver") {
		/* A real select, because the value is a record id and the screen shows a
		   name. A box that took the name would post the name. Only tagged
		   managers in this person's company (lib/profedit.js), as on Create
		   Employee; the company is the one being typed, if it is. */
		const company = "company" in draft ? draft.company : doc.company;
		const options = (kind === "approver" ? approverOptions : reportsToOptions)(
			lists.allEmployees || lists.employees, company, doc.name, doc[field] || "");
		control = (
			<select {...box}>
				<option value="">— nobody —</option>
				{options.map(([v, l]) => (
					<option key={v} value={v}>{l}</option>
				))}
			</select>
		);
	} else if (kind === "link") {
		/* A datalist and not a select: the list this dashboard holds is what one
		   read returned, and a select built from it could not express a
		   department that read did not include. The site refuses a Link that
		   names nothing, which is where that belongs. */
		const listId = "pel-" + field;
		/* Shifts: this person's company's own, and the one they are on now
		   (HR, 9 December 2026). */
		const linkRows = field === "default_shift"
			? shiftsOfCompany(lists.shiftTypes, "company" in draft ? draft.company : doc.company, [doc.default_shift])
			: field === "department"
				? departmentsFor(lists.departments, "company" in draft ? draft.company : doc.company).map((name) => ({ name }))
				: field === "designation" ? titleChoices({ designations: lists.designations, employees: lists.allEmployees }).map((name) => ({ name })) : lists[LINK_LISTS[field]];
		return (
			<div className={"lvf pefield" + (changed ? " changed" : "")}>
				<label className="lab" htmlFor={id}>
					{label}{changed && <i className="dot" title="Changed, not yet saved" />}
				</label>
				<div className="ctl">
					<input type="text" list={listId} {...box} />
					<datalist id={listId}>
						{(linkRows || []).map((o) => <option key={o.name} value={o.name} label={field === "default_shift" && hoursOfListed(o.name) || undefined} />)}
					</datalist>
				</div>
			</div>
		);
	} else {
		control = <input type="text" {...box} />;
	}

	return (
		<div className={"lvf pefield" + (PROFILE_LONG.has(field) ? " wide" : "") + (changed ? " changed" : "")}>
			<label className="lab" htmlFor={id}>
				{label}{changed && <i className="dot" title="Changed, not yet saved" />}
			</label>
			<div className="ctl">{control}</div>
		</div>
	);
}

/** One row of the pane list, at either level. */
function Tab({ t, tab, child, assets }) {
	return (
		<button
			className={"protab" + (child ? " pchild" : "")}
			aria-current={tab === t[0] ? "page" : undefined}
			onClick={() => set({ proftab: t[0] })}
		>
			<span className="ico">{t[2]}</span>
			<span className="lb">{t[1]}</span>
			{t[0] === "assets" && assets != null && (
				<span className={"cnt" + (assets ? " hot" : "")}>{assets}</span>
			)}
		</button>
	);
}

/** A pane's card: the heading Factor HR puts there, and its two icons.

    **The pencil edits here now.** It used to open the record on the desk in
    another tab, which answered "where do I change this" with "somewhere else" —
    and left whoever followed it reading a Frappe form laid out nothing like the
    pane they were looking at. It opens the boxes on this page instead.

    One pencil, one edit mode, one Save. The thirteen panes are one document, so
    a pencil per card that saved only its own card would be thirteen writes to
    one record and thirteen chances for one of them to be refused halfway.

    `deskHref` is the record on the site, still — History goes there, because
    the timeline is a doctype nothing here reads. */
function Card({ title, children, onRefresh, editing, onEdit, deskHref }) {
	return (
		<section className={"procard" + (editing ? " editing" : "")}>
			<header>
				<h3>{title}</h3>
				<span className="proico">
					{!editing && onEdit && (
						<button title="Edit this record" aria-label="Edit this record" onClick={onEdit}>
							<KitIcon name="edit" size={16} stroke={2} />
						</button>
					)}
					<button title="Read this record from the site again" aria-label="Reload this record"
						onClick={onRefresh} disabled={editing}>
						<KitIcon name="refresh" size={16} stroke={2} />
					</button>
					<Desk className="" href={deskHref} label="Open on the site"
						title="Open this record on the site — the whole form, including what this page does not draw.">
						<KitIcon name="link" size={16} stroke={2} />
					</Desk>
				</span>
			</header>
			<div className="probody">{children}</div>
		</section>
	);
}

/** The bar above the pane while the record is being edited.

    Sticky, and it carries the count rather than a bare Save, because the count
    is the only thing that says a change made on another pane is still waiting.
    Somebody who edits Bank on the Salary pane, wanders to Personal Details and
    presses Save should not be surprised by what goes. */
function EditBar({ n, saving, msg, onSave, onCancel }) {
	return (
		<div className="probar" role="region" aria-label="Editing this record">
			<b>Editing</b>
			<span className={"pecount" + (n ? " hot" : "")}>
				{n ? `${n} field${n === 1 ? "" : "s"} changed` : "nothing changed yet"}
			</span>
			<span className="right">
				<button className="embtn" onClick={onCancel} disabled={saving}>Cancel</button>
				<button className="embtn pri" onClick={onSave} disabled={saving || !n}>
					{saving ? "Saving…" : "Save"}
				</button>
			</span>
			{msg && <div className={"pemsg" + (msg.ok ? " ok" : " bad")}>{msg.text}</div>}
		</div>
	);
}

/** A child table off the document. These are the only place the profile can
    show what the report screens cannot: a list call never reaches a child
    table, but the document read this page already makes carries them whole. */
function ChildTable({ doc, spec }) {
	const [field, title, cols] = spec;
	const rows = Array.isArray(doc[field]) ? doc[field] : null;

	if (!rows) {
		return (
			<Empty title={title}>
				This site's <code>Employee</code> has no <code>{field}</code> table.
			</Empty>
		);
	}
	if (!rows.length) {
		return (
			<Empty title={title}>
				The table is on the record and it is empty.
			</Empty>
		);
	}
	return (
		<Scroll>
			<table style={{ minWidth: 520 }}>
				<thead>
					<tr>
						{cols.map((c) => (
							<th key={c[0]}>{c[1]}</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((r, i) => (
						<tr key={r.name || i}>
							{cols.map((c) => {
								const v = r[c[0]];
								if (v == null || v === "") return <td className="muted" key={c[0]}>—</td>;
								const isDate = DATE_FIELD.test(c[0]);
								return (
									<td key={c[0]} className={isDate ? "mono" : undefined}>
										{isDate ? dmy(v) : String(v)}
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
		</Scroll>
	);
}

/** Any child table on the record, drawn without a column list.

    `ChildTable` above draws the two tables a pane names, with Factor HR's own
    headings on the columns they chose. This one is for All Fields, where the
    point is that nothing is chosen: the columns are whatever the rows turned
    out to hold, in the order the site returned them. */
function AnyTable({ field, rows }) {
	const cols = [];
	for (const r of rows) {
		for (const k of Object.keys(r)) {
			if (k !== "name" && !PROFILE_PLUMBING.has(k) && !cols.includes(k)) cols.push(k);
		}
	}
	if (!rows.length) {
		return (
			<Empty title={fieldLabel(field)}>
				The table is on the record and it is empty.
			</Empty>
		);
	}
	return (
		<Scroll>
			<table style={{ minWidth: Math.min(1100, 160 * cols.length) }}>
				<thead>
					<tr>{cols.map((c) => <th key={c}>{fieldLabel(c)}</th>)}</tr>
				</thead>
				<tbody>
					{rows.map((r, i) => (
						<tr key={r.name || i}>
							{cols.map((c) => {
								const v = r[c];
								if (v == null || v === "") return <td className="muted" key={c}>—</td>;
								const isDate = DATE_FIELD.test(c);
								return (
									<td key={c} className={isDate ? "mono" : undefined}>
										{isDate ? dmy(v) : String(v)}
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
		</Scroll>
	);
}

/** The record itself, every column of it.

    **Why this pane exists.** The other thirteen are lists somebody wrote — the
    right shape for a screen that is being compared against Factor HR's, and
    the wrong one for the question "the site holds this, where is it on your
    page". A field nobody mapped is read on every open of this page and drawn
    nowhere, and a custom field added to `Employee` next month would be
    invisible here until somebody edited `data/profile.js`. So this one is
    generated from the document.

    **In the site's own order, not alphabetical.** Frappe builds the document
    in the doctype's field order, so scrolling this pane is walking down the
    form on the site — which is what somebody holding both screens is doing.
    Finding one field is what the search box is for.

    **Empty fields are counted before they are hidden.** Most of a stock
    `Employee` is blank on this site, so showing all of it by default would
    bury the forty that are filled; but "92 empty" is itself the finding this
    whole screen keeps reporting, so the number is on the toggle rather than
    left for somebody to discover by turning it on. */
function AllFields({ doc }) {
	const [q, setQ] = useState("");
	const [empties, setEmpties] = useState(false);

	const entries = Object.entries(doc);
	const tables = entries.filter(([, v]) => Array.isArray(v));
	const plain = entries.filter(([k, v]) => !Array.isArray(v) && !PROFILE_PLUMBING.has(k)
		&& editAccess(k) !== "hidden");
	const plumbing = entries.filter(([k, v]) => !Array.isArray(v) && PROFILE_PLUMBING.has(k));

	const has = (v) => v != null && v !== "";
	const filled = plain.filter(([, v]) => has(v));
	/* Fields on the record that no pane above claims. The count is the honest
	   measure of how much of this person the curated screens leave out, which is
	   why it is said out loud rather than only implied by a marker per row. */
	const spare = filled.filter(([k]) => !PROFILE_MAPPED.has(k));

	const needle = q.trim().toLowerCase();
	/* On the fieldname as well as the label, because somebody comparing this
	   page against the site — or against a script — is holding the fieldname. */
	const match = ([k]) => !needle
		|| k.toLowerCase().includes(needle)
		|| fieldLabel(k).toLowerCase().includes(needle);

	const rows = plain.filter(match).filter(([, v]) => empties || has(v));
	/* Frappe's own columns are filtered by the same box. A search that left
	   seven of them standing under a result of one would read as seven fields
	   that matched. */
	const under = plumbing.filter(match).filter(([, v]) => has(v));

	return (
		<>
			<div className="proall">
				<span className="find">
					<input type="search" value={q} onChange={(e) => setQ(e.target.value)}
						placeholder="Find a field" aria-label="Find a field"
						title="Matches the fieldname as well as the label — the fieldname is what somebody comparing this against the site or against a script is holding." />
				</span>
				<label className="proallck">
					<input type="checkbox" checked={empties} onChange={(e) => setEmpties(e.target.checked)} />
					Show the {fmt(plain.length - filled.length)} empty
				</label>
				<span className="proallsum">
					{fmt(plain.length)} fields, {fmt(filled.length)} filled
					{spare.length
						? <> · <b>{fmt(spare.length)}</b> of them on no pane above</>
						: null}
					{tables.length ? <> · {fmt(tables.length)} child tables</> : null}
				</span>
			</div>

			{rows.length ? (
				<div className="profields">
					{rows.map(([k, v]) => {
						const long = PROFILE_LONG.has(k) || String(v ?? "").length > 90;
						return (
							<div className={"profield" + (long ? " long" : "")} key={k}>
								<span className="k">
									{fieldLabel(k)} <span className="fn">{k}</span>
									{!PROFILE_MAPPED.has(k) && (
										<span className="only" title="No pane above draws this field. It is on the record, and this is the only place on this page it appears.">
											only here
										</span>
									)}
								</span>
								{has(v)
									? <span className="v">{say(k, v)}</span>
									: <span className="v off" title="The field is on this site and nothing is in it.">not set</span>}
							</div>
						);
					})}
				</div>
			) : under.length ? null : (
				<Empty title="Nothing matches">
					No field on this record is called <code>{q}</code>
					{empties ? "" : " and holds anything"}.
				</Empty>
			)}

			{/* Frappe's own columns, under a rule of their own. `modified_by` and
			    `creation` answer "who typed this and when", which is a real question
			    about somebody's record — but listed among their salary and their
			    passport they are noise, so they sit at the foot rather than in the
			    grid above. */}
			{under.length ? (
				<div className="profields mt-[1.1rem] pt-[.9rem] border-t border-line">
					{under.map(([k, v]) => (
						<div className="profield" key={k}>
							<span className="k">
								{fieldLabel(k)} <span className="fn">{k}</span>
							</span>
							<span className="v muted">{String(v)}</span>
						</div>
					))}
				</div>
			) : null}
		</>
	);
}

/** Today's punches for this person, off the same read the dashboard already
    made. Attendance Info. lists the settings; this says whether they worked. */
function TodayPunches({ s, emp }) {
	const mine = s.checkins
		.filter((c) => c.employee === emp)
		.sort((a, b) => String(a.time).localeCompare(String(b.time)));
	if (!mine.length) {
		return;
	}
	return (
		<div className="proline mt-[.7rem]">
			{mine.map((c) => (
				<span className="chip" key={c.name}>
					{clock(c.time)} {c.log_type || "—"} <LocCell r={c} e={s.byName[emp]} compact />
				</span>
			))}
		</div>
	);
}

function AssetsPane({ s, emp }) {
	/* On Board's reads are half a dozen requests against a site with a daily
	   compute limit, so they are made when somebody opens this tab rather than
	   on every page load. */
	useEffect(() => {
		if (!s.onboardRead) void loadOnBoard();
	}, [s.onboardRead]);

	if (!s.onboardRead || s.onboardBusy) return <Empty title="reading the asset register…" />;
	if (s.assetErr) {
		return (
			<Empty title="The asset register could not be read">
				{s.assetErr}
			</Empty>
		);
	}

	const mine = s.assets.filter((a) => a.custodian === emp);
	if (!mine.length) {
		return (
			<Empty title="Nothing issued to this person">
				{fmt(s.assets.length)} assets on the whole site.
			</Empty>
		);
	}
	return (
		<Scroll>
			<table style={{ minWidth: 560 }}>
				<thead>
					<tr>
						<th>Asset</th><th>Category</th><th>Status</th><th>Location</th><th>Purchased</th>
					</tr>
				</thead>
				<tbody>
					{mine.map((a) => (
						<tr key={a.name}>
							<td>{a.asset_name || a.name}</td>
							<td className="muted">{a.asset_category || "—"}</td>
							<td>{a.status || "—"}</td>
							<td className="muted">{a.location || "—"}</td>
							<td className="mono muted">{a.purchase_date ? dmy(a.purchase_date) : "—"}</td>
						</tr>
					))}
				</tbody>
			</table>
		</Scroll>
	);
}

/** Leave given, and leave left — see api/profileleave.js. Two tables rather
    than one because they answer different questions from different reads: the
    first is what was decided when somebody was hired or renewed, the second is
    what hrms has actually credited and debited since. */
function LeavePane({ s, emp }) {
	const pl = s.profLeave;
	useEffect(() => {
		if (pl?.emp !== emp) void loadProfileLeave(emp);
	}, [emp, pl?.emp]);

	if (!pl || pl.emp !== emp || pl.busy) return <Empty title="reading this person's leave…" />;

	const plans = leavePlans(pl.assignments, pl.policies, s.leaveTypes, todayIso());
	const num = (n) => (n == null ? "—" : fmt(Math.round(n * 10) / 10));

	return (
		<>
			<h4 className="fhtitle">Leave given</h4>
			{pl.planErr ? (
				<Empty title="The leave policies could not be read">{pl.planErr}</Empty>
			) : !plans.length ? (
				<Empty title="No leave has been given to this person">
					No Leave Policy Assignment on the site. Create Employee gives it when they are added; for
					somebody added before that, it is Give monthly leave on Apply Leave, or an assignment on the site.
				</Empty>
			) : (
				<Scroll>
					<table style={{ minWidth: 560 }}>
						<thead>
							<tr>
								<th>Leave Type</th><th>A Month</th><th>A Year</th><th>From</th><th>To</th><th>Policy</th>
							</tr>
						</thead>
						<tbody>
							{plans.map((r) => (
								<tr key={r.assignment + (r.type || "")} className={r.current ? "" : "muted"}>
									<td>
										{r.type || "—"}
										{r.current ? <> <span className="chip">now</span></> : null}
									</td>
									<td className="mono">
										{r.perMonth != null ? num(r.perMonth) : (
											<span title="Not earned monthly on the site: the year's leave was given at once when the policy was assigned.">
												all at once
											</span>
										)}
									</td>
									<td className="mono">{num(r.annual)}</td>
									<td className="mono">{r.from ? dmy(r.from) : "—"}</td>
									<td className="mono">{r.to ? dmy(r.to) : "—"}</td>
									<td className="muted">{r.policy}</td>
								</tr>
							))}
						</tbody>
					</table>
				</Scroll>
			)}

			<h4 className="fhtitle mt-[1rem]">Balance today</h4>
			{pl.balErr ? (
				<Empty title="The balance could not be read">{pl.balErr}</Empty>
			) : !pl.balance.length ? (
				<Empty title="Nothing to take yet">
					The site holds no open leave allocation for this person today.
				</Empty>
			) : (
				<Scroll>
					<table style={{ minWidth: 480 }}>
						<thead>
							<tr>
								<th>Leave Type</th><th>Given</th><th>Taken</th><th>Awaiting approval</th><th>Left</th>
							</tr>
						</thead>
						<tbody>
							{pl.balance.map((b) => (
								<tr key={b.type}>
									<td>{b.type}</td>
									<td className="mono">{num(b.total)}</td>
									<td className="mono">{num(b.taken)}</td>
									<td className="mono">{num(b.pending)}</td>
									<td className="mono"><b>{num(b.remaining)}</b></td>
								</tr>
							))}
						</tbody>
					</table>
				</Scroll>
			)}
		</>
	);
}

/** Bytes as something a person reads, not the raw integer off the `File` row —
    the only place that number is shown outside a CSV export. */
function humanSize(n) {
	if (n == null) return "—";
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
	return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/* What Employee Identity can add one of at a time. `passport` carries all
   four of its fields together because Factor HR files it as one document;
   the rest are a single number. */
const IDENTITY_TYPES = [
	{ key: "aadhaar", label: "Aadhaar Card", fields: [["Aadhaar Number", "custom_aadhaar_number"]] },
	{ key: "pan", label: "PAN Card", fields: [["PAN Number", "custom_pan_no"]] },
	{ key: "passport", label: "Passport", fields: [
		["Passport Number", "passport_number"],
		["Valid Upto", "valid_upto"],
		["Date Of Issue", "date_of_issue"],
		["Place Of Issue", "place_of_issue"],
	] },
	{ key: "driving_licence", label: "Driving Licence", fields: [["Driving Licence", "custom_driving_licence"]] },
	{ key: "nationality", label: "Nationality", fields: [["Nationality", "custom_nationality"]] },
];

/** Pick an identity, fill in its box or boxes, save. This writes on its own
    Save rather than joining the page's draft — one identity is picked and
    typed in one sitting, the same reasoning as the photo picker, and it means
    somebody adding an Aadhaar number does not have to find and press the
    page's own Edit first. */
function IdentityAdd({ doc, emp }) {
	/* A box here is a write, so a field this login may only read is no box. */
	const types = IDENTITY_TYPES
		.map((t) => ({ ...t, fields: t.fields.filter(([, field]) => editAccess(field) === "write") }))
		.filter((t) => t.fields.length);
	const [type, setType] = useState("");
	const [vals, setVals] = useState({});
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState(null);

	const spec = types.find((t) => t.key === type);

	function pickType(k) {
		setType(k);
		setMsg(null);
		const found = types.find((t) => t.key === k);
		const next = {};
		if (found) for (const [, field] of found.fields) next[field] = doc[field] ?? "";
		setVals(next);
	}

	function cancel() {
		setType("");
		setVals({});
		setMsg(null);
	}

	async function save() {
		if (!spec || busy) return;
		const patch = {};
		for (const [, field] of spec.fields) patch[field] = vals[field] ?? "";

		setBusy(true);
		setMsg(null);
		const r = await saveEmployee(emp, patch);
		if (!r.ok) {
			setMsg({ ok: false, text: `The site refused this: ${r.error}` });
			setBusy(false);
			return;
		}
		forgetEmployeeDoc(emp);
		setBusy(false);
		setMsg({ ok: true, text: `${spec.label} saved.` });
		setType("");
		setVals({});
	}

	return (
		<div>
			<label className="prochoose">
				Add an identity{" "}
				<select value={type} onChange={(e) => pickType(e.target.value)} disabled={busy}>
					<option value="">— select —</option>
					{types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
				</select>
			</label>

			{spec && (
				<div className="lvform mt-[.7rem]">
					{spec.fields.map(([label, field]) => {
						const isDate = DATE_FIELD.test(field);
						return (
							<div className="lvf pefield" key={field}>
								<label className="lab" htmlFor={"idn-" + field}>{label}</label>
								<div className="ctl">
									<input id={"idn-" + field} type={isDate ? "date" : "text"}
										value={vals[field] ?? ""} disabled={busy}
										onChange={(e) => setVals((v) => ({ ...v, [field]: e.target.value }))} />
								</div>
							</div>
						);
					})}
					<div className="flex gap-[.4rem] mt-[.4rem]">
						<button className="embtn pri" onClick={save} disabled={busy}>
							{busy ? "Saving…" : "Save"}
						</button>
						<button className="embtn" onClick={cancel} disabled={busy}>Cancel</button>
					</div>
				</div>
			)}

			{msg && <div className={"pemsg" + (msg.ok ? " ok" : " bad")}>{msg.text}</div>}
		</div>
	);
}

/** This person's own scans and photographs — a passport, a PAN card, an
    appointment letter photographed on a phone — filed against `Employee`
    with no field behind them, which is most of what actually gets attached
    in practice. A file filed *against* a specific field (the profile
    picture, an identity number's own scan) shows up here too, labelled with
    the field it belongs to, because this pane's promise is "every file this
    record holds" — the same promise All Fields makes for the columns, and
    Employees → Download Documents already makes for a report over everybody.

    Reads `s.empFiles`, the same flat list that dialog reads — one collection
    read once, rather than a second index of the same rows. */
function DocumentsPane({ s, emp }) {
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState(null);
	const [confirm, setConfirm] = useState(null);

	useEffect(() => {
		if (!s.empFilesState) void loadEmployeeFiles();
	}, [s.empFilesState]);

	async function add(file) {
		setBusy(true);
		setMsg(null);
		try {
			/* No `field` — this is a document filed against the person, not
			   against one box on their record, the same distinction apiUpload
			   itself draws. */
			await apiUpload(file, { doctype: "Employee", name: emp });
			await loadEmployeeFiles(true);
			setMsg({ ok: true, text: `${file.name} saved.` });
		} catch (e) {
			setMsg({ ok: false, text: `The site refused this: ${String(e.message || e)}` });
		}
		setBusy(false);
	}

	async function remove(row) {
		setBusy(true);
		try {
			await apiDeleteFile(row.name);
			await loadEmployeeFiles(true);
			setMsg({ ok: true, text: `${row.file_name || row.name} deleted.` });
		} catch (e) {
			setMsg({ ok: false, text: `The site refused this: ${String(e.message || e)}` });
		}
		setConfirm(null);
		setBusy(false);
	}

	const mine = (s.empFiles || [])
		.filter((f) => f.attached_to_name === emp)
		.sort((a, b) => String(b.creation || "").localeCompare(String(a.creation || "")));

	return (
		<>
			<div className="mb-[.8rem]">
				<label className={"embtn" + (busy ? " busy" : "")}
					title="A scan or a photograph, filed against this record — private, the same as the profile picture.">
					{busy ? "Uploading…" : "＋ Add a document"}
					<input type="file" accept="image/*,application/pdf" disabled={busy}
						style={{ display: "none" }}
						onChange={(e) => {
							const f = e.target.files?.[0];
							/* Emptied so picking the same file again after a refusal is a
							   change the browser reports, rather than a click that does
							   nothing — the same reason the photo picker does this. */
							e.target.value = "";
							if (f) void add(f);
						}} />
				</label>
			</div>

			{msg && <div className={"pemsg" + (msg.ok ? " ok" : " bad")}>{msg.text}</div>}

			{!s.empFilesState || s.empFilesState === "loading" ? (
				<Empty title="reading the file register…" />
			) : s.empFilesState === "error" ? (
				<Empty title="The file register could not be read">{s.empFilesErr}</Empty>
			) : !mine.length ? (
				<Empty title="Nothing filed against this record yet">
					Add a scan or a photograph above.
				</Empty>
			) : (
				<Scroll>
					<table style={{ minWidth: 560 }}>
						<thead>
							<tr><th>File</th><th>Filed against</th><th>Size</th><th>Uploaded</th><th /></tr>
						</thead>
						<tbody>
							{mine.map((f) => (
								<tr key={f.name}>
									<td>
										<a href={f.file_url} target="_blank" rel="noreferrer">
											{f.file_name || f.name}
										</a>
									</td>
									<td className="muted">
										{f.attached_to_field ? fieldLabel(f.attached_to_field) : "General"}
									</td>
									<td className="mono muted">{humanSize(f.file_size)}</td>
									<td className="mono muted">{f.creation ? dmy(f.creation) : "—"}</td>
									<td>
										{confirm === f.name ? (
											<span className="flex gap-[.4rem]">
												<button className="embtn" disabled={busy} onClick={() => void remove(f)}>
													Delete
												</button>
												<button className="embtn" disabled={busy} onClick={() => setConfirm(null)}>
													Cancel
												</button>
											</span>
										) : (
											<button className="embtn" title="Delete this file"
												aria-label={`Delete ${f.file_name || f.name}`}
												onClick={() => setConfirm(f.name)}>
												🗑
											</button>
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</Scroll>
			)}
		</>
	);
}


/** The avatar, and the ✎ that sets it.

    The ✎ picks a file and saves it straight away rather than waiting for the
    Save bar. There is nothing to review about a photograph before it goes — the
    picture *is* the review — and a picked file cannot be held in the draft
    anyway: a `File` object does not survive being put in the store. */
function Photo({ doc, pic, onPick }) {
	const verb = doc.image ? "Change the photograph" : "Add a photograph";

	/* No way to change it for a login that only reads employees. */
	if (!onPick) return <Avatar className="proava" name={doc.employee_name} image={doc.image} />;

	return (
		<Avatar className="proava" name={doc.employee_name} image={doc.image}>
			<label className={"pen" + (pic.busy ? " busy" : "")}
				title={pic.busy ? "Uploading…" : `${verb} — saved to the site as soon as it is picked.`}>
				<span aria-hidden="true">{pic.busy ? "…" : <KitIcon name="edit" size={14} stroke={2.2} />}</span>
				<input type="file" accept="image/*" disabled={pic.busy} aria-label={verb}
					onChange={(e) => {
						const f = e.target.files?.[0];
						/* Emptied so that picking the same file again after a refusal
						   is a change the browser reports, rather than a click that
						   does nothing. */
						e.target.value = "";
						if (f) onPick(f);
					}} />
			</label>
		</Avatar>
	);
}

/** Hand this person's reports to the manager who replaces them (asked for by
    HR, 17 December 2026). On the old manager's profile whether or not they are
    still Active — a manager who has gone is the usual case. One `reports_to`
    write per person, as the signed-in login; the site's refusal names who.
    Rules in lib/handover.js. */
function HandOver({ doc }) {
	const s = useApp();
	const [open, setOpen] = useState(false);
	const [next, setNext] = useState("");
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState("");
	const old = doc.name;
	const people = reportsOf(s.employees, old);
	if (!people.length || editAccess("reports_to") !== "write") return null;
	const { list, tagged } = handoverChoices(s.employees, old);
	const n = people.length;
	const many = (k) => `${k} ${k === 1 ? "person" : "people"}`;

	async function move() {
		const to = getState().byName[next];
		const plan = handoverPlan(getState().employees, old, next);
		setBusy(true);
		setErr("");
		const refused = [];
		let done = 0;
		for (const { name, patch } of plan) {
			const who = getState().byName[name]?.employee_name || name;
			const r = await saveEmployee(name, patch);
			if (!r.ok) { refused.push(`${who}: ${r.error}`); continue; }
			done++;
			const { employees, byName } = getState();
			const row = { ...byName[name], ...patch };
			set({ employees: employees.map((e) => (e.name === name ? row : e)), byName: { ...byName, [name]: row } });
			forgetEmployeeDoc(name);
		}
		setBusy(false);
		if (refused.length) setErr(`The site refused ${refused.length}: ${refused.join("; ")}`);
		else { setOpen(false); setNext(""); }
		if (done) toast(`${many(done)} now report to ${to?.employee_name || next}.`);
	}

	return (
		<div className="prohand">
			{!open ? (
				<button className="k-btn k-btn-line k-btn-sm" onClick={() => { setOpen(true); setErr(""); }}
					title={`Move everybody who reports to ${doc.employee_name || old} to another manager`}>
					<KitIcon name="users" size={14} stroke={2} />Hand over {many(n)}
				</button>
			) : (
				<div className="prohandask" role="group" aria-label="Hand over reports">
					<label className="prohandpick">
						<span>New Reporting Manager</span>
						<select className="k-inp" value={next} disabled={busy} aria-label="New Reporting Manager"
							onChange={(e) => setNext(e.target.value)}>
							<option value="">—</option>
							{list.map((e) => (
								<option key={e.name} value={e.name}>
									{e.employee_name + (e.designation ? ` · ${e.designation}` : "")}
								</option>
							))}
						</select>
					</label>
					<span className="prodeact">
						<button className="k-btn k-btn-ink k-btn-sm" disabled={busy || !next} onClick={() => void move()}>
							{busy ? "Moving…" : `Move ${many(n)}`}
						</button>
						<button className="k-btn k-btn-line k-btn-sm" disabled={busy} onClick={() => { setOpen(false); setErr(""); }}>Cancel</button>
					</span>
					{!list.length && <p className="prohandnote">{tagged ? "Nobody else" : "Nobody"} in {doc.company} is tagged as a Manager.</p>}
					<p className="prohandnote">{people.map((e) => e.employee_name || e.name).join(", ")}</p>
					{err && <p className="prohandnote bad" role="alert">{err}</p>}
				</div>
			)}
		</div>
	);
}

function Header({ doc, onRefresh, deskHref, editing, edit, onEdit, pic, onPhoto, deact }) {
	const nulls = keepsNulls(doc);
	const on = doc.status === "Active";
	const chip = (row) => {
		const got = pick(doc, row[1]);
		return got.how === "set" ? say(got.key, got.v) : null;
	};

	return (
		<section className="prohead">
			<Photo doc={doc} pic={pic} onPick={onPhoto} />

			<div className="prowho">
				<div className="proname">
					<b>{doc.employee_name || doc.name}</b>
					<small className="prosub">{[doc.employee_number, doc.designation].filter(Boolean).join(" · ") || "—"}</small>
					<span className={`k-pill ${on ? "k-p-green" : "k-p-grey"}`}>{doc.status || "—"}</span>
					{on && Number(doc.custom_is_manager) === 1 ? (
						<span className="k-mgr" title="Tagged as a Manager: offered as Reporting Manager to new people in the same company.">★ {managerTag(doc)}</span>
					) : null}
					{on && isTaggedOffice(doc) ? <span className="k-office" title="Tagged as an office employee">Office</span> : null}
					{on && isTaggedHeadOffice(doc) ? <span className="k-office k-head-office" title="Tagged as working at the head office">Head Office</span> : null}
					<span className="proacts">
						{/* The same edit mode the pencils open, reachable from the top —
						    somebody who came here to change a phone number should not
						    have to find the card it is on first. */}
						{!editing && onEdit && (
							<button className="k-btn k-btn-ink k-btn-sm" title="Edit this record" onClick={onEdit}>
								<KitIcon name="edit" size={14} stroke={2} />Edit
							</button>
						)}
						<button className="k-btn k-btn-line k-btn-sm" title="Read this record from the site again"
							aria-label="Reload this record" onClick={onRefresh}><KitIcon name="refresh" size={16} stroke={2} /></button>
						<button className="k-btn k-btn-line k-btn-sm" title="Print this profile" aria-label="Print"
							onClick={() => window.print()}><KitIcon name="print" size={16} stroke={2} /></button>
						{/* Asked twice, because the next thing that happens is the
						    person's details going off every screen here. */}
						{!editing && on && deact && (deact.ask ? (
							<span className="prodeact" role="group" aria-label="Confirm deactivation">
								{/* Which day it took effect — kept as the Leaving Date (18 Nov 2026). */}
								<label className="prodeactdate">
									<span>Deactivated from</span>
									<input className="k-inp" type="date" required aria-label="Deactivated from" value={deact.date} disabled={deact.busy}
										onChange={(e) => deact.onDate(e.target.value)} aria-invalid={Boolean(deact.bad)} />
								</label>
								<button className="k-btn k-btn-danger k-btn-sm" disabled={deact.busy || Boolean(deact.bad)} onClick={deact.onYes}
									title={deact.bad || "Set the status to Inactive from this date"}>
									{deact.busy ? "Deactivating…" : "Yes, deactivate"}
								</button>
								<button className="k-btn k-btn-line k-btn-sm" disabled={deact.busy} onClick={deact.onNo}>Cancel</button>
							</span>
						) : (
							<button className="k-btn k-btn-line k-btn-sm prodanger" onClick={deact.onAsk}
								title="Set this person's status to Inactive. Their details are hidden until they are activated again.">
								Deactivate
							</button>
						))}
						{/* Who changed what lives on the Version doctype, which nothing
						    here reads — but it is also the timeline at the foot of the
						    record on the site, which is where this goes. */}
						<Desk className="k-btn k-btn-line k-btn-sm" href={deskHref} title="Who changed what, on the site — the timeline at the foot of the record, which nothing here reads.">
							<KitIcon name="clock" size={14} stroke={2} />History
						</Desk>
					</span>
				</div>
				{!editing && deact && <HandOver doc={doc} />}

				{(pic.busy || pic.msg) && (
					<div className={"propic" + (pic.bad ? " bad" : "")} role="status">
						{pic.busy ? "Uploading the photograph…" : pic.msg}
					</div>
				)}

				<div className="prochips">
					{PROFILE_CHIPS.filter(shownRow).map((c) => {
						const v = chip(c);
						return (
							<span className={"prochip" + (v ? "" : " off")} key={c[0]}>
								<b>{c[0]}</b><span>{v || "—"}</span>
							</span>
						);
					})}
					<span className={"prochip" + (doc.department ? "" : " off")}>
						<b>Department</b><span>{tidyDept(doc.department) || "—"}</span>
					</span>
					{/* Blank for everybody in Factor HR too — a field nobody there has
					    ever filled, rather than a gap in the migration. */}
					<span className={"prochip" + (doc.branch ? "" : " off")}>
						<b>Branch</b><span>{doc.branch || "—"}</span>
					</span>
				</div>

				<div className={"prokeys" + (editing ? " lvform" : "")}>
					{PROFILE_HEAD.filter(shownRow).map((row) => (
						<Field doc={doc} row={row} nulls={nulls} edit={edit} key={row[0]} />
					))}
				</div>
			</div>
		</section>
	);
}

/**
 * A record the bridge made from a fingerprint punch (3 October 2026): what is
 * made up on it, and the way to say it has been put right.
 *
 * "Details are correct" clears `custom_needs_details` and nothing else. It is
 * offered only where the site has that field; without it the banner goes once
 * the placeholder date of birth is changed, which is the fix itself.
 */
function NeedsDetails({ doc, busy, onDone }) {
	const flag = "custom_needs_details" in doc;
	return (
		<div className="proneeds" role="status">
			<div>
				<b>Added automatically from a fingerprint punch.</b>{" "}
				The machine knew only the name and number, so the gender and date of birth on this record are
				placeholders, and the joining date is the day of the first punch. Correct them with ✎ Edit
				{flag ? ", then press Details are correct." : "."}
			</div>
			{flag && (
				<button type="button" className="embtn" disabled={busy} onClick={onDone}>
					{busy ? "Saving…" : "Details are correct"}
				</button>
			)}
		</div>
	);
}

/**
 * A person who is not Active: the name, the status, and nothing else
 * (3 October 2026). The details come back with the status.
 *
 * **This hides; it does not protect.** The record is still readable on the
 * site by anybody whose roles allow it — this page only stops drawing it.
 * Keeping it from a reader is a permission on the site (CLAUDE.md §5).
 *
 * Every status that is not Active offers Activate (4 December 2026, asked for
 * by HR: a Left employee could only be brought back on the site). It is the
 * same write as for Inactive — status Active, the Leaving Date cleared — the
 * one Employee Master's list already made for any status. Left and Suspended
 * ask first: they were set on the site, often with an exit behind them, and
 * the note says what Activate does not undo.
 */
function NotActive({ doc, deskHref, deact }) {
	const inactive = doc.status === "Inactive";
	const [asking, setAsking] = useState(false);
	const status = doc.status || "not Active";
	const onActivate = () => (inactive ? deact.onActivate() : setAsking(true));
	return (
		<section className="prohead prooff" aria-label="This person is not active">
			<Avatar className="ava" name={doc.employee_name || doc.name} image="" />
			<div className="prowho">
				<div className="proname">
					<b>{doc.employee_name || doc.name}</b>
					<span className="proacts">
						{deact && !asking && (
							<button className="embtn pri" disabled={deact.busy} onClick={onActivate}
								title="Set this person's status back to Active, and show their details again.">
								{deact.busy ? "Activating…" : "Activate"}
							</button>
						)}
						<Desk href={deskHref} title="The record on the site.">Open on the site</Desk>
					</span>
				</div>
				<div className="prochips">
					<span className="prostat">
						<i className="sdot off" />
						{doc.status || "Not active"}
					</span>
				</div>
				<p className="prooffnote">
					{inactive
						? `This person has been deactivated${doc.relieving_date ? ` from ${dmy(doc.relieving_date)}` : ""}, so their details are hidden. Activate them to see their details again.`
						: `This person's status is ${status}${doc.relieving_date ? ` from ${dmy(doc.relieving_date)}` : ""}, so their details are hidden.${deact ? " Activate them to see their details again." : " It is changed on the site."}`}
				</p>
				{/* The company logins get Activate's half of `deact` only, and
				    change nobody's manager. */}
				{deact?.onAsk && <HandOver doc={doc} />}
				{asking && deact && (
					<div className="proneeds" role="alertdialog" aria-label={`Activate ${doc.employee_name || doc.name}?`}>
						<div>
							<b>Activate {doc.employee_name || doc.name}?</b>{" "}
							Their status goes from {status} to Active and the Leaving Date is cleared, so attendance and
							pay count again from their next punch. An exit already made on the site — an Employee
							Separation or a Full and Final Statement — stays as it is. For somebody rejoining after a
							gap, a new employee record with the new joining date is usually better.
						</div>
						<span className="proacts">
							<button type="button" className="embtn pri" disabled={deact.busy}
								onClick={() => { setAsking(false); deact.onActivate(); }}>
								Yes, activate
							</button>
							<button type="button" className="embtn" onClick={() => setAsking(false)}>Cancel</button>
						</span>
					</div>
				)}
			</div>
		</section>
	);
}

/** The reference's record heading (its `phBack`): a back arrow to the list,
    the crumbs, and the page's own control on the right — here, the picker. */
function DetailHead({ name, chooser }) {
	const back = () => go({ section: "employees", subtab: "overview" });
	return (
		<div className="k-ph">
			<div>
				<button type="button" className="k-back" onClick={back}>
					<KitIcon name="left" size={22} stroke={2} />Detail Employee
				</button>
				<div className="k-crumbs">
					<button type="button" onClick={back}>Employees</button>
					{name ? <><KitIcon name="right" size={14} stroke={2} /><b>{name}</b></> : null}
				</div>
			</div>
			<div className="k-ph-act">{chooser}</div>
		</div>
	);
}

export default function EmployeeProfile() {
	const s = useApp();
	/* The four company logins read a record and change nothing on it
	   (16 October 2026): no Edit, no pencils, no Deactivate, no photograph.
	   data/menus.js employeesLocked. Activate they may, since 4 December 2026:
	   bringing somebody of their own company back, after the card asks. */
	const readOnly = employeesLocked(s.user);

	/* Apps & access is drawn for HR Manager and System Manager only; the site
	   says which, once per sign-in. Anything but a yes leaves the tab off. */
	useEffect(() => {
		if (!s.user || s.accessAdmin !== null) return;
		apiCall("manna_hr.appaccess_site.can_manage")
			.then((yes) => set({ accessAdmin: yes === true }))
			.catch(() => set({ accessAdmin: false }));
	}, [s.user, s.accessAdmin]);

	const people = scoped(s)
		.slice()
		.sort((a, b) => (a.employee_name || "").localeCompare(b.employee_name || ""));
	const picked = s.empSel && people.some((p) => p.name === s.empSel) ? s.empSel : "";
	const tab = PROFILE_PANES[s.proftab] ? s.proftab : "about";
	const tabstrip = useRef(null);
	useActiveInView(tabstrip, tab);
	const strip = useStripArrows(tabstrip);

	useEmployeeDoc(picked);
	const doc = picked ? s.empDoc[picked] : null;
	const [deactAsk, setDeactAsk] = useState(false);
	const [deactBusy, setDeactBusy] = useState(false);
	const [deactDate, setDeactDate] = useState(todayIso());

	const refresh = () => {
		if (picked) forgetEmployeeDoc(picked);
		/* The Leave pane's reads are not the document's, so forgetting the
		   document does not refresh them. Emptied, the pane reads again. */
		if (tab === "leave") set({ profLeave: null });
	};

	/* Leaving the record leaves the edit. A draft belongs to one document, and
	   carrying it to the next person would put somebody's typing on somebody
	   else's record — which is the one mistake on this page nothing downstream
	   would catch, because both values are legal. */
	/* `profFor` names the record the draft is on (30 November 2026), so coming
	   back to that same record — after signing in again, or a reload that kept
	   the draft (lib/drafts.js) — finds the typing still there. Nobody picked
	   yet is the list still loading, not a different record. */
	useEffect(() => {
		if (!picked || getState().profFor === picked) return;
		set({
			profedit: false, profdraft: {}, profmsg: "", profsaving: false, profFor: "",
			profpic: { busy: false, msg: "", bad: false },
		});
		setDeactAsk(false);
	}, [picked]);

	/* Deactivate and Activate: one field, `status`, written as the signed-in
	   person — the site decides whether they may, and its refusal is shown in
	   its own words. `Inactive` is hrms's own value for somebody not working
	   here for now; it is not `Left`, which needs a relieving date. */
	/* One field on the record, written as the signed-in person: the status for
	   Deactivate and Activate, the Needs details tick for "Details are correct". */
	async function writeOne(patch, said) {
		const who = picked;
		setDeactAsk(false);
		setDeactBusy(true);
		set({ profmsg: "" });
		const r = await saveEmployee(who, patch);
		setDeactBusy(false);
		if (!r.ok) {
			if (getState().empSel === who) set({ profmsg: { ok: false, text: `The site refused this: ${r.error}` } });
			return;
		}
		/* The row Employee Master draws its card from, so the card hides its
		   details — or shows them again — without a reload. */
		const { employees, byName } = getState();
		if (byName[who]) {
			const row = { ...byName[who], ...patch };
			set({
				employees: employees.map((e) => (e.name === who ? row : e)),
				byName: { ...byName, [who]: row },
			});
		}
		forgetEmployeeDoc(who);
		if (getState().empSel !== who) return;
		/* A success is the toast at the foot of the screen (asked for by HR,
		   17 December 2026): drawn over the record, it covered the tab strip.
		   A refusal stays on the record, where it waits to be read. */
		toast(said);
	}
	const setStatus = (status) => writeOne(status === "Active" ? activatePatch() : deactivatePatch(deactDate), status === "Active"
		? "Activated. Their details are shown again."
		: `Deactivated from ${dmy(deactDate)}. Their details are hidden until they are activated again.`);
	const deact = {
		ask: deactAsk,
		busy: deactBusy,
		date: deactDate,
		bad: deactivateDateProblem(deactDate, doc && doc.date_of_joining),
		onDate: setDeactDate,
		onAsk: () => { setDeactDate(todayIso()); setDeactAsk(true); },
		onNo: () => setDeactAsk(false),
		onYes: () => void setStatus("Inactive"),
		onActivate: () => void setStatus("Active"),
	};

	async function savePhoto(file) {
		/* Only what the browser can say for certain is not a picture. An empty
		   type is a file it could not name, and the site is the one to judge it. */
		if (file.type && !file.type.startsWith("image/")) {
			set({ profpic: { busy: false, msg: `${file.name} is not a picture.`, bad: true } });
			return;
		}
		const who = picked;
		set({ profpic: { busy: true, msg: "", bad: false } });
		const r = await saveEmployeePhoto(who, file);
		/* Read back whatever happened: the site may have kept the file even where
		   it refused the field, and the avatar should draw what is there. */
		forgetEmployeeDoc(who);
		/* And the row Employee Master draws its card from, which came from the
		   list read at load and would otherwise show the old face — or none —
		   until the next full reload. */
		if (r.ok) {
			const { employees, byName } = getState();
			if (byName[who]) {
				const row = { ...byName[who], image: r.url };
				set({
					employees: employees.map((e) => (e.name === who ? row : e)),
					byName: { ...byName, [who]: row },
				});
			}
		}
		/* Somebody who moved to another record while this uploaded has had the
		   message reset under them, and this one is about the person they left. */
		if (getState().empSel !== who) return;
		set({
			profpic: r.ok
				? { busy: false, msg: "Photograph saved.", bad: false }
				: { busy: false, msg: `The site refused this photograph: ${r.error}`, bad: true },
		});
	}

	const startEdit = () => set({ profedit: true, profdraft: {}, profmsg: "", profFor: picked });
	const cancelEdit = () => set({ profedit: false, profdraft: {}, profmsg: "" });

	const onSet = (field, value) =>
		set({ profdraft: withEdit(getState().empDoc[picked] || {}, getState().profdraft, field, value) });

	async function save() {
		const record = getState().empDoc[picked];
		const patch = patchFrom(record, getState().profdraft);
		if (!Object.keys(patch).length) return;

		set({ profsaving: true, profmsg: "" });
		const r = await saveEmployee(picked, patch);
		if (!r.ok) {
			/* The site's own words. A Link that names nothing, a mandatory field,
			   a permission this reader has not got — every one of those is a
			   different thing to do next, and a tidied "could not save" hides
			   which. */
			set({ profsaving: false, profmsg: { ok: false, text: `The site refused this: ${r.error}` } });
			return;
		}
		/* Read the record back rather than patching the copy here. The site names
		   the document, fills what it derives — `employee_name` from the three
		   name parts, the fetch-froms — and normalises what it was sent, and a
		   screen that keeps its own idea of the answer disagrees with the site by
		   one character until somebody reloads. */
		forgetEmployeeDoc(picked);
		set({
			profedit: false,
			profdraft: {},
			profsaving: false,
			profmsg: "",
		});
		toast(`Saved. ${Object.keys(patch).length} field(s) written to the site.`);
	}

	const chooser = (
		<label className="prochoose">
			Employee{" "}
			<select value={picked} onChange={(e) => set({ empSel: e.target.value })}>
				<option value="">— pick somebody —</option>
				{/* Not Active: the status in place of the code, as on their card. */}
				{people.map((p) => (
					<option key={p.name} value={p.name}>
						{p.employee_name} ({p.status === "Active" ? p.employee_number || "-" : p.status || "not active"})
					</option>
				))}
			</select>
		</label>
	);

	if (!picked) {
		return (
			<>
				<PageHead title="Employee Profile" sub="Pick somebody to open their record">{chooser}</PageHead>
				{/* Their screen opens on whoever was last looked at. Ours cannot know
				    that on a fresh load, so it lists the people it could open instead of
				    asking somebody to go back to another page to choose. */}
				<People people={people} />
			</>
		);
	}

	if (!doc) return <Empty title="reading the record…" />;
	if (doc.__err) {
		return (
			<>
				<DetailHead name={picked} chooser={chooser} />
				<div className="gap">
					<b>Could not read {picked}.</b> {String(doc.__err)}
				</div>
			</>
		);
	}

	const deskLink = s.site && picked ? deskUrl(s.site, "Employee", picked) : "";
	const statusMsg = s.profmsg && !s.profedit && (
		<div className={"probar" + (s.profmsg.ok ? " done" : "")} role="status">
			<span className={"pemsg " + (s.profmsg.ok ? "ok" : "bad")}>{s.profmsg.text}</span>
		</div>
	);

	if (doc.status !== "Active") {
		return (
			<>
				<DetailHead name={doc.employee_name || doc.name} chooser={chooser} />
				{/* The company logins may Activate (4 December 2026, asked for), and
				    nothing else here: the card is handed the button's half only. */}
				<NotActive doc={doc} deskHref={deskLink}
					deact={readOnly ? { busy: deact.busy, onActivate: deact.onActivate } : deact} />
				{statusMsg}
			</>
		);
	}

	const pane = PROFILE_PANES[tab];
	const nulls = keepsNulls(doc);
	const assetsMine = s.onboardRead ? s.assets.filter((a) => a.custodian === picked).length : null;
	/* The record on the site. History and ↗ open this one document over there;
	   everything this page writes, the photograph included, it writes itself. */
	const deskHref = deskLink;

	const editing = s.profedit;
	/* The one object every box on the page reads. Assembled here so that a card
	   deep in a pane needs no more of this component than "what did somebody
	   type" and "tell me when they type". */
	const edit = editing
		? {
			draft: s.profdraft,
			onSet,
			lists: {
				employees: people,
				/* Every company's people, not the top bar's: a manager is looked
				   for in the company of the person being edited. */
				allEmployees: s.employees,
				companies: s.companies,
				departments: s.departments,
				designations: s.designations,
				holidayLists: s.holidayLists,
				shiftTypes: s.shiftTypes,
				workLocations: s.workLocations,
			},
		}
		: null;
	const changed = editing ? changedCount(doc, s.profdraft) : 0;
	const card = { onRefresh: refresh, editing, onEdit: readOnly ? null : startEdit, deskHref };

	return (
		<>
			<DetailHead name={doc.employee_name || doc.name} chooser={chooser} />

			{needsDetails(doc) && !editing && !readOnly && (
				<NeedsDetails doc={doc} busy={deactBusy}
					onDone={() => void writeOne({ custom_needs_details: 0 }, "Marked as complete. The Needs details flag is cleared.")} />
			)}

			{/* The reference's record page: the person as a card on the left, their
			    sections as tabs over the pane on the right (21 October 2026). */}
			<div className="k-split proview">
			<Header doc={doc} onRefresh={refresh} deskHref={deskHref}
				editing={editing} edit={edit} onEdit={readOnly ? null : startEdit}
				pic={s.profpic} onPhoto={readOnly ? null : savePhoto} deact={readOnly ? null : deact} />

			<div className="k-card procol">
			{/* Outside the pane rather than inside it, because the draft is the
			    whole record: switching panes while editing must not look like the
			    edit ended. */}
			{editing && (
				<EditBar n={changed} saving={s.profsaving} msg={s.profmsg}
					onSave={save} onCancel={cancelEdit} />
			)}
			{statusMsg}

			<div className="probody-grid">
				<div className="protabwrap">
				<nav className="protabs" aria-label="Profile sections" ref={tabstrip} onScroll={strip.onScroll}>
					{PROFILE_TABS.filter((t) => t[0] !== "access" || s.accessAdmin === true).map((t) => {
						const kids = t[3];
						if (!kids) return <Tab t={t} tab={tab} assets={assetsMine} key={t[0]} />;

						const open = s.profopen.includes(t[0]);
						const holds = kids.some((k) => k[0] === tab);
						return (
							<Fragment key={t[0]}>
								<button
									className="protab pgroup"
									aria-expanded={open}
									/* Marked current only while shut: otherwise the group and the
									   child open inside it would both read as selected, and while
									   it is shut nothing else on the list would. */
									aria-current={holds && !open ? "page" : undefined}
									onClick={() =>
										set({
											profopen: open
												? s.profopen.filter((k) => k !== t[0])
												: s.profopen.concat([t[0]]),
											/* Opening lands on the first sub-item, so the click does
											   something on the right as well as on the left. Closing
											   leaves the pane alone \— collapsing a menu is not a
											   request to be taken somewhere else. */
											proftab: open || holds ? tab : PROFILE_FIRST_CHILD[t[0]],
										})
									}
								>
									<span className="ico">{t[2]}</span>
									<span className="lb">{t[1]}</span>
									<span className="caret" aria-hidden="true">{open ? "\u2303" : "\u2304"}</span>
								</button>
								{open && kids.map((k) => <Tab t={k} tab={tab} child key={k[0]} />)}
							</Fragment>
						);
					})}
				</nav>
				{/* Out of the tab order: the tabs themselves are in it, and the strip
				    follows whichever has the focus. */}
				{strip.left ? (
					<button type="button" className="promore proleft" tabIndex={-1} aria-label="Earlier sections"
						onClick={() => strip.move(-1)}><KitIcon name="left" size={18} stroke={2} /></button>
				) : null}
				{strip.right ? (
					<button type="button" className="promore proright" tabIndex={-1} aria-label="More sections"
						onClick={() => strip.move(1)}><KitIcon name="right" size={18} stroke={2} /></button>
				) : null}
				</div>

				<div className="propane">
					{tab === "identity" && (
						<Card title="Add an identity" {...card}>
							<IdentityAdd doc={doc} emp={picked} />
						</Card>
					)}

					{(pane.groups || []).filter((g) => g[1].some(shownRow)).map((g) => (
						<Card key={g[0]} title={g[0]} {...card}>
							<div className={editing ? "lvform" : "profields"}>
								{g[1].filter(shownRow).map((row) => (
									<Field doc={doc} row={row} nulls={nulls} edit={edit} key={row[0]} />
								))}
								{tab === "about" && g === pane.groups[0] && !editing && s.accessAdmin === true && (
									<AppNames emp={picked} />
								)}
							</div>
							{tab === "attendance" && g === pane.groups[0] && (
								<TodayPunches s={s} emp={picked} />
							)}
						</Card>
					))}

					{(pane.tables || []).map((spec) => (
						<Card key={spec[0]} title={spec[1]} {...card}>
							<ChildTable doc={doc} spec={spec} />
						</Card>
					))}

					{tab === "document" && (
						<Card title="Document" {...card}>
							<DocumentsPane key={picked} s={s} emp={picked} />
						</Card>
					)}

					{tab === "assets" && (
						<Card title="Assets" {...card}>
							<AssetsPane s={s} emp={picked} />
						</Card>
					)}

					{tab === "access" && s.accessAdmin === true && (
						<Card title="Apps & access" {...card}>
							<AppAccess emp={picked} />
						</Card>
					)}

					{tab === "leave" && (
						<Card title="Leave" {...card}>
							<LeavePane s={s} emp={picked} />
						</Card>
					)}

					{tab === "all" && (
						<>
							<Card title="Every field on this record" {...card}>
								<AllFields doc={doc} />
							</Card>
							{/* Every child table the document carries, including the two a
							    pane above already draws: this pane's promise is the whole
							    record, and a table left out of it because it happens to be
							    drawn elsewhere is exactly the omission somebody comes here
							    to rule out. */}
							{Object.entries(doc)
								.filter(([, v]) => Array.isArray(v))
								.map(([field, rows]) => (
									<Card key={field} title={`${fieldLabel(field)} · ${fmt(rows.length)} rows`}
										{...card}>
										<AnyTable field={field} rows={rows} />
									</Card>
								))}
						</>
					)}
				</div>
			</div>
			</div>
			</div>
		</>
	);
}
