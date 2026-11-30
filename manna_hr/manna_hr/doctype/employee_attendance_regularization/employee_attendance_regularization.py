import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import getdate, now_datetime, today

from manna_hr.correctiontime import not_yet_happened
from manna_hr.permissions import correction_scope_of, decision_refusal
from manna_hr.regularization import approver_type_for
from manna_hr.workflow import (
	STATUS_APPROVED,
	STATUS_DRAFT,
	STATUS_PENDING,
	STATUS_REJECTED,
	path_from_draft,
)


class EmployeeAttendanceRegularization(Document):
	def before_insert(self):
		# The workflow refuses a new correction in any state but Draft, and the
		# phone app asks for Pending Approval, HR's Save for Approved. Both were
		# refused outright once the app was installed, and the correction was
		# lost. Inserted as Draft; `after_insert` takes it the rest of the way.
		wanted = self.status or STATUS_DRAFT
		if path_from_draft(wanted) is None:
			frappe.throw(_("A new correction cannot start as {0}.").format(wanted))
		self.flags.wanted_status = wanted
		self.status = STATUS_DRAFT

	def after_insert(self):
		"""Walk the new correction to the state it was asked for.

		Each step is an ordinary save, so the workflow judges it against this
		person's roles and the routing condition: an employee asking for
		Approved is refused here, and the insert with it. A fresh copy is saved
		rather than `self`, which is still inside its own insert.
		"""
		steps = path_from_draft(self.flags.wanted_status)
		if not steps:
			return
		doc = frappe.get_doc(self.doctype, self.name)
		for state in steps:
			doc.status = state
			# `ignore_permissions`: an Employee may create a correction and not
			# write one. Moving their own request to Pending is the workflow's
			# call, and the workflow still makes it.
			doc.save(ignore_permissions=True)
		# What the caller is answered with. Flagged, because Frappe runs this
		# object's `on_update` after `after_insert`, and the copy above has
		# already applied an approved correction once.
		self.flags.walked_on_insert = True
		self.status = doc.status
		self.modified = doc.modified

	def validate(self):
		if not self.requested_in and not self.requested_out:
			frappe.throw(_("Give at least one time to correct."))

		if getdate(self.attendance_date) > getdate(today()):
			# A correction for a day that has not happened is either a typo or
			# somebody pre-approving their own attendance.
			frappe.throw(_("You cannot correct a day in the future."))

		if self.requested_in and self.requested_out and self.requested_out < self.requested_in:
			frappe.throw(_("The punch-out is before the punch-in."))

		self._refuse_a_time_not_yet_come()

		if not self.approver_type:
			self.approver_type = approver_type_for(self.employee)

		self._send_to_the_employees_company()
		self._refuse_a_decision_from_another_company()
		self._refuse_a_second_open_request()

	def _refuse_a_time_not_yet_come(self):
		"""Nobody punched at a time that has not come yet (HR, 30 November 2026).

		Paul Sunny's correction asked for 21:30 at 15:15 — 9:30 PM for 9:30 AM
		on a 12-hour dial — and was approved, writing a punch for that evening.
		Checked when the times are set, and again on the way to Approved, so a
		request raised before this rule existed cannot be approved early either.
		The sentence names the likely slip; see `correctiontime.not_yet_happened`.
		"""
		before = self.get_doc_before_save()
		approving = self.status == STATUS_APPROVED and (not before or before.status != STATUS_APPROVED)
		times_set = (
			self.is_new()
			or self.has_value_changed("requested_in")
			or self.has_value_changed("requested_out")
		)
		if not (approving or times_set):
			return
		why = not_yet_happened(self.requested_in, self.requested_out, now_datetime())
		if not why:
			return
		if not times_set:
			why += " It cannot be approved before then."
		frappe.throw(_(why), title=_("Not yet"))

	def _send_to_the_employees_company(self):
		"""A correction goes to the company its employee belongs to (HR, 30
		November 2026), and that company is what decides who may approve it.

		Set here rather than left to `fetch_from`, and set on every new one
		whatever the client sent: the phone app sends no company, and a company
		a client could choose is a queue a client could choose. An old row with
		none is filled the first time it is saved.
		"""
		if not self.employee or (self.company and not self.is_new()):
			return
		self.company = frappe.db.get_value("Employee", self.employee, "company") or self.company

	def _refuse_a_decision_from_another_company(self):
		"""Approving or rejecting is for group HR and the employee's own company.

		The list and the URL already hide another company's correction
		(`permissions.regularization_query` and `_has_permission`); this holds
		the decision itself to the same rule on every path, including the ones
		that save with `ignore_permissions` — the walk in `after_insert`.
		"""
		if self.status not in (STATUS_APPROVED, STATUS_REJECTED):
			return
		before = self.get_doc_before_save()
		if before and before.status == self.status:
			return
		user = frappe.session.user
		if user == "Administrator":
			return
		why = decision_refusal(correction_scope_of(user), self.employee, self.company)
		if why:
			frappe.throw(_(why), frappe.PermissionError, title=_("Not yours to decide"))

	def _refuse_a_second_open_request(self):
		"""One live correction per person per day.

		Two approved corrections for the same day write two sets of punches.
		`apply` cancels the day's generated `Attendance` and inserts the
		requested checkins; run twice, that leaves four punches on a day that
		had two, and the shift job pairs them into hours nobody worked. It is
		not caught anywhere downstream — the punches are individually valid.

		Only *open* ones block. A rejected request being replaced by a better
		one is the normal way this gets used, and an approved one that is being
		corrected again is a real case too — somebody got the times wrong twice.
		What must not exist is two requests waiting at once, because whichever
		is decided second silently doubles the first.
		"""
		if not self.employee or not self.attendance_date:
			return

		clash = frappe.db.exists(
			self.doctype,
			{
				"employee": self.employee,
				"attendance_date": getdate(self.attendance_date),
				"status": ("in", (STATUS_DRAFT, STATUS_PENDING)),
				"name": ("!=", self.name or ""),
			},
		)
		if clash:
			frappe.throw(
				_("{0} already has a correction waiting for {1} — {2}. Decide or withdraw that one first.")
				.format(self.employee_name or self.employee, self.attendance_date, clash),
				title=_("Already waiting"),
			)
