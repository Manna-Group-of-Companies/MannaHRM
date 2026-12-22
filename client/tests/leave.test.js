import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { MONTHLY_LEAVE } from "@/data/leave";

/* The calendar marks the day the monthly leave arrives off a copy of the rule.
   The site's policy is manna_hr/leavepolicy.py; if the two drift, the calendar
   promises a leave on the 1st that the site never gives. */
const py = fs.readFileSync(path.resolve(__dirname, "../../manna_hr/leavepolicy.py"), "utf8");

describe("the monthly leave the calendar draws", () => {
	it("is_the_same_leave_type_the_site_policy_grants", () => {
		expect(py).toContain(`LEAVE_TYPE_NAME = "${MONTHLY_LEAVE.type}"`);
	});

	it("is_the_same_number_a_year_so_the_same_one_a_month", () => {
		expect(py).toContain(`ANNUAL_ALLOCATION = ${MONTHLY_LEAVE.annual}`);
		expect(py).toContain('"earned_leave_frequency": "Monthly"');
	});
});

import {
	LEAVE_TYPE, POLICY_TITLE, assignmentFor, earnFrom, typeDiffers,
} from "@/lib/monthlyleave";

/** `"key": value,` out of the Python LEAVE_TYPE dict, comments ignored. */
function pyLeaveType() {
	const body = py.slice(py.indexOf("LEAVE_TYPE = {"), py.indexOf("}", py.indexOf("LEAVE_TYPE = {")));
	const out = {};
	for (const m of body.matchAll(/^\s*"(\w+)":\s*(.+?),\s*$/gm)) {
		const v = m[2].trim();
		out[m[1]] = v === "LEAVE_TYPE_NAME" ? "Casual Leave" : v.startsWith('"') ? v.slice(1, -1) : Number(v);
	}
	return out;
}

describe("the button gives the same leave the tool does", () => {
	it("every_leave_type_field_matches_leavepolicy_py", () => {
		expect(LEAVE_TYPE).toEqual(pyLeaveType());
	});

	it("the_policy_title_matches_so_the_button_and_the_tool_find_the_same_policy", () => {
		expect(py).toContain(`POLICY_TITLE = "${POLICY_TITLE}"`);
	});

	it("a_mid_year_assignment_starts_this_month_not_january", () => {
		expect(earnFrom("2026-09-24", "2019-08-01")).toBe("2026-09-01");
	});

	it("somebody_who_joins_later_starts_the_month_they_join", () => {
		expect(earnFrom("2026-09-24", "2026-11-15")).toBe("2026-11-01");
	});

	it("an_assignment_made_on_new_years_day_carries_last_years_balance", () => {
		const a = assignmentFor({ name: "E1", date_of_joining: "2019-01-01" }, "POL", "2027-01-01");
		expect(a).toMatchObject({ effective_from: "2027-01-01", effective_to: "2027-12-31", carry_forward: 1 });
	});

	it("a_mid_year_assignment_has_nothing_to_carry", () => {
		const a = assignmentFor({ name: "E1" }, "POL", "2026-09-24");
		expect(a).toMatchObject({ effective_from: "2026-09-01", effective_to: "2026-12-31", carry_forward: 0 });
	});

	it("a_site_type_that_already_matches_needs_nothing_written", () => {
		expect(typeDiffers({ ...LEAVE_TYPE, max_leaves_allowed: null })).toEqual({});
	});
});

import { monthCarry } from "@/lib/monthlyleave";

describe("monthCarry — the carry off the site's ledger", () => {
	const L = [
		{ leaves: 1, from_date: "2026-07-01", transaction_type: "Leave Allocation" },
		{ leaves: 1, from_date: "2026-08-01", transaction_type: "Leave Allocation" },
		{ leaves: -0.5, from_date: "2026-08-20", transaction_type: "Leave Application" },
	];

	it("nothing_on_the_ledger_is_null_not_a_row_of_zeros", () => {
		expect(monthCarry([], "2026-08")).toBeNull();
	});

	it("an_unused_month_carries_its_leave_into_the_next", () => {
		expect(monthCarry(L, "2026-07")).toMatchObject({ brought: 0, earned: 1, taken: 0, carried: 1 });
		expect(monthCarry(L, "2026-08").brought).toBe(1);
	});

	it("a_half_day_taken_leaves_half_to_carry", () => {
		expect(monthCarry(L, "2026-08")).toMatchObject({ brought: 1, earned: 1, taken: 0.5, carried: 1.5 });
	});

	it("an_expiry_at_the_year_end_is_counted_not_hidden", () => {
		const y = [...L, { leaves: -1.5, from_date: "2026-12-31", transaction_type: "Leave Allocation" }];
		expect(monthCarry(y, "2026-12")).toMatchObject({ other: -1.5, carried: 0 });
	});
});

import { leavePolicy, perMonthProblem, policyTitle } from "@/lib/monthlyleave";
import { employeeDoc, leaveProblems, problemsOf } from "@/lib/newemp";

describe("leaves a month, asked when an employee is added", () => {
	it("one_a_month_finds_the_policy_already_on_the_site", () => {
		expect(policyTitle(1)).toBe(POLICY_TITLE);
		expect(policyTitle("1")).toBe(POLICY_TITLE);
	});

	it("the_title_is_built_the_way_leavepolicy_py_builds_it", () => {
		expect(py).toContain('"Manna {0} — {1} a month"');
		expect(policyTitle(1.5)).toBe("Manna Casual Leave — 1.5 a month");
	});

	it("two_a_month_is_twenty_four_a_year", () => {
		expect(leavePolicy(2).leave_policy_details[0].annual_allocation).toBe(24);
	});

	it("the_ceiling_matches_leavepolicy_py", () => {
		expect(py).toContain("MAX_PER_MONTH = 5");
		expect(perMonthProblem(5)).toBeNull();
		expect(perMonthProblem(6)).toMatch(/72 a year/);
	});

	it("zero_is_an_answer_and_a_quarter_day_is_not", () => {
		expect(perMonthProblem(0)).toBeNull();
		expect(perMonthProblem("1.25")).toMatch(/half days/);
		expect(perMonthProblem(-1)).toMatch(/negative/);
	});

	it("the_answer_is_never_sent_to_employee_which_has_no_field_for_it", () => {
		/* The number itself is not; what it says about the person — ticked for
		   Casual Leave — is, as of 25 November 2026. */
		expect(employeeDoc({ first_name: "A", leaves_a_month: "2" })).toEqual({ first_name: "A", custom_casual_leave: 1 });
	});

	it("an_empty_answer_is_neither_a_gap_nor_a_mistake_because_both_leave_fields_are_optional", () => {
		expect(leaveProblems({})).toEqual([]);
		expect(problemsOf({}, []).gaps).not.toContain("Leaves A Month");
		expect(problemsOf({}, []).gaps).not.toContain("Leave Type");
	});

	it("a_wrong_answer_stops_create", () => {
		expect(problemsOf({ leaves_a_month: "12" }, []).bad.join(" ")).toMatch(/check the number/);
	});
});

import { isMonthly, notMonthly } from "@/lib/monthlyleave";
import { NEW_EMP_BLANK, isBlank } from "@/lib/newemp";

describe("the leave type asked beside leaves a month", () => {
	const SICK_YEARLY = { name: "Sick Leave", is_earned_leave: 0, earned_leave_frequency: "" };
	const SICK_MONTHLY = { name: "Sick Leave", is_earned_leave: 1, earned_leave_frequency: "Monthly" };

	it("a_new_form_starts_on_casual_leave_and_still_counts_as_untouched", () => {
		expect(NEW_EMP_BLANK().f.leave_type).toBe("Casual Leave");
		expect(isBlank(NEW_EMP_BLANK().f)).toBe(true);
	});

	it("a_new_form_gives_one_casual_leave_a_month_unless_hr_changes_it", () => {
		const f = NEW_EMP_BLANK().f;
		expect(f.leave_type).toBe("Casual Leave");
		expect(f.leaves_a_month).toBe("1");
		/* Untouched, the person is ticked for Casual Leave as they are made. */
		expect(employeeDoc({ ...f, first_name: "A" })).toEqual({ first_name: "A", status: "Active", custom_casual_leave: 1 });
		expect(problemsOf({ ...f, first_name: "A" }, [], []).bad).toEqual([]);
	});

	it("a_new_form_has_the_casual_leave_box_ticked_and_unticking_it_needs_zero_leave", () => {
		const f = { ...NEW_EMP_BLANK().f, first_name: "A" };
		expect(f.custom_casual_leave).toBe(1);
		expect(employeeDoc(f).custom_casual_leave).toBe(1);
		const off = { ...f, custom_casual_leave: "" };
		expect(employeeDoc(off)).not.toHaveProperty("custom_casual_leave");
		expect(leaveProblems(off, []).join(" ")).toMatch(/not ticked/);
		expect(leaveProblems({ ...off, leaves_a_month: "0" }, [])).toEqual([]);
	});

	it("hr_typing_zero_leaves_a_month_still_gives_no_leave", () => {
		const f = { ...NEW_EMP_BLANK().f, first_name: "A", leaves_a_month: "0", custom_casual_leave: "" };
		expect(employeeDoc(f)).not.toHaveProperty("custom_casual_leave");
		expect(isBlank({ ...NEW_EMP_BLANK().f, leaves_a_month: "0" })).toBe(false);
	});

	it("the_type_is_never_sent_to_employee_either", () => {
		expect(employeeDoc({ first_name: "A", leave_type: "Sick Leave" })).toEqual({ first_name: "A" });
	});

	it("each_type_and_rate_has_its_own_policy", () => {
		expect(policyTitle(1, "Sick Leave")).toBe("Manna Sick Leave — 1 a month");
		expect(leavePolicy(2, "Sick Leave").leave_policy_details[0]).toEqual({ leave_type: "Sick Leave", annual_allocation: 24 });
	});

	it("casual_leave_can_always_be_given_by_the_month_because_giving_it_makes_it_monthly", () => {
		expect(notMonthly("Casual Leave", [{ name: "Casual Leave", is_earned_leave: 0 }])).toBeNull();
	});

	it("a_type_the_site_does_not_earn_monthly_stops_create", () => {
		expect(notMonthly("Sick Leave", [SICK_YEARLY])).toMatch(/not earned monthly/);
		expect(problemsOf({ leave_type: "Sick Leave", leaves_a_month: "1" }, [], [SICK_YEARLY]).bad.join(" "))
			.toMatch(/not earned monthly/);
	});

	it("a_type_the_site_earns_monthly_goes_through", () => {
		expect(isMonthly(SICK_MONTHLY)).toBe(true);
		expect(leaveProblems({ leave_type: "Sick Leave", leaves_a_month: "1" }, [SICK_MONTHLY])).toEqual([]);
	});

	it("zero_of_a_type_that_is_not_monthly_writes_nothing_so_is_not_a_problem", () => {
		expect(leaveProblems({ leave_type: "Sick Leave", leaves_a_month: "0" }, [SICK_YEARLY])).toEqual([]);
	});

	it("a_type_whose_row_did_not_say_is_left_to_the_write_to_check", () => {
		expect(notMonthly("Sick Leave", [{ name: "Sick Leave" }])).toBeNull();
	});
});

import {
	CASUAL_LEAVE_FIELD, DESIGNATION_WORDS, OFFICE_DESIGNATIONS, OFFICE_FIELD, isOffice, casualLeaveGroup, casualLeaveRefusal, getsCasualLeave,
} from "@/lib/monthlyleave";
import { leaveProblems as wizardLeaveProblems } from "@/lib/newemp";

/* 25 November 2026: whoever is ticked for Casual Leave gets it — Factor HR's
   77, office and floor. The site refuses the rest (manna_hr/casualleave.py);
   this copy is what keeps the calendar and the buttons from promising
   otherwise. The designation groups stay for "is this an office job". */
describe("who gets Casual Leave", () => {
	it("the_office_list_is_the_one_leavepolicy_py_holds", () => {
		const body = py.slice(py.indexOf("OFFICE_DESIGNATIONS = frozenset({"), py.indexOf("})", py.indexOf("OFFICE_DESIGNATIONS")));
		const names = [...body.matchAll(/^\s*"([^"]+)",\s*$/gm)].map((m) => m[1]);
		expect(names.length).toBeGreaterThan(0);
		expect([...OFFICE_DESIGNATIONS].sort()).toEqual(names.sort());
	});

	it("the_words_that_make_a_supervisor_or_a_driver_are_leavepolicy_pys", () => {
		for (const [word, group] of DESIGNATION_WORDS) expect(py).toContain(`("${word}", "${group}")`);
	});

	it("the_tick_is_the_field_leavepolicy_py_names", () => {
		expect(py).toContain(`CASUAL_LEAVE_FIELD = "${CASUAL_LEAVE_FIELD}"`);
	});

	it("a_ticked_plant_helper_gets_it_and_an_unticked_manager_does_not", () => {
		expect(casualLeaveRefusal(1, "RAJU")).toBeNull();
		expect(casualLeaveRefusal(0, "ANIL")).toMatch(/^ANIL is not ticked for Casual Leave/);
		expect(getsCasualLeave("1")).toBe(true);
		expect(getsCasualLeave(undefined)).toBe(false);
	});

	it("a_plant_helper_is_not_an_office_job", () => {
		expect(casualLeaveGroup("PLANT HELPER")).toBeNull();
	});

	it("the_office_tag_is_the_same_field_and_the_same_rule_on_both_sides", () => {
		expect(py).toContain(`OFFICE_FIELD = "${OFFICE_FIELD}"`);
		expect(isOffice({ designation: "PLANT HELPER", custom_is_office: 1 })).toBe(true);
		expect(isOffice({ designation: "SHIFT SUPERVISOR", custom_is_office: 1 })).toBe(true);
		expect(isOffice({ designation: "ACCOUNTANT", custom_is_office: 0 })).toBe(true);
		expect(isOffice({ designation: "PLANT HELPER" })).toBe(false);
	});

	it("supervisors_drivers_and_office_staff_do", () => {
		expect(casualLeaveGroup("SHIFT SUPERVISOR")).toBe("Supervisor");
		expect(casualLeaveGroup("Driver")).toBe("Driver");
		expect(casualLeaveGroup(" purchase  manager ")).toBe("Office");
	});

	it("a_foreman_is_not_a_supervisor", () => {
		expect(casualLeaveGroup("PRODUCTION FOREMAN")).toBeNull();
	});

	it("nobody_without_a_designation_is_an_office_job", () => {
		expect(casualLeaveGroup("")).toBeNull();
	});

	it("the_wizard_lets_hr_give_a_plant_helper_casual_leave_and_ticks_them", () => {
		const f = { first_name: "R", designation: "PLANT HELPER", leave_type: "Casual Leave", leaves_a_month: "1" };
		expect(wizardLeaveProblems(f, [])).toEqual([]);
		expect(employeeDoc(f)[CASUAL_LEAVE_FIELD]).toBe(1);
	});

	it("no_casual_leave_typed_leaves_the_record_unticked", () => {
		expect(employeeDoc({ first_name: "R", leaves_a_month: "0" })).not.toHaveProperty(CASUAL_LEAVE_FIELD);
		expect(employeeDoc({ first_name: "R", leave_type: "Sick Leave", leaves_a_month: "1" })).not.toHaveProperty(CASUAL_LEAVE_FIELD);
	});

	it("the_wizard_lets_a_plant_helper_through_with_no_leave", () => {
		expect(wizardLeaveProblems({ designation: "PLANT HELPER", leave_type: "Casual Leave", leaves_a_month: "0" }, [])).toEqual([]);
	});

	it("the_wizard_gives_a_driver_casual_leave", () => {
		expect(wizardLeaveProblems({ designation: "DRIVER", leave_type: "Casual Leave", leaves_a_month: "1" }, [])).toEqual([]);
	});
});
