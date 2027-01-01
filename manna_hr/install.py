"""What `bench install-app manna_hr` does.

Idempotent throughout — `after_install` also runs on a restore, and a migration
between benches will run it again. Nothing here may assume it is the first time.
"""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

from manna_hr.notifications import ensure_notifications
from manna_hr.workflow import ensure_workflow

CUSTOM_FIELDS = {
	"Employee": [
		{
			# Ticked on a record the bridge made for somebody who punched and was
			# on no record (bridge/mannabridge/autoenrol.py, 3 Oct 2026): gender
			# and date of birth are placeholders until HR corrects them and
			# clears this. Shown on the record's first page, where it is read.
			"fieldname": "custom_needs_details",
			"label": "Needs details",
			"fieldtype": "Check",
			"insert_after": "status",
			"in_standard_filter": 1,
			"description": "Created automatically from a fingerprint punch. Gender and date of birth are placeholders — correct them, then clear this.",
		},
		{
			"fieldname": "custom_hr_section",
			"label": "Attendance Rules",
			"fieldtype": "Section Break",
			"insert_after": "attendance_device_id",
			"collapsible": 1,
		},
		{
			# Chosen on Create Employee (16 Sep 2026). Recorded, not enforced:
			# refusing a punch that did arrive is the expensive mistake
			# (CLAUDE.md §4), so a machine punch from a "Mobile App" person is
			# still stored.
			"fieldname": "custom_punch_method",
			"label": "Punch Method",
			"fieldtype": "Select",
			"options": "\nFingerprint Machine\nMobile App\nBoth",
			"insert_after": "custom_hr_section",
			"in_standard_filter": 1,
			"description": "How this person punches in: the fingerprint machine, the phone app, or both.",
		},
		{
			# The Manna HR app's own login, for somebody whose `user_id` is their
			# own login into other systems (HR, 28 Nov 2026). That login keeps its
			# email and password; this one signs in with the Emp Code and the date
			# of birth, and holds the Employee role alone, so a birthday opens the
			# person's punches and nothing else. appaccess.phone_punch.
			"fieldname": "custom_app_login",
			"label": "App Login",
			"fieldtype": "Link",
			"options": "User",
			"insert_after": "custom_punch_method",
			"read_only": 1,
			"unique": 1,
			"description": "The Manna HR app's own login: Emp Code and date of birth. Their User ID login is not changed.",
		},
		{
			"fieldname": "custom_work_location",
			"label": "Work Location",
			"fieldtype": "Link",
			"options": "Work Location",
			"insert_after": "custom_app_login",
			"description": "Where this person is expected to punch from. Blank means their punches are never measured.",
		},
		{
			"fieldname": "custom_allow_remote_punch",
			"label": "May Punch From Anywhere",
			"fieldtype": "Check",
			"insert_after": "custom_work_location",
			"description": "Field staff, drivers and reps. The coordinate is still recorded — it just does not refuse.",
		},
		{
			# Asked for by HR (9 Nov 2026): tick somebody as a manager when they
			# are created, and Create Employee's Reporting Manager offers only the
			# tagged managers of the new person's company. A list, not a rule —
			# hrms's reports_to still takes anybody.
			"fieldname": "custom_is_manager",
			"label": "Manager",
			"fieldtype": "Check",
			"insert_after": "custom_allow_remote_punch",
			"in_standard_filter": 1,
			"description": "Somebody others report to. Offered as Reporting Manager to new people in the same company.",
		},
		{
			# Asked for by HR (22 Dec 2026): everybody tagged is an office
			# employee, whatever their designation says. It adds to the office
			# designations and never takes anybody out of them;
			# leavepolicy.OFFICE_FIELD.
			"fieldname": "custom_is_office",
			"label": "Office",
			"fieldtype": "Check",
			"insert_after": "custom_is_manager",
			"in_standard_filter": 1,
			"description": "An office employee, whatever their designation.",
		},
		{
			# Asked for by HR (1 Jan 2027): who works at the head office, whichever
			# company they are employed by. A label and a filter. It is not the
			# Office tag above and decides nothing that one does — not who approves
			# a correction or leave, and not who is an office employee.
			"fieldname": "custom_is_head_office",
			"label": "Head Office",
			"fieldtype": "Check",
			"insert_after": "custom_is_office",
			"in_standard_filter": 1,
			"description": "Works at the head office, whichever company employs them.",
		},
		{
			# Who gets Casual Leave (25 Nov 2026, for the move off Factor HR):
			# ticked for the 77 Factor HR gives it to, and by HR for anybody
			# after. The site refuses Casual Leave to anybody not ticked
			# (manna_hr/casualleave.py); leavepolicy.CASUAL_LEAVE_FIELD.
			"fieldname": "custom_casual_leave",
			"label": "Casual Leave",
			"fieldtype": "Check",
			"insert_after": "custom_is_head_office",
			"in_standard_filter": 1,
			"description": "Earns one Casual Leave a month, carried forward. Untick and the site refuses them any more Casual Leave.",
		},
		{
			"fieldname": "custom_factor_hr_id",
			"label": "Factor HR ID",
			"fieldtype": "Data",
			"insert_after": "custom_casual_leave",
			"unique": 1,
			"read_only": 1,
			"description": "The id this person had in Factor HR. Kept for reconciliation during changeover.",
		},
		{
			"fieldname": "custom_personal_section",
			"label": "Personal Details",
			"fieldtype": "Section Break",
			"insert_after": "custom_factor_hr_id",
			"collapsible": 1,
		},
		# The seven below were read off Factor HR's export on 25 Aug 2026 and
		# added to the live site by hand. They were never in this file, and that
		# was a live fault rather than untidiness: `custom_pan_no` is read by
		# `loadOnBoard`, written by Document Entry and merged into letters by
		# `employee_letter.py`, so a fresh site or a staging site got a dashboard
		# that silently showed blanks. Declared here, they now install anywhere.
		{
			"fieldname": "custom_nationality",
			"label": "Nationality",
			"fieldtype": "Data",
			"insert_after": "custom_personal_section",
		},
		{
			"fieldname": "custom_father_name",
			"label": "Father's Name",
			"fieldtype": "Data",
			"insert_after": "custom_nationality",
		},
		{
			"fieldname": "custom_mother_name",
			"label": "Mother's Name",
			"fieldtype": "Data",
			"insert_after": "custom_father_name",
		},
		{
			"fieldname": "custom_spouse_name",
			"label": "Spouse's Name",
			"fieldtype": "Data",
			"insert_after": "custom_mother_name",
		},
		{
			"fieldname": "custom_column_break_personal",
			"fieldtype": "Column Break",
			"insert_after": "custom_spouse_name",
		},
		{
			"fieldname": "custom_religion",
			"label": "Religion",
			"fieldtype": "Data",
			"insert_after": "custom_column_break_personal",
		},
		{
			"fieldname": "custom_pan_no",
			"label": "PAN",
			"fieldtype": "Data",
			"insert_after": "custom_religion",
			"description": "Read by the letter merge as {PanNo}. Not validated here \u2014 a wrong PAN is a correction, and refusing to save the rest of somebody's record over one is not.",
		},
		{
			"fieldname": "custom_confirmation_date",
			"label": "Confirmation Date",
			"fieldtype": "Date",
			"insert_after": "custom_pan_no",
			"description": "End of probation. Distinct from date of joining, and the date several of Factor HR's seventeen templates actually print.",
		},
		{
			"fieldname": "custom_statutory_section",
			"label": "Statutory & Insurance",
			"fieldtype": "Section Break",
			"insert_after": "custom_confirmation_date",
			"collapsible": 1,
		},
		# The four raised on 19 September 2026: Aadhaar had no field of any name
		# (Employee Profile's Identity pane and the Document register both
		# carried it as null with a reason), and UAN / ESIC Number were the two
		# `pf` pane rows the payroll return cannot be filed without — PF Account
		# already existed, these did not. Insurance was a fourth gap the pane
		# never had a row for at all, because ERPNext models insurance as a
		# payroll component rather than as a document somebody carries — see
		# `docs/OPEN_QUESTIONS.md`. None of these four are validated here: a
		# wrong Aadhaar or UAN is a correction, not a reason to refuse the rest
		# of somebody's record (same argument as `custom_pan_no` above).
		{
			"fieldname": "custom_aadhaar_number",
			"label": "Aadhaar Number",
			"fieldtype": "Data",
			"insert_after": "custom_statutory_section",
			"description": "The one identity document a Kerala payroll actually needs. Read by Employee "
				"Profile's Identity pane and by the Document register's National Id row.",
		},
		{
			"fieldname": "custom_uan",
			"label": "UAN",
			"fieldtype": "Data",
			"insert_after": "custom_aadhaar_number",
			"description": "The number that follows somebody between employers. Every EPF return needs it, "
				"and PF Account (`provident_fund_account`) is not a substitute for it.",
		},
		{
			"fieldname": "custom_esic_number",
			"label": "ESIC Number",
			"fieldtype": "Data",
			"insert_after": "custom_uan",
			"description": "ESIC applies below a wage ceiling, so this is empty for most people as a fact "
				"rather than as a gap.",
		},
		{
			"fieldname": "custom_column_break_statutory",
			"fieldtype": "Column Break",
			"insert_after": "custom_esic_number",
		},
		{
			"fieldname": "custom_insurance_card_no",
			"label": "Insurance Card Number",
			"fieldtype": "Data",
			"insert_after": "custom_column_break_statutory",
			"description": "The health insurance card number. Read by the Document register's Insurance "
				"Card row.",
		},
		{
			"fieldname": "custom_insurance_expiry_date",
			"label": "Insurance Expiry Date",
			"fieldtype": "Date",
			"insert_after": "custom_insurance_card_no",
			"description": "Renewal date for the insurance card. The Document register's countdown chip "
				"reads this the way it already reads a passport's `valid_upto`.",
		},
		# The six raised on 20 September 2026, against Employee Profile's own
		# panes read off the live site: each of these is a row that pane already
		# draws as "not on this site". Deliberately not the whole list — three
		# more (Gratuity Start Date, Transfer Date, Pay Structure Applied From
		# Date) are values hrms already computes or stores elsewhere (gratuity
		# from date_of_joining, a transfer on Employee Transfer, a structure's
		# from_date on Salary Structure Assignment), and PF/ESIC Applicable are
		# derived from the salary structure's components rather than a flag on
		# the person — a field here for any of those would give payroll two
		# answers that can drift apart. See client/src/data/profile.js.
		{
			"fieldname": "custom_group_joining_date",
			"label": "Group Joining Date",
			"fieldtype": "Date",
			"insert_after": "date_of_joining",
			"description": "Manna is a group, and service is dated to the group as well as to the company "
				"that employs a person. date_of_joining is one company's; this is not overwritten when "
				"somebody moves between Manna companies.",
		},
		{
			"fieldname": "custom_probation_period_days",
			"label": "Probation Period In Days",
			"fieldtype": "Int",
			"insert_after": "scheduled_confirmation_date",
			"description": "What Expected Confirmation Date would be computed from. Not added on its own — "
				"scheduled_confirmation_date is already on the site, labelled Offer Date here, so a second "
				"date field for the same idea would be the drift this list exists to avoid.",
		},
		{
			"fieldname": "custom_last_working_date",
			"label": "Last Working Date",
			"fieldtype": "Date",
			"insert_after": "relieving_date",
			"description": "Distinct from relieving_date: the date a resignation takes effect versus the "
				"last day somebody was actually at the gate.",
		},
		{
			"fieldname": "custom_emergency_address",
			"label": "Emergency Address",
			"fieldtype": "Small Text",
			"insert_after": "relation",
			"description": "ERPNext holds a name, a relation and a phone number for the emergency contact, "
				"and no address to go with them.",
		},
		{
			"fieldname": "custom_ifsc",
			"label": "IFSC",
			"fieldtype": "Data",
			"insert_after": "bank_ac_no",
			"description": "The bank account and name were already fields; the branch code payroll needs "
				"to pay by NEFT was not.",
		},
		# How much of somebody's net pay goes to the bank and how much is handed
		# over in cash — asked for 9 October 2026 and filled by Salary Setup's
		# salary upload. It is how the net is paid and nothing else: PF, ESI and
		# PT are worked out on the full salary whatever these say. salary_mode
		# (stock) still says Bank or Cash; these only matter when it is a mix.
		{
			"fieldname": "custom_bank_percent",
			"label": "Bank share (%)",
			"fieldtype": "Percent",
			"insert_after": "custom_ifsc",
			"description": "The part of the net pay sent to the bank, as a percentage; the rest is cash. "
				"Leave empty when Bank amount is used instead.",
		},
		{
			"fieldname": "custom_bank_amount",
			"label": "Bank amount (₹ a month)",
			"fieldtype": "Currency",
			"insert_after": "custom_bank_percent",
			"description": "A fixed sum of the net pay sent to the bank each month; what is left of the net "
				"is cash. Used only when Bank share (%) is empty.",
		},
		{
			"fieldname": "custom_driving_licence",
			"label": "Driving Licence",
			"fieldtype": "Data",
			"insert_after": "place_of_issue",
			"description": "Unverified against Factor HR's own Identity section — only the section name has "
				"been seen, not its contents — but low-risk as a plain text field.",
		},
	],
	# hrms ships `Employee Onboarding` and this is **not** a second copy of it.
	# Theirs is a checklist wrapper round a Job Applicant; what the dashboard's
	# Import From Onboarding needs is the candidate's own details, so that
	# pulling somebody can create an `Employee` without retyping a joining date
	# that has already been agreed. Adding a doctype of the same name would
	# break their onboarding outright; these are Custom Fields on theirs.
	#
	# **The `custom_` prefix is Frappe's rule, not a choice.** A field added to
	# a doctype somebody else ships has to carry it, or the next version of that
	# app can collide with it. The dashboard's screens have never known about
	# the prefix and still do not — `loadCandidates` in client/src/api/load.js
	# strips it on the way into the store, so the store keeps this app's
	# vocabulary and the site keeps Frappe's.
	"Employee Onboarding": [
		{
			"fieldname": "custom_candidate_section",
			"label": "Candidate",
			"fieldtype": "Section Break",
			"insert_after": "employee_name",
			"collapsible": 0,
		},
		{
			"fieldname": "custom_salutation",
			"label": "Salutation",
			"fieldtype": "Link",
			"options": "Salutation",
			"insert_after": "custom_candidate_section",
		},
		{
			"fieldname": "custom_first_name",
			"label": "First Name",
			"fieldtype": "Data",
			"insert_after": "custom_salutation",
			# `Employee.employee_name` is derived from the three name parts on
			# validate, so a candidate carrying only a whole name produces an
			# employee whose name has to be split by guesswork. Collected here
			# instead, where somebody knows the answer.
			"description": "Split out, because Employee derives its name from the parts rather than the whole.",
		},
		{
			"fieldname": "custom_last_name",
			"label": "Last Name",
			"fieldtype": "Data",
			"insert_after": "custom_first_name",
		},
		{
			"fieldname": "custom_employee_number",
			"label": "Employee Number",
			"fieldtype": "Data",
			"insert_after": "custom_last_name",
			"description": "The machine code they will punch on. Agreed before they join, not after.",
		},
		{
			"fieldname": "custom_employee_code_series",
			"label": "Employee Code Series",
			"fieldtype": "Data",
			"insert_after": "custom_employee_number",
		},
		{
			"fieldname": "custom_column_break_candidate",
			"fieldtype": "Column Break",
			"insert_after": "custom_employee_code_series",
		},
		{
			"fieldname": "custom_date_of_birth",
			"label": "Date Of Birth",
			"fieldtype": "Date",
			"insert_after": "custom_column_break_candidate",
		},
		{
			"fieldname": "custom_cell_number",
			"label": "Mobile",
			"fieldtype": "Data",
			"options": "Phone",
			"insert_after": "custom_date_of_birth",
		},
		{
			"fieldname": "custom_personal_email",
			"label": "Personal Email",
			"fieldtype": "Data",
			"options": "Email",
			"insert_after": "custom_cell_number",
		},
		# The rest of the Onboarding Google Form's answers (24 September 2026).
		# Data rather than Select or Check even where Employee has a Select for
		# the same thing (marital status): a Form answer is free text, and a Select
		# refuses the whole candidate over one unexpected word. They are copied
		# onto the Employee's own fields when the candidate is pulled.
		{
			"fieldname": "custom_form_section",
			"label": "Google Form Answers",
			"fieldtype": "Section Break",
			"insert_after": "custom_personal_email",
			"collapsible": 0,
		},
		{
			"fieldname": "custom_form_timestamp",
			"label": "Form Submitted At",
			"fieldtype": "Data",
			"insert_after": "custom_form_section",
		},
		{
			"fieldname": "custom_current_address",
			"label": "Current Address",
			"fieldtype": "Small Text",
			"insert_after": "custom_form_timestamp",
		},
		{
			"fieldname": "custom_permanent_address",
			"label": "Permanent Address",
			"fieldtype": "Small Text",
			"insert_after": "custom_current_address",
		},
		{
			"fieldname": "custom_aadhaar_number",
			"label": "Aadhaar Number",
			"fieldtype": "Data",
			"insert_after": "custom_permanent_address",
		},
		{
			"fieldname": "custom_other_id_proof",
			"label": "Other Identity Proof / ID Number",
			"fieldtype": "Data",
			"insert_after": "custom_aadhaar_number",
		},
		{
			"fieldname": "custom_column_break_form",
			"fieldtype": "Column Break",
			"insert_after": "custom_other_id_proof",
		},
		{
			"fieldname": "custom_marital_status",
			"label": "Marital Status",
			"fieldtype": "Data",
			"insert_after": "custom_column_break_form",
		},
		{
			"fieldname": "custom_family_members",
			"label": "Family Members",
			"fieldtype": "Data",
			"insert_after": "custom_marital_status",
		},
		{
			"fieldname": "custom_family_details",
			"label": "Family Member Details",
			"fieldtype": "Small Text",
			"insert_after": "custom_family_members",
		},
		{
			"fieldname": "custom_other_insurance",
			"label": "Covered by Other Insurance?",
			"fieldtype": "Data",
			"insert_after": "custom_family_details",
		},
		{
			"fieldname": "custom_insurance_provider",
			"label": "Insurance Provider",
			"fieldtype": "Data",
			"insert_after": "custom_other_insurance",
		},
		{
			"fieldname": "custom_insurance_policy_no",
			"label": "Insurance Policy Number",
			"fieldtype": "Data",
			"insert_after": "custom_insurance_provider",
		},
		{
			"fieldname": "custom_highest_qualification",
			"label": "Highest Qualification",
			"fieldtype": "Data",
			"insert_after": "custom_insurance_policy_no",
		},
	],
	"Employee Checkin": [
		{
			"fieldname": "custom_source",
			"label": "Source",
			"fieldtype": "Select",
			"options": "\nbiometric\nmobile\nregularization\nmanual",
			"insert_after": "device_id",
			"read_only": 1,
			# Derived from `device_id` on the server. Read-only so a client
			# cannot declare itself a fingerprint machine and skip the geofence.
			"in_standard_filter": 1,
		},
		{
			"fieldname": "custom_geofence_result",
			"label": "Geofence",
			"fieldtype": "Select",
			"options": "\ninside\noutside\nnot_checked\nno_location",
			"insert_after": "custom_source",
			"read_only": 1,
			"in_standard_filter": 1,
		},
		{
			"fieldname": "custom_distance_metres",
			"label": "Distance From Work Location (m)",
			"fieldtype": "Float",
			"precision": "1",
			"insert_after": "custom_geofence_result",
			"read_only": 1,
		},
		{
			# The phone app's photo at the press, asked for 25 September 2026.
			# Not read-only: the app sets it on the insert, and an employee may
			# create a checkin but not edit one. `checkin.py::_check_photo`
			# clears one that the person punching did not upload.
			"fieldname": "custom_photo",
			"label": "Punch Photo",
			"fieldtype": "Attach Image",
			"insert_after": "custom_distance_metres",
		},
		{
			# What the phone claimed about its own fix, which phone it was, and
			# where it said it was — the dashboard's Punch Info and Location
			# columns, Factor HR's In / Out report
			# layout, asked for 2 October 2026. Set by the app on the insert,
			# so not read-only. **Nothing judges by either**: both are the
			# punching person's own handset talking.
			"fieldname": "custom_location_accuracy",
			"label": "Location Accuracy (m)",
			"fieldtype": "Float",
			"precision": "1",
			"insert_after": "custom_photo",
		},
		{
			"fieldname": "custom_device_info",
			"label": "Device Info",
			"fieldtype": "Data",
			"insert_after": "custom_location_accuracy",
		},
		{
			# The phone's own geocoder's name for the coordinate. A caption: a
			# geocoder names the nearest thing it knows, which at a gate can be
			# the shop across the road. The coordinate is the evidence.
			"fieldname": "custom_punch_address",
			"label": "Address",
			"fieldtype": "Small Text",
			"insert_after": "custom_device_info",
		},
	],
	# ---- the box Assets Details draws dead ----
	#
	# Only the ones with a defensible home. `client/src/data/onboard.js` argues
	# three of the assignment form's seven gaps belong somewhere else entirely,
	# and it is right: Recovery Amount is a payroll deduction on somebody's next
	# slip, and Lost Units / Lost On are an ERPNext scrapping entry against the
	# whole asset. Adding fields for them here would put three numbers on a form
	# that nothing downstream reads \u2014 which is worse than a greyed box, because a
	# greyed box says so.
	"Asset": [
		{
			"fieldname": "custom_detail",
			"label": "Detail",
			"fieldtype": "Small Text",
			"insert_after": "asset_name",
			"description": "A free-text note about this asset. Factor HR has one and ERPNext has none under any name, which is why both dashboard screens greyed the box.",
		},
	],
	# What the attendance policy made of the day (manna_hr/attpolicy.py),
	# written by the Attendance validate hook as hrms's shift job makes the row.
	# Read-only: the punches decide them, and a rebuild writes them again.
	"Attendance": [
		{"fieldname": "custom_policy_section", "label": "Attendance Policy", "fieldtype": "Section Break",
		 "insert_after": "out_time", "collapsible": 1},
		{"fieldname": "custom_attendance_policy", "label": "Policy", "fieldtype": "Link",
		 "options": "Manna Attendance Policy", "insert_after": "custom_policy_section", "read_only": 1},
		{"fieldname": "custom_late_minutes", "label": "Late (Minutes)", "fieldtype": "Int",
		 "insert_after": "custom_attendance_policy", "read_only": 1},
		{"fieldname": "custom_early_minutes", "label": "Early (Minutes)", "fieldtype": "Int",
		 "insert_after": "custom_late_minutes", "read_only": 1},
		{"fieldname": "custom_net_hours", "label": "Net Hours", "fieldtype": "Float",
		 "insert_after": "custom_early_minutes", "read_only": 1,
		 "description": "Working hours less the policy's break."},
		{"fieldname": "custom_ot_minutes", "label": "Overtime (Minutes)", "fieldtype": "Int",
		 "insert_after": "custom_net_hours", "read_only": 1},
		{"fieldname": "custom_policy_column", "fieldtype": "Column Break", "insert_after": "custom_ot_minutes"},
		{"fieldname": "custom_punch_count", "label": "Punches", "fieldtype": "Int",
		 "insert_after": "custom_policy_column", "read_only": 1},
		{"fieldname": "custom_missed_punch", "label": "Missed Punch", "fieldtype": "Check",
		 "insert_after": "custom_punch_count", "read_only": 1, "in_standard_filter": 1},
		{"fieldname": "custom_late_counted", "label": "Late Counted", "fieldtype": "Check",
		 "insert_after": "custom_missed_punch", "read_only": 1},
		{"fieldname": "custom_early_counted", "label": "Early Counted", "fieldtype": "Check",
		 "insert_after": "custom_late_counted", "read_only": 1},
		{"fieldname": "custom_penalty", "label": "Penalty", "fieldtype": "Select", "options": "\nlate\nearly\nhours\nlate-limit\nearly-limit",
		 "insert_after": "custom_early_counted", "read_only": 1},
		{"fieldname": "custom_exceptions", "label": "Exceptions", "fieldtype": "Small Text",
		 "insert_after": "custom_penalty", "read_only": 1},
		{"fieldname": "custom_policy_note", "label": "What the Policy Changed", "fieldtype": "Small Text",
		 "insert_after": "custom_exceptions", "read_only": 1},
	],
	# hrms' Shift Type belongs to nobody — one list for the whole group — while
	# Factor HR's is per company, and the dashboard asks for the company when a
	# shift is made. Optional, so every shift that already exists stays valid;
	# an empty one is a shift any company may use.
	"Shift Type": [
		{
			"fieldname": "custom_company",
			"label": "Company",
			"fieldtype": "Link",
			"options": "Company",
			"insert_after": "end_time",
			"in_list_view": 1,
			"in_standard_filter": 1,
			"description": "The company this shift is for. Blank means any company in the group may use it.",
		},
		# The night this day shift alternates with, for people who work a week
		# of each (manna_hr/rota.py). Read before the map in the code, so HR can
		# pair a shift the code does not name — Hi-Tech's production shifts in
		# November 2026 — without waiting for a release.
		{
			"fieldname": "custom_night_shift",
			"label": "Alternates With Night Shift",
			"fieldtype": "Link",
			"options": "Shift Type",
			"insert_after": "custom_company",
			"description": "For a day shift people work a week of, then a week of nights: the night shift. An evening arrival after a rest then gives that person the night shift for the night.",
		},
	],
	# What a position's resumes are scored against, out of ten — On Board ->
	# Recruitment (client/src/lib/resumescore.js, 12 Oct 2026). hrms has the
	# position and the applicant and nothing to say what the position needs.
	# Text rather than a child table, so HR can type it on the desk as well:
	# a comma between items, a slash between spellings of one.
	"Job Opening": [
		{
			"fieldname": "custom_scoring_section",
			"label": "Resume Scoring",
			"fieldtype": "Section Break",
			"insert_after": "description",
			"collapsible": 1,
		},
		{
			"fieldname": "custom_must_have",
			"label": "Must Have",
			"fieldtype": "Small Text",
			"insert_after": "custom_scoring_section",
			"description": "Skills a resume must show, separated by commas. Use / between spellings of one skill: Tally / Tally Prime.",
		},
		{
			"fieldname": "custom_good_to_have",
			"label": "Good To Have",
			"fieldtype": "Small Text",
			"insert_after": "custom_must_have",
		},
		{
			"fieldname": "custom_scoring_column",
			"fieldtype": "Column Break",
			"insert_after": "custom_good_to_have",
		},
		{
			"fieldname": "custom_min_experience",
			"label": "Minimum Experience (Years)",
			"fieldtype": "Float",
			"precision": "1",
			"insert_after": "custom_scoring_column",
		},
		{
			"fieldname": "custom_qualification",
			"label": "Qualification",
			"fieldtype": "Small Text",
			"insert_after": "custom_min_experience",
			"description": "Any one of these is enough: B.Tech / Diploma / ITI.",
		},
		{
			"fieldname": "custom_preferred_location",
			"label": "Preferred Location",
			"fieldtype": "Small Text",
			"insert_after": "custom_qualification",
		},
	],
	# Why an applicant scored what they did, one line per criterion. The score
	# itself is hrms's own applicant_rating, which needs no field of ours.
	"Job Applicant": [
		{
			"fieldname": "custom_score_detail",
			"label": "Score Breakdown",
			"fieldtype": "Small Text",
			"insert_after": "applicant_rating",
		},
	],
	# The company's chart as HR drew it — card positions and who reports to
	# whom, as JSON (client/src/lib/orgchart.js, 14 Oct 2026). Hidden: it is
	# drawn on Employees → Hierarchy Chart, not typed. Until this is on the
	# site the chart is kept as a comment on the Company instead.
	"Company": [
		{
			"fieldname": "custom_org_chart",
			"label": "Org Chart",
			"fieldtype": "Long Text",
			"insert_after": "abbr",
			"hidden": 1,
		},
	],
	# Cash handed over each month beside the salary — expense money, HR said on
	# 13 October 2026, kept in the shop's cash sheet and not wages. It sits
	# beside Base so it is read together with it, and no salary component
	# formula reads it: PF and ESI stay on Base alone. Putting this sum into
	# Base instead would raise the slip, PF and ESI on money that is not salary.
	"Salary Structure Assignment": [
		{
			"fieldname": "custom_cash_amount",
			"label": "Cash (₹ a month)",
			"fieldtype": "Currency",
			"insert_after": "base",
			# Every assignment is submitted, and none would take a figure
			# otherwise. Safe to change after submit because nothing is
			# worked out from it.
			"allow_on_submit": 1,
			"description": "Paid in cash each month beside the salary (expenses). Not part of Base: "
				"not on the salary slip, and no PF or ESI is worked out on it.",
		},
	],
}

ROLES = [
	{
		"role_name": "Manna Attendance Approver",
		"desc": "Decides regularizations and leave for their own reports only.",
	},
]


#: The asset types Factor HR classifies by, read off its Asset Type dropdown on
#: 7 September 2026. Four, and the whole list.
#:
#: `Asset Category` is stock ERPNext and starts empty, so the Asset Type box on
#: the handover form has nothing to offer until somebody fills it. These are
#: what it was filled with over there, so they are what a fresh site starts
#: with here. `Swift Car` is theirs, spelled theirs — it is a model rather than
#: a category, and renaming it later means rewriting every asset pointing at
#: the string, so it is a conversation to have before the assets load.
ASSET_CATEGORIES = ["Computer", "Mobile Phone", "SIM Card", "Swift Car"]


def after_install():
	create_custom_fields(CUSTOM_FIELDS, ignore_validate=True)
	# Before the workflow: its transitions hold a Link to `Role`, so installing
	# it first fails on a link rather than on the role nobody created.
	_create_roles()
	ensure_workflow()
	ensure_notifications()
	_seed_settings()
	_seed_asset_categories()
	_seed_casual_leave()
	_set_payroll_settings()
	from manna_hr.shiftexpiry_site import stop_hrms_expiry

	stop_hrms_expiry()
	frappe.db.commit()


def _create_roles():
	for role in ROLES:
		if frappe.db.exists("Role", role["role_name"]):
			continue
		frappe.get_doc(
			{
				"doctype": "Role",
				"role_name": role["role_name"],
				"desk_access": 1,
			}
		).insert(ignore_permissions=True)


def _seed_asset_categories():
	"""Put Factor HR's four asset types on the site, once.

	Idempotent by name, like `_create_roles` — `after_install` also runs on a
	restore and on a migration between benches, and a category is named by
	itself, so a second insert is a duplicate-name failure rather than a no-op.

	A category renamed or deleted on purpose stays that way: this only ever adds
	the ones that are not there, and never edits one that is. Nothing here sets
	a depreciation schedule, which is the other half of what an Asset Category
	carries on the site — that is Accounts' decision, not attendance's.
	"""
	for name in ASSET_CATEGORIES:
		if frappe.db.exists("Asset Category", name):
			continue
		frappe.get_doc(
			{
				"doctype": "Asset Category",
				"asset_category_name": name,
			}
		).insert(ignore_permissions=True)


def _set_payroll_settings():
	"""Payroll based on Attendance, so an Absent day is not paid.

	Always, not only on a fresh Single as `_seed_settings` does: the office
	absence rule's salary cut is this value, and a site holding hrms's default
	pays every absence while the rule reports it as cut. See
	`payrollsetup.PAYROLL_SETTINGS`.
	"""
	from manna_hr.payrollsetup import PAYROLL_SETTINGS

	for field, value in PAYROLL_SETTINGS:
		frappe.db.set_single_value("Payroll Settings", field, value)


def _seed_settings():
	"""Write the shipped defaults once, so HR opens a filled-in form.

	Only on a Single that has never been saved. Re-running must not undo a
	number somebody deliberately changed — the whole point of the doctype is
	that those numbers are theirs to set.
	"""
	from manna_hr.settings import DEFAULTS

	settings = frappe.get_single("Manna HR Settings")
	if settings.get("punch_in_from"):
		return

	for field, value in DEFAULTS.items():
		settings.set(field, value)
	settings.save(ignore_permissions=True)


def _seed_casual_leave():
	"""Casual Leave, one a month, and the policy that grants it — see leavepolicy.py.

	A Leave Type that already exists is left exactly as HR has it: this only
	creates what is missing, and the live site is brought into line by
	`tools/setup_monthly_leave.py`, which shows the change before making it.

	**No assignments.** Who receives the policy, and from which month, is a
	decision per person — hrms credits every month since `effective_from` the
	moment an assignment is submitted, so an install that assigned it would be
	handing out leave.
	"""
	from manna_hr.leavepolicy import LEAVE_POLICY, LEAVE_TYPE, LEAVE_TYPE_NAME, POLICY_TITLE

	if not frappe.db.exists("Leave Type", LEAVE_TYPE_NAME):
		frappe.get_doc(dict(LEAVE_TYPE, doctype="Leave Type")).insert(ignore_permissions=True)

	if frappe.db.exists("Leave Policy", {"title": POLICY_TITLE, "docstatus": 1}):
		return
	policy = frappe.get_doc(dict(LEAVE_POLICY, doctype="Leave Policy"))
	policy.insert(ignore_permissions=True)
	policy.submit()
