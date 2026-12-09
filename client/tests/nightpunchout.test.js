import { describe, expect, it } from "vitest";
import { editPlan, ownPunches, supersededBy } from "@/lib/punchedit";

/* ---------------------------------------------------------------------------
   A night shift's punch-out (HR, 9 December 2026).

   Production8hrshift2, 20:30–04:30. 3 Dec: in 20:36, out missing; 4 Dec: in
   20:29, out missing. Saving 3 Dec's out (04:30 on 4 Dec) set aside every
   OUT on the calendar date 3 Dec — including 04:31 on the morning of 3 Dec,
   which is 2 Dec's leaving. Then saving 4 Dec set aside the out just written
   for 3 Dec. "When I change a punch-out, the other punch-outs change."
   --------------------------------------------------------------------------- */

const D3 = "2026-12-03";
const D4 = "2026-12-04";
const punches = [
	{ name: "prev-out", time: D3 + " 04:31:00", log_type: "OUT" },   // 2 Dec's leaving
	{ name: "in3", time: D3 + " 20:36:00", log_type: "IN" },
	{ name: "in4", time: D4 + " 20:29:00", log_type: "IN" },
];

describe("a night shift's own punches", () => {
	it("are the evening of the day and the next morning, never the morning before", () => {
		expect(ownPunches(D3, punches, "20:36", true).map((c) => c.name)).toEqual(["in3"]);
		const after = [...punches, { name: "out3", time: D4 + " 04:30:00", log_type: "OUT" }];
		expect(ownPunches(D3, after, "20:36", true).map((c) => c.name)).toEqual(["in3", "out3"]);
		expect(ownPunches(D4, after, "20:29", true).map((c) => c.name)).toEqual(["in4"]);
	});

	it("keep a 24-hour shift's morning arrival on its own day", () => {
		const rows = [{ name: "a", time: D3 + " 09:00:00", log_type: "IN" }];
		expect(ownPunches(D3, rows, "09:00", true).map((c) => c.name)).toEqual(["a"]);
	});

	it("are the calendar date for a day shift, as before", () => {
		expect(ownPunches(D3, punches, "20:36", false).map((c) => c.name)).toEqual(["prev-out", "in3"]);
	});
});

describe("saving a night shift's punch-out", () => {
	it("writes the out on the next morning and leaves the night before's leaving alone", () => {
		const p = editPlan(D3, punches, { in: "20:36", out: "04:30", outDay: D4, night: true });
		expect(p).toMatchObject({ ok: true, overnight: true, night: true, requestedOut: D4 + " 04:30:00" });
		expect(p.add).toEqual([{ log_type: "OUT", time: D4 + " 04:30:00" }]);
		expect(p.skip).toEqual([]);
	});

	it("then saving the next day does not take the out just written for the day before", () => {
		const after = [...punches, { name: "out3", time: D4 + " 04:30:00", log_type: "OUT" }];
		const p = editPlan(D4, after, { in: "20:29", out: "04:30", outDay: "2026-12-05", night: true });
		expect(p.ok).toBe(true);
		expect(p.skip.map((c) => c.name)).not.toContain("out3");
		expect(p.skip).toEqual([]);
	});

	it("a leaving punched as IN on the morning is left alone too", () => {
		const rows = [{ name: "prev-leave-in", time: D3 + " 04:40:00", log_type: "IN" }, punches[1]];
		const p = editPlan(D3, rows, { in: "20:30", out: "04:30", outDay: D4, night: true });
		expect(p.skip.map((c) => c.name)).not.toContain("prev-leave-in");
	});

	it("a later machine out on the next morning is the one replaced", () => {
		const rows = [...punches, { name: "late", time: D4 + " 05:10:00", log_type: "OUT" }];
		const p = editPlan(D3, rows, { in: "20:36", out: "04:30", outDay: D4, night: true });
		expect(p.skip.map((c) => c.name)).toEqual(["late"]);
	});

	it("approving reads the same: only the day's own punches go to supersededBy", () => {
		const own = ownPunches(D3, punches, D3 + " 20:36:00", true);
		expect(supersededBy(own, D3 + " 20:36:00", D4 + " 04:30:00")).toEqual([]);
		// Without it, the night before's leaving was set aside — the bug.
		expect(supersededBy(punches.filter((c) => c.time.startsWith(D3)), D3 + " 20:36:00", D4 + " 04:30:00")
			.map((c) => c.name)).toEqual(["prev-out"]);
	});
});
