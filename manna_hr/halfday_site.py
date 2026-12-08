"""The half-day rule on the site. The rule itself is `manna_hr.halfday`."""

import frappe

from manna_hr import halfday


def before_validate(doc, method=None):
	"""File a half day short of balance as Leave Without Pay.

	`before_validate`, not `validate`: hrms's own validate is what refuses an
	application short of balance, and the doc_event `validate` runs after it.

	Drafts only. On submit the approver is deciding what is in front of them;
	changing the type under them then would book something they never read.
	"""
	if doc.docstatus != 0 or doc.status in ("Rejected", "Cancelled"):
		return
	if not doc.half_day or not doc.leave_type or not doc.employee:
		return
	if frappe.db.get_value("Leave Type", doc.leave_type, "is_lwp"):
		return
	lwp = halfday.unpaid_type(frappe.get_all("Leave Type", filters={"is_lwp": 1}, pluck="name"))
	if not lwp:
		return
	try:
		from hrms.hr.doctype.leave_application.leave_application import get_leave_balance_on

		r = get_leave_balance_on(
			doc.employee, doc.leave_type, doc.from_date, doc.to_date,
			consider_all_leaves_in_the_allocation_period=True, for_consumption=True,
		)
		balance = r.get("leave_balance_for_consumption") if isinstance(r, dict) else r
	except Exception:
		# Cannot tell: left as asked, for hrms to measure (halfday.goes_unpaid).
		return
	if halfday.goes_unpaid(doc.half_day, doc.from_date, doc.to_date, False, balance):
		asked = doc.leave_type
		doc.leave_type = lwp
		doc.description = halfday.described(doc.description, asked, balance)
