import { useEffect, useState, useSyncExternalStore } from "react";
import { set, useApp } from "@/store";
import { LWP, balanceOn, balanceType } from "@/api/cardbalance";
import { cardPunchesVersion, onForgetCardPunches, onRecord, punchesAround } from "@/api/cardpunches";
import { hhmm, loadShiftWindows } from "@/api/attendance";
import { LEAVE_TYPE_NAME } from "@/lib/monthlyleave";
import { reqId } from "@/features/approvals/queue";
import { punchTime } from "@/features/approvals/decide";
import { clock, dayOf, dmy, dmyTime, spanOf } from "@/lib/format";
import { OFFICE_DECIDERS } from "@/lib/correctionscope";
import { READ_ONLY } from "@/data/approvals";

/* The grey strip Factor HR puts above every card: what kind of request it is,
   its document number, and who touched it last. The approver quotes the DocNo
   on the phone, so it is not decoration. */
function ReqHead({ r, kind }) {
	const by = r.decided_by || r.modified_by || r.owner;
	const on = r.decided_on || r.modified || r.creation;
	return (
		<div className="reqhead">
			<span className="kind">{kind}</span>
			<span className="meta">
				DocNo : {r.name || "—"}, Status : {r.status || "—"}, Last Action On :{" "}
				{on ? dmyTime(on) : <span className="muted">—</span>}, Last Action By :{" "}
				{by ? by : <span className="muted">—</span>}
			</span>
		</div>
	);
}

function Pick({ r }) {
	const { appsel } = useApp();
	const id = reqId(r);
	return (
		<input
			type="checkbox"
			aria-label="Select this request"
			checked={appsel.has(id)}
			onChange={(e) => {
				const next = new Set(appsel);
				if (e.target.checked) next.add(id);
				else next.delete(id);
				set({ appsel: next });
			}}
		/>
	);
}

/* Approve and reject, drawn exactly where Factor HR draws them.

   On a time correction and on leave they decide: each opens a confirmation
   that says what will be written — approving puts punches on somebody's day,
   or books their leave, and either is pay — and `decide.js` or
   `decideLeave.js` does the writing. On the other queues they still do not
   act, and pressing one says why rather than silently doing nothing.

   Enabled rather than disabled on purpose: a control that reports itself
   disabled never fires, so a screen-reader user would get silence instead of
   the reason. */
const WRITES = {
	attendance: "Approve — writes the missing punches",
	leave: "Approve — submits the leave on the site and books it",
};

function Decide({ r, queue }) {
	const live = Boolean(WRITES[queue]);
	const open = (action) => set({ appdialog: "decide", dlgmsg: "",
		appdecide: { name: r.name, action, note: "", busy: false, queue } });
	const say = (what) => set({ appmsg: `Cannot ${what} ${reqId(r)} from here. ${READ_ONLY}` });
	const ok = live && r.name ? () => open("Approve") : () => say("approve");
	const no = live && r.name ? () => open("Reject") : () => say("reject");
	return (
		<div className="act">
			<div className="yn">
				<button className="ok" title={live ? WRITES[queue] : READ_ONLY}
					aria-label="Approve" onClick={ok}>✓</button>
				<button className="no" title={live ? "Reject" : READ_ONLY}
					aria-label="Reject" onClick={no}>✕</button>
			</div>
			<span className="link" title="Every field on the request, and its decision trail. Not built.">
				View Details
			</span>
		</div>
	);
}

/* What the employee is actually asking for. Factor HR carries this as its own
   field — "Overtime marking" in the 24 Aug screenshot — and until the doctype
   has one it is inferred from which punch is missing. Inference is shown as
   inference: the label says "inferred" rather than pretending to be the field. */
function correctionFor(r) {
	if (r.correction_for) return [r.correction_for, null];
	const inferred = <span className="muted"> (inferred)</span>;
	if (r.requested_in && r.requested_out) return ["Both punches", inferred];
	if (r.requested_out) return ["Missed punch-out", inferred];
	if (r.requested_in) return ["Missed punch-in", inferred];
	return ["Not stated", null];
}

/* The day's punches on record, for a time-correction card — see
   api/cardpunches.js. undefined while asking, null when the site would not
   say. A Refresh asks again, keeping what the card shows until the answer. */
function useRecord(employee, day) {
	const v = useSyncExternalStore(onForgetCardPunches, cardPunchesVersion);
	const key = `${employee}|${day}`;
	const [got, setGot] = useState({ key: "", rows: undefined });
	useEffect(() => {
		let live = true;
		if (!employee || !day) { setGot({ key, rows: null }); return undefined; }
		punchesAround(employee, day).then((rows) => { if (live) setGot({ key, rows }); });
		return () => { live = false; };
	}, [employee, day, key, v]);
	return got.key === key ? got.rows : undefined;
}

/* What the line under Planned | Attended says about the record. */
function recordSaid(rows, rec, at) {
	if (rows === undefined) return "reading…";
	if (rows === null) return "could not be read";
	if (!rec.inAt && !rec.outAt) return "no punches";
	return `IN ${rec.inAt ? at(rec.inAt) : "—"} · OUT ${rec.outAt ? at(rec.outAt) : "—"}`;
}

function AttRow({ r, kind }) {
	const s = useApp();
	const e = s.byName[r.employee] || {};
	const shift = e.default_shift || null;
	const day = String(r.attendance_date || "").slice(0, 10);
	/* The shift's own window, where its Shift Type has times: the Planned
	   column, and which day a night shift's morning leaving belongs to. */
	useEffect(() => { void loadShiftWindows(); }, []);
	const win = (shift && (s.shiftWindows || {})[shift]) || null;
	const plannedIn = (win && hhmm(win.start_time)) || "—";
	const plannedOut = (win && hhmm(win.end_time)) || "—";
	/* Attended: the time the correction asks for, bold; where it leaves a side
	   alone, the punch already on record, plain (IT, 4 December 2026). Working
	   is measured over the two together, as approving would leave the day. */
	const rows = useRecord(r.employee, day);
	const rec = onRecord(rows, day, () => win);
	const askIn = punchTime(day, r.requested_in);
	const askOut = punchTime(day, r.requested_out);
	const worked = spanOf(askIn || rec.inAt, askOut || rec.outAt);
	// A leaving the next morning — a night shift's — says so rather than reading as dawn.
	const at = (t) => clock(t) + (String(t).slice(0, 10) > day ? " +1" : "");
	const attended = (ask, have) => (ask
		? <span className="att" title="Asked for in this correction">{at(ask)}</span>
		: have
			? <span className="rec" title="Already on record for the day">{at(have)}</span>
			: <span className="att">—</span>);
	const [what, tail] = correctionFor(r);

	return (
		<>
			<ReqHead r={r} kind={kind || "Time Correction"} />
			<div className="reqx">
				<Pick r={r} />
				<div className="day">
					<b>{dmy(r.attendance_date)}</b>
					<span>{dayOf(r.attendance_date || "")}</span>
					<span className="applied">Applied On : {dmy(r.applied_on || r.creation)}</span>
				</div>
				<div>
					<div className="pa">
						<span className="h" />
						<span className="h">Planned</span>
						<span className="h">Attended</span>
						<span className="lab">In</span>
						<span>{plannedIn}</span>
						{attended(askIn, rec.inAt)}
						<span className="lab">Out</span>
						<span>{plannedOut}</span>
						{attended(askOut, rec.outAt)}
					</div>
					<div className="onrec">On record: {recordSaid(rows, rec, at)}</div>
					<div className="shift">
						{r.company || e.company || ""}
						{shift ? "-" + shift : <span className="muted"> — no shift set</span>}
					</div>
				</div>
				<div className="hrs">
					Working: <b>{worked || "—"}</b>
					<br />
					Overtime: <b className="muted">—</b>
					<br />
					<span className="link" title="The day's Employee Checkin rows, raw. Loaded for today only.">
						Time Log
					</span>
				</div>
				<div className="ask">
					Correction for: <b>{what}</b>
					{tail}
					<br />
					Hours: <b>{r.overtime_hours || "—"}</b>
					<br />
					Reason: <b>{r.reason || "—"}</b>
					<br />
					Remarks: {r.remarks ? r.remarks : <span className="muted">—</span>}
				</div>
				<Decide r={r} queue="attendance" />
			</div>
		</>
	);
}

/* The site's balance for this card's leave, read when the card is drawn —
   see api/cardbalance.js for why the application's own field is not used.
   undefined while asking, null when the site would not say. */
function useBalance(r) {
	const type = balanceType(r.leave_type);
	const day = String(r.from_date || "").slice(0, 10);
	const [n, setN] = useState(undefined);
	useEffect(() => {
		let live = true;
		setN(undefined);
		if (!r.employee || !type || !day) { setN(null); return undefined; }
		balanceOn(r.employee, type, day).then((v) => { if (live) setN(v); });
		return () => { live = false; };
	}, [r.employee, type, day]);
	return n;
}

function LeaveRow({ r, kind, viewOnly }) {
	const s = useApp();
	const half = r.half_day ? " · half day" + (r.half_day_date ? " " + dmy(r.half_day_date) : "") : "";
	const approver = r.leave_approver_name || r.leave_approver;
	const bal = useBalance(r);

	return (
		<>
			<ReqHead r={r} kind={kind || "Leave Request"} />
			<div className="reqx">
				{viewOnly ? <span /> : <Pick r={r} />}
				<div className="day">
					<b>{dmy(r.from_date)}</b>
					<span>to {dmy(r.to_date)}</span>
					<span className="applied">Applied On : {dmy(r.posting_date || r.creation)}</span>
				</div>
				<div>
					<div className="pa">
						<span className="h" />
						<span className="h">Days</span>
						<span className="h">Balance</span>
						<span className="lab">Leave</span>
						<span className="att">{r.total_leave_days == null ? "—" : r.total_leave_days}</span>
						<span title={r.leave_type === LWP ? "Casual Leave left" : undefined}>
							{bal === undefined ? "…" : bal === null ? "—" : r.leave_type === LEAVE_TYPE_NAME ? `${bal} CL` : bal}
						</span>
					</div>
					<div className="shift">{r.company || s.byName[r.employee]?.company || ""}</div>
				</div>
				<div className="hrs">
					Type: <b>{(r.leave_type || "—") + half}</b>
					<br />
					Approver: <b>{viewOnly ? OFFICE_DECIDERS[0] : approver || "not set"}</b>
				</div>
				<div className="ask">
					Reason: <b>{r.description || "—"}</b>
					<br />
					Remarks: <span className="muted">—</span>
				</div>
				{viewOnly
					? <div className="act"><span className="pill off">Waiting for HR</span></div>
					: <Decide r={r} queue="leave" />}
			</div>
		</>
	);
}

/* A queue with rows but no renderer of its own. None of the five unbuilt ones
   can produce rows today, but a queue that silently renders nothing when data
   finally arrives is the failure that goes unnoticed longest. */
function PlainRow({ r, kind }) {
	return (
		<>
			<ReqHead r={r} kind={kind || "Request"} />
			<div className="reqx">
				<Pick r={r} />
				<div className="day">
					<b>{String(r.creation || "").slice(0, 10)}</b>
				</div>
				<div className="ask">{r.name || ""}</div>
				<div />
				<div />
				<Decide r={r} />
			</div>
		</>
	);
}

/** Which card a queue draws. Dispatching on the tab rather than carrying a
    renderer in the data keeps `src/data/approvals.ts` free of JSX — it is a
    field list somebody argues about, not a component. */
export default function RequestRow({ r, t, viewOnly }) {
	if (t.k === "leave") return <LeaveRow r={r} kind={t.kind} viewOnly={viewOnly} />;
	if (t.k === "attendance") return <AttRow r={r} kind={t.kind} />;
	return <PlainRow r={r} kind={t.kind} />;
}
