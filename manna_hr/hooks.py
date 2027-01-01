app_name = "manna_hr"
app_title = "Manna HR"
app_publisher = "Manna Group of Companies"
app_description = "Group-wide attendance and HR rules for the Manna companies"
app_email = "it@mannarubber.com"
app_license = "mit"

# Frappe HR carries every doctype this app extends. Without it, install fails
# loudly here rather than at the first punch.
required_apps = ["frappe/hrms"]

# ------------------------------------------------------------------ website ---

# **The dashboard, served by the site that is its API.**
#
# `client/` routes on the path — `/hr/employees/salary-master` is an address,
# not a tab — so every path under the mount has to answer with the same page.
# Without this rule only `/hr` itself works: a refresh on any other screen, and
# every link anybody pastes to a colleague, lands on Frappe's own 404.
#
# `<path:app_path>` is Werkzeug's greedy segment, so one rule covers every depth
# the router can produce. The page it routes to is `manna_hr/www/hr.html`, which
# `npm run build` writes from the built `index.html` — see client/vite.config.js.
#
# This is also what makes the whole security model true rather than nearly true.
# Served from here, the page and the API are one origin for real: the session
# cookie travels, Frappe's CORS header never has to be widened, and what a
# person may do is what their roles say. Served from anywhere else, every
# request is refused before ERPNext sees it. See client/README.md.

website_route_rules = [
	{"from_route": "/hr/<path:app_path>", "to_route": "hr"},
]

# **The fingerprint machines push here** — ADMS, at `/iclock/cdata` and
# `/iclock/getrequest`, paths fixed by the firmware. A renderer rather than a
# route rule, because a route rule can only name a page; see adms_site.py.
page_renderer = ["manna_hr.adms_site.AdmsRenderer"]

# ---------------------------------------------------------------- documents ---

doc_events = {
	# Sunday is the group's week off and never a holiday (asked for by HR,
	# 26 November 2026): a Sunday row saved on any Holiday List is marked
	# weekly off, so the website, the app, hrms's shift job and payroll all
	# read it as one. See manna_hr/weekoff.py.
	"Holiday List": {
		"validate": "manna_hr.weekoff.sundays_off",
	},
	# Settings → Security → Employee fields: a field HR has locked for a login
	# is refused from Desk and the API too, not only left off the dashboard's
	# two forms. See manna_hr/fieldaccess.py.
	"Employee": {
		"validate": "manna_hr.fieldaccess.validate_employee",
		# Somebody new on a machine: their punches wait until HR makes them,
		# and are theirs the moment the Employee is saved. See adms_site.py.
		"on_update": [
			"manna_hr.adms_site.on_employee_update",
			# A shift set or changed: the punches saved with no shift get one,
			# and the Absents hrms marked under them are rebuilt (19 Nov 2026:
			# ~650 of them, from one afternoon of default shifts). reprocess.py.
			"manna_hr.reprocess_site.on_employee_update",
			# Somebody who leaves: their Manna HR app login goes off with the
			# User ID one ERPNext turns off. applogin_site.py.
			"manna_hr.applogin_site.on_employee_update",
		],
	},
	# ERPNext takes the Employee role off any login no Employee names in
	# user_id, which is every App Login (28 Nov 2026); this puts it back, and
	# runs after ERPNext's because manna_hr is installed after it.
	"User": {
		"validate": "manna_hr.applogin_site.keep_app_login_role",
	},
	# A Shift Assignment names dates: the days in them are rebuilt on the shift
	# it now says. hrms gives a punch its shift once, when it is saved, and
	# never looks again.
	"Shift Assignment": {
		"on_submit": "manna_hr.reprocess_site.on_shift_assignment",
		"on_update_after_submit": "manna_hr.reprocess_site.on_shift_assignment",
		"on_cancel": "manna_hr.reprocess_site.on_shift_assignment",
	},
	"Employee Checkin": {
		# The one event before Frappe resets `time` for a login that may not
		# write it, which is every employee: the time a punch kept offline was
		# made is held here or lost (22 Dec 2026). checkin.keep_made_at.
		"before_insert": "manna_hr.checkin.keep_made_at",
		# `before_validate`, not `validate`: the server clock overwrites
		# `doc.time`, and hrms' own validation reads that field to resolve the
		# shift. Running after it would resolve the shift from a time we are
		# about to change.
		#
		# **No freeze guard here, and there must never be one.** A punch is
		# evidence and may be the last copy of it; the bridge is never told no.
		# A punch in a submitted month is kept, and the day it would have made
		# is what `freeze.guard_attendance` refuses. See manna_hr/freeze.py.
		"before_validate": "manna_hr.checkin.validate",
		# hrms chooses the shift in its own validate and falls back to the
		# default one on dates HR gave another (22 Dec 2026). hrshift.py.
		"validate": "manna_hr.hrshift_site.keep",
		# A punch for a day the shift job has already made rebuilds that day.
		# Without it hrms sets the punch aside, and the day — and the
		# dashboard — never show it (26 Nov 2026: 64 punches). latepunch.py.
		"after_insert": "manna_hr.latepunch_site.on_checkin_insert",
	},
	# No save may close a shift past its own newest punch: an old bridge moved
	# every shift in the group at once and closed other plants' days before
	# their machines had sent the evening (26 Nov 2026). adms.sync_limit.
	# And no shift is ever saved with auto attendance off: eight were, and the
	# punches of the 31 people on them made no day for all of November 2026.
	# adms.keep_auto_attendance.
	"Shift Type": {
		"before_validate": "manna_hr.adms_site.keep_auto_attendance",
		"validate": "manna_hr.adms_site.guard_last_sync",
	},
	"Employee Attendance Regularization": {
		# Raising one for a submitted month is allowed; approving it is not.
		"validate": "manna_hr.freeze.guard_regularization",
		"on_update": "manna_hr.regularization.on_update",
	},
	# The month freeze — Submit Attendance. Once `Attendance Submission` is
	# submitted for a company's month, nothing in that month changes under the
	# payslips paid from it. See manna_hr/freeze.py for why the refusal is a
	# `DuplicateAttendanceError`: anything else would stop hrms's shift job for
	# the whole group.
	"Attendance": {
		"validate": [
			"manna_hr.freeze.guard_attendance",
			# No Absent on the default shift for a date HR gave another.
			"manna_hr.hrshift_site.guard_absent",
			# The attendance policy reads the day hrms is making from the
			# punches: late, early, net hours, OT, missed punch and the status
			# the policy gives. Never raises — attpolicy_site.py.
			"manna_hr.attpolicy_site.on_attendance_validate",
		],
		"on_submit": "manna_hr.attpolicy_site.on_attendance_submit",
		"before_cancel": "manna_hr.freeze.guard_attendance_cancel",
	},
	"Leave Application": {
		# Office staff's leave is decided by hr@mannarubber.com alone (HR, 30
		# December 2026): leavedecide_site.guard_office, on both events.
		# A half day with under half a day left goes in as Leave Without Pay
		# rather than being refused (HR, 1 December 2026). manna_hr/halfday.py.
		"before_validate": [
			"manna_hr.halfday_site.before_validate",
			"manna_hr.leavedecide_site.guard_office",
			# A day already marked Present no longer keeps a leave undecidable:
			# Reject always, Approve for the HR office (HR, 9 December 2026).
			# manna_hr/leavedecide.py.
			"manna_hr.leavedecide_site.before_validate",
		],
		"before_submit": "manna_hr.freeze.guard_leave",
		"before_cancel": ["manna_hr.leavedecide_site.guard_office", "manna_hr.freeze.guard_leave"],
		# Sandwich Leave — Manna HR Settings.enable_sandwich_leave. Sweeps in the
		# weekend or holiday between two days of leave once the application is
		# actually granted, and withdraws it if the application is cancelled.
		# See manna_hr/leave.py.
		"on_submit": "manna_hr.leave.sweep",
		"on_cancel": "manna_hr.leave.on_cancel",
	},
	# Casual Leave is for office staff, supervisors and drivers (HR, 2 October
	# 2026). Refused at submit, on both ways it can arrive. See
	# manna_hr/casualleave.py.
	"Leave Policy Assignment": {
		"before_submit": "manna_hr.casualleave.guard_assignment",
	},
	"Leave Allocation": {
		"before_submit": "manna_hr.casualleave.guard_allocation",
	},
}

# --------------------------------------------------------------- permissions ---

# **Who may see a correction, not only who may decide one.**
#
# The workflow already says who may act. These say which rows exist at all for
# a reader — `permission_query_conditions` for a list, `has_permission` for one
# document, because Frappe asks the question twice and a system that answers
# only the first has a list that hides a row and a URL that still opens it.
#
# Before this, `Manna Attendance Approver` had read and write on the doctype
# with nothing narrowing which rows, so a supervisor at one company could list
# and decide every correction in the group. See manna_hr/permissions.py.

permission_query_conditions = {
	"Employee Attendance Regularization": "manna_hr.permissions.regularization_query",
	# A letter can carry a salary, a warning or a reason for leaving. Signing
	# off somebody's attendance does not make those yours to read, so an
	# approver sees their reports' corrections and not their reports' letters.
	"Employee Letter": "manna_hr.permissions.letter_query",
	# A document register is a list of passport, visa and residence-card
	# numbers. The doctype grants `read` to `Employee` so a person can see their
	# own file; without this line that is everybody's file.
	"Employee Document": "manna_hr.permissions.document_query",
	# A handover row carries a recovery amount — a sum somebody is being asked
	# to pay. Same reason again, one notch sharper.
	"Asset Assignment": "manna_hr.permissions.assignment_query",
	# Four doctypes keyed to `employee` where the row is nobody's business but
	# the person's and HR's — what they borrowed, what they answered, and what
	# they asked to have corrected about themselves. Unlike corrections, the
	# reporting manager gets no window: signing off somebody's attendance does
	# not make their loan yours to read. See permissions.py.
	"Employee Loan Application": "manna_hr.permissions.loan_application_query",
	"Employee Loan Repayment": "manna_hr.permissions.loan_repayment_query",
	"Employee Survey Response": "manna_hr.permissions.survey_response_query",
	"Employee Profile Change Request": "manna_hr.permissions.profile_change_query",
}

has_permission = {
	"Employee Attendance Regularization": "manna_hr.permissions.regularization_has_permission",
	"Employee Letter": "manna_hr.permissions.letter_has_permission",
	"Employee Document": "manna_hr.permissions.document_has_permission",
	"Asset Assignment": "manna_hr.permissions.assignment_has_permission",
	"Employee Loan Application": "manna_hr.permissions.loan_application_has_permission",
	"Employee Loan Repayment": "manna_hr.permissions.loan_repayment_has_permission",
	"Employee Survey Response": "manna_hr.permissions.survey_response_has_permission",
	"Employee Profile Change Request": "manna_hr.permissions.profile_change_has_permission",
}

# ------------------------------------------------------------------ fixtures ---

# Custom fields ship as fixtures so an install is reproducible and a second site
# (staging) gets the same schema without anybody clicking through Desk.
fixtures = [
	{
		"dt": "Custom Field",
		"filters": [
			[
				"name",
				"in",
				[
					"Employee-custom_needs_details",
					"Employee-custom_hr_section",
					"Employee-custom_punch_method",
					"Employee-custom_app_login",
					"Employee-custom_work_location",
					"Employee-custom_allow_remote_punch",
					"Employee-custom_is_manager",
					"Employee-custom_is_office",
					"Employee-custom_is_head_office",
					"Employee-custom_casual_leave",
					"Employee-custom_factor_hr_id",
					"Employee-custom_personal_section",
					"Employee-custom_nationality",
					"Employee-custom_father_name",
					"Employee-custom_mother_name",
					"Employee-custom_spouse_name",
					"Employee-custom_column_break_personal",
					"Employee-custom_religion",
					"Employee-custom_pan_no",
					"Employee-custom_confirmation_date",
					# Aadhaar, UAN, ESIC Number and Insurance — 19 September 2026.
					# See CUSTOM_FIELDS in install.py.
					"Employee-custom_statutory_section",
					"Employee-custom_aadhaar_number",
					"Employee-custom_uan",
					"Employee-custom_esic_number",
					"Employee-custom_column_break_statutory",
					"Employee-custom_insurance_card_no",
					"Employee-custom_insurance_expiry_date",
					# The six raised 20 September 2026 — see CUSTOM_FIELDS in install.py.
					"Employee-custom_group_joining_date",
					"Employee-custom_probation_period_days",
					"Employee-custom_last_working_date",
					"Employee-custom_emergency_address",
					"Employee-custom_ifsc",
					"Employee-custom_driving_licence",
					# How the net is paid — see CUSTOM_FIELDS in install.py.
					"Employee-custom_bank_percent",
					"Employee-custom_bank_amount",
					# The candidate's own details, on hrms' `Employee Onboarding`
					# rather than on a doctype of ours shadowing it — see
					# CUSTOM_FIELDS in install.py.
					"Employee Onboarding-custom_candidate_section",
					"Employee Onboarding-custom_salutation",
					"Employee Onboarding-custom_first_name",
					"Employee Onboarding-custom_last_name",
					"Employee Onboarding-custom_employee_number",
					"Employee Onboarding-custom_employee_code_series",
					"Employee Onboarding-custom_column_break_candidate",
					"Employee Onboarding-custom_date_of_birth",
					"Employee Onboarding-custom_cell_number",
					"Employee Onboarding-custom_personal_email",
					"Employee Onboarding-custom_form_section",
					"Employee Onboarding-custom_form_timestamp",
					"Employee Onboarding-custom_current_address",
					"Employee Onboarding-custom_permanent_address",
					"Employee Onboarding-custom_aadhaar_number",
					"Employee Onboarding-custom_other_id_proof",
					"Employee Onboarding-custom_column_break_form",
					"Employee Onboarding-custom_marital_status",
					"Employee Onboarding-custom_family_members",
					"Employee Onboarding-custom_family_details",
					"Employee Onboarding-custom_other_insurance",
					"Employee Onboarding-custom_insurance_provider",
					"Employee Onboarding-custom_insurance_policy_no",
					"Employee Onboarding-custom_highest_qualification",
					"Employee Checkin-custom_source",
					"Employee Checkin-custom_geofence_result",
					"Employee Checkin-custom_distance_metres",
					"Employee Checkin-custom_photo",
					"Employee Checkin-custom_location_accuracy",
					"Employee Checkin-custom_device_info",
					"Employee Checkin-custom_punch_address",
					# The one box Assets Details draws dead. Assets Assignment's
					# seven are fields on the `Asset Assignment` doctype instead.
					"Asset-custom_detail",
					# Which company a shift is for — see CUSTOM_FIELDS in install.py.
					"Attendance-custom_policy_section",
					"Attendance-custom_attendance_policy",
					"Attendance-custom_late_minutes",
					"Attendance-custom_early_minutes",
					"Attendance-custom_net_hours",
					"Attendance-custom_ot_minutes",
					"Attendance-custom_policy_column",
					"Attendance-custom_punch_count",
					"Attendance-custom_missed_punch",
					"Attendance-custom_late_counted",
					"Attendance-custom_early_counted",
					"Attendance-custom_penalty",
					"Attendance-custom_exceptions",
					"Attendance-custom_policy_note",
					"Shift Type-custom_company",
					"Shift Type-custom_night_shift",
					# Resume scoring — see CUSTOM_FIELDS in install.py.
					"Job Opening-custom_scoring_section",
					"Job Opening-custom_must_have",
					"Job Opening-custom_good_to_have",
					"Job Opening-custom_scoring_column",
					"Job Opening-custom_min_experience",
					"Job Opening-custom_qualification",
					"Job Opening-custom_preferred_location",
					"Job Applicant-custom_score_detail",
					# The drawn org chart — see CUSTOM_FIELDS in install.py.
					"Company-custom_org_chart",
					"Salary Structure Assignment-custom_cash_amount",
				],
			]
		],
	},
	{"dt": "Role", "filters": [["name", "in", ["Manna Attendance Approver"]]]},
]

# The approval workflow is deliberately **not** a fixture. Fixture files are
# imported in whatever order the filesystem lists them, and a Workflow whose
# transitions link to a Role that has not been created yet fails at insert with
# a message about a broken link rather than about a missing role. So it is
# installed from code, after the roles — see manna_hr/workflow.py.

# ----------------------------------------------------------------- scheduler ---

scheduler_events = {
	"cron": {
		# Every ten minutes: flag shifts left open on a day that has ended, so
		# the morning's regularization queue is already built when HR opens it.
		# Not hourly — a missed punch-out found at 6pm can still be fixed by the
		# person who made it, and one found the next morning usually cannot.
		"*/10 * * * *": [
			"manna_hr.tasks.flag_open_shifts",
			# hrms marks no Attendance until a shift's last_sync_of_checkin
			# passes it. The bridge moved it; machines now push here, so the site
			# does — held at the quietest machine on the shift. adms.sync_point.
			"manna_hr.adms_site.advance_shifts",
			# A punch hrms set aside because its day was already made is
			# released and the day made again with it. latepunch.py.
			"manna_hr.latepunch_site.sweep",
		],
	},
	"hourly": [
		# Approving a correction writes the punches; the shift job rebuilds the
		# day from them later. This is what notices that it has, and moves the
		# request from Approved to Completed — the difference between "somebody
		# said yes" and "the day is actually fixed".
		"manna_hr.regularization.complete_applied",
		# The Onboarding page's Google Form: a candidate who submitted the form
		# at 9am must not wait for somebody to open the page and click Sync Now
		# before HR can see them. Silently skipped when no Sheet is configured —
		# see sync_onboarding_from_sheet's own guard.
		"manna_hr.onboard_sync.sync_if_configured",
		# HR's two leave rules (3 October 2026): each Sunday an office employee
		# works adds a day of Casual Leave, then the month's first Absent day
		# becomes Casual Leave and a regularized one gives it back. One job, so
		# the order holds — see manna_hr/leaverules_site.py, and
		# absencerule_site.py for why not on the Attendance hook.
		"manna_hr.leaverules_site.run",
		# A machine punch waiting on an Attendance Device ID, a registered
		# serial or a record HR has since fixed — delivered once it can be.
		"manna_hr.adms_site.retry_waiting",
	],
	"daily": [
		# `Employee Document.status` is stored so the expiry watch can be a list
		# filter rather than arithmetic that only runs when somebody opens a
		# screen. The price of storing it is that a visa which ran out at
		# midnight still reads Valid until something re-reads the date.
		"manna_hr.onboard.refresh_document_status",
		# The bridge is a process on somebody's shelf. When it dies it does so
		# quietly, and a silent bridge is indistinguishable from a workforce
		# that stopped coming in until payroll runs.
		"manna_hr.tasks.alert_on_silent_devices",
		# Next year's Holiday List, 60 days before this one ends, assigned to
		# every company ahead of time and switched to on its first day — so the
		# calendar, weekly offs and leave carry on into the new year by
		# themselves (18 Nov 2026). manna_hr/holidayroll.py.
		"manna_hr.holidayroll.run",
		# The attendance policy's month: penalties counted again after any
		# correction, and taken from Casual Leave first where the policy says.
		"manna_hr.attpolicy_site.settle",
		# Somebody Active with no machine number and no phone login cannot
		# punch at all, and every day of theirs reads Absent: five people on
		# 27 November 2026. HR is told each day until it is fixed.
		"manna_hr.adms_site.warn_cannot_punch",
		# Somebody working days on a night shift, or nights on a day shift, has
		# every punch on the site and days that read 0 hours: eight people at
		# Manna Rubber Products on 28 December 2026, and nothing said so.
		"manna_hr.shiftcheck_site.warn",
	],
}

# --------------------------------------------------------------------- setup ---

after_install = "manna_hr.install.after_install"
# hrms switches a Shift Assignment off two days after it ends, and a night
# week then reads as the default day shift everywhere. Stopped on every
# migrate, so a scheduler sync cannot start it again. shiftexpiry.py.
after_migrate = ["manna_hr.shiftexpiry_site.after_migrate"]
