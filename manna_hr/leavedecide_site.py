"""`manna_hr.leavedecide` on the site."""

import frappe

from manna_hr import leavedecide


def _no_marked_day_check():
	return None


def before_validate(doc, method=None):
	"""Leave Application · before_validate.

	hrms calls `self.validate_attendance()` from its own `validate`, which runs
	after this hook. Replacing the method on this one document — not on the
	class — leaves every other save, and every other check hrms makes (balance,
	overlap, block days, salary already processed), exactly as it was.
	"""
	if leavedecide.skips_marked_day_check(frappe.session.user, doc.docstatus, doc.status):
		doc.validate_attendance = _no_marked_day_check
