/* ---------------------------------------------------------------------------
   Half-typed work, kept across a sign-out and a reload (30 November 2026,
   asked for by HR: a session that ended in the middle of Create Employee lost
   everything typed into it).

   The store already outlives a sign-out — the page swaps to the sign-in form
   and back without remounting the app — so signing in again finds the work
   where it was. What it does not outlive is a reload, which is what anybody
   does when a page misbehaves. So the drafts are also written to
   **sessionStorage**: this tab only, gone when the tab closes, never another
   browser or another person's computer. Keyed by login, and only ever given
   back to the same login — a shared office PC must not show one HR person's
   half-hired employee to the next.

   Three drafts, each the only copy of what was typed until its Save lands:
   Create Employee, the Employee Profile edit (with the record it is on), and
   Salary Master's per-person form. **The app password is never kept**: it is
   the one field typed here that is a credential, and it is typed again in a
   second.
   --------------------------------------------------------------------------- */

import { NEW_EMP_BLANK, isBlank } from "@/lib/newemp";

const PREFIX = "mannahr.drafts.";

/** The drafts in `s` worth keeping, or null when there are none. */
export function pickDrafts(s) {
	const out = {};
	const ne = s.newemp || {};
	// A form already created is done with, not a draft.
	if (!ne.done && ne.f && !isBlank(ne.f)) {
		const { app_password: _pw, ...f } = ne.f;
		out.newemp = { step: ne.step || 0, f, extra: ne.extra, from: ne.from, fromName: ne.fromName };
	}
	if (s.profedit && s.profFor && s.profdraft && Object.keys(s.profdraft).length) {
		out.prof = { profFor: s.profFor, profdraft: s.profdraft };
	}
	if (s.rev?.by && Object.keys(s.rev.by).length) {
		out.rev = { open: Boolean(s.rev.open), by: s.rev.by };
	}
	return Object.keys(out).length ? out : null;
}

/** The store patch that puts `kept` back, over `s` as it is now. */
export function draftPatch(kept, s) {
	if (!kept) return {};
	const out = {};
	if (kept.newemp) {
		out.newemp = { ...NEW_EMP_BLANK(), ...kept.newemp, f: { ...NEW_EMP_BLANK().f, ...kept.newemp.f } };
	}
	if (kept.prof) {
		out.profedit = true;
		out.profFor = kept.prof.profFor;
		out.profdraft = kept.prof.profdraft;
	}
	if (kept.rev) out.rev = { ...(s.rev || {}), open: kept.rev.open, by: kept.rev.by };
	return out;
}

/** The store patch that empties every draft — for a different login. */
export function blankDrafts(s) {
	return {
		newemp: NEW_EMP_BLANK(),
		profedit: false, profdraft: {}, profFor: "",
		rev: { ...(s.rev || {}), open: false, by: {} },
	};
}

function storage() {
	try { return window.sessionStorage; } catch { return null; }
}

export function readDrafts(user, st = storage()) {
	if (!user || !st) return null;
	try { return JSON.parse(st.getItem(PREFIX + user) || "null"); } catch { return null; }
}

export function writeDrafts(user, kept, st = storage()) {
	if (!user || !st) return;
	try {
		if (kept) st.setItem(PREFIX + user, JSON.stringify(kept));
		else st.removeItem(PREFIX + user);
	} catch { /* storage full or off: the drafts stay in memory only */ }
}

/* Whose drafts the store holds now, so a different login gets none of them. */
let owner = "";

/** On every sign-in: give `user` back their drafts, and nobody else's.
    Then keep writing them down as they change; returns the stop function. */
export function startDrafts(user, { getState, set, subscribe }) {
	if (!user) return () => {};
	const s = getState();
	if (owner && owner !== user) set(blankDrafts(s));
	// The same login signing in again already has its drafts in memory, and
	// those are newer than anything written down.
	if (owner !== user || !pickDrafts(s)) set(draftPatch(readDrafts(user), getState()));
	owner = user;

	let last = JSON.stringify(pickDrafts(getState()));
	return subscribe(() => {
		const now = JSON.stringify(pickDrafts(getState()));
		if (now === last) return;
		last = now;
		writeDrafts(user, now === "null" ? null : JSON.parse(now));
	});
}

/** For tests: forget whose drafts are in memory. */
export const resetDraftOwner = () => { owner = ""; };
