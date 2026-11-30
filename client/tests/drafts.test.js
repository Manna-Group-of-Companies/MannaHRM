import { beforeEach, describe, expect, it } from "vitest";

import { blankDrafts, draftPatch, pickDrafts, readDrafts, resetDraftOwner, startDrafts, writeDrafts } from "@/lib/drafts";
import { NEW_EMP_BLANK } from "@/lib/newemp";

/* 30 November 2026, asked for by HR: a session that ended in the middle of
   Create Employee lost everything typed into it. */

const typed = (f) => ({ ...NEW_EMP_BLANK(), step: 1, f: { ...NEW_EMP_BLANK().f, ...f } });

function memoryStorage() {
	const m = new Map();
	return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

function fakeStore(state) {
	let s = state;
	const subs = new Set();
	return {
		getState: () => s,
		set: (p) => { s = { ...s, ...p }; for (const fn of subs) fn(); },
		subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
	};
}

const EMPTY = { newemp: NEW_EMP_BLANK(), profedit: false, profdraft: {}, profFor: "", rev: { open: false, by: {}, msg: "" } };

beforeEach(() => {
	resetDraftOwner();
	window.sessionStorage.clear();
});

describe("what is kept", () => {
	it("keeps a half-typed new employee, and never the app password", () => {
		const kept = pickDrafts({ ...EMPTY, newemp: typed({ first_name: "Anu", app_password: "secret12" }) });
		expect(kept.newemp.f.first_name).toBe("Anu");
		expect(kept.newemp.step).toBe(1);
		expect("app_password" in kept.newemp.f).toBe(false);
	});

	it("keeps nothing for an untouched form or one already created", () => {
		expect(pickDrafts(EMPTY)).toBeNull();
		expect(pickDrafts({ ...EMPTY, newemp: { ...typed({ first_name: "Anu" }), done: { name: "HR-EMP-1" } } })).toBeNull();
	});

	it("keeps a profile edit with the record it is on", () => {
		const kept = pickDrafts({ ...EMPTY, profedit: true, profFor: "HR-EMP-7", profdraft: { cell_number: "98" } });
		expect(kept.prof).toEqual({ profFor: "HR-EMP-7", profdraft: { cell_number: "98" } });
	});

	it("gives a draft back as a form that is not mid-save", () => {
		const p = draftPatch(pickDrafts({ ...EMPTY, newemp: { ...typed({ first_name: "Anu" }), busy: "creating", err: "x" } }), EMPTY);
		expect(p.newemp).toMatchObject({ step: 1, busy: "", err: "", done: null });
		expect(p.newemp.f.first_name).toBe("Anu");
	});
});

describe("across a sign-out", () => {
	it("survives a reload: written to this tab's storage and read back for the same login", () => {
		const st = memoryStorage();
		writeDrafts("hr@manna.in", { newemp: { step: 2, f: { first_name: "Anu" } } }, st);
		expect(readDrafts("hr@manna.in", st).newemp.f.first_name).toBe("Anu");
		expect(readDrafts("other@manna.in", st)).toBeNull();
	});

	it("is written as it is typed and given back after a reload", () => {
		const a = fakeStore(EMPTY);
		const stop = startDrafts("hr@manna.in", a);
		a.set({ newemp: typed({ first_name: "Anu" }) });
		stop();

		resetDraftOwner(); // a reload: memory gone, the tab's storage kept
		const b = fakeStore(EMPTY);
		startDrafts("hr@manna.in", b)();
		expect(b.getState().newemp.f.first_name).toBe("Anu");
		expect(b.getState().newemp.step).toBe(1);
	});

	it("is never shown to a different login on the same tab", () => {
		const a = fakeStore(EMPTY);
		startDrafts("hr@manna.in", a);
		a.set({ newemp: typed({ first_name: "Anu" }), profedit: true, profFor: "HR-EMP-7", profdraft: { cell_number: "98" } });
		startDrafts("someone@manna.in", a)();
		expect(a.getState().newemp.f.first_name).toBeUndefined();
		expect(a.getState().profdraft).toEqual({});
	});

	it("the same login signing in again keeps what is in memory, which is newest", () => {
		const a = fakeStore(EMPTY);
		startDrafts("hr@manna.in", a)();
		a.set({ newemp: typed({ first_name: "Newest" }) });
		startDrafts("hr@manna.in", a)();
		expect(a.getState().newemp.f.first_name).toBe("Newest");
	});

	it("empties every draft for a different login", () => {
		const p = blankDrafts({ rev: { open: true, by: { E1: {} }, msg: "m" } });
		expect(p).toMatchObject({ profedit: false, profdraft: {}, profFor: "", rev: { open: false, by: {}, msg: "m" } });
		expect(p.newemp).toEqual(NEW_EMP_BLANK());
	});
});
