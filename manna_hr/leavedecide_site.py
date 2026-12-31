"""`manna_hr.leavedecide` on the site."""

import frappe
from frappe import _

from manna_hr import leavedecide, permissions


def _no_marked_day_check():
	return None


def guard_office(doc, method=None):
	"""Leave Application · before_validate and before_cancel.

	Office staff's leave is approved, rejected and cancelled by the HR office's
	login. Asking for it is anybody's who could before. Before hrms's own
	checks, so the refusal is this sentence and not a balance or an overlap.
	"""
	if method != "before_cancel":
		stored = None if doc.is_new() else frappe.db.get_value(doc.doctype, doc.name, "status")
		if not leavedecide.is_decision(doc.docstatus, doc.status, stored):
			return
	why = permissions.office_leave_refusal(frappe.session.user, permissions.office_tag_of(doc.employee))
	if why:
		frappe.throw(_(why), frappe.PermissionError, title=_("Not yours to decide"))


def before_validate(doc, method=None):
	"""Leave Application · before_validate.

	hrms calls `self.validate_attendance()` from its own `validate`, which runs
	after this hook. Replacing the method on this one document — not on the
	class — leaves every other save, and every other check hrms makes (balance,
	overlap, block days, salary already processed), exactly as it was.
	"""
	if leavedecide.skips_marked_day_check(frappe.session.user, doc.docstatus, doc.status):
		doc.validate_attendance = _no_marked_day_check
