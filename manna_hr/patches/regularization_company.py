"""Give every correction the company its employee belongs to.

HR, 30 November 2026: a correction goes to its employee's company, and only
that company's users and group HR decide it. The controller now sets `company`
on every new one; rows raised before relied on `fetch_from`, which the custom
doctype the site held until the install may not have had. The permission hook
already matches an empty company by the employee's, so this is tidiness for
reports and filters, not the lock. Safe to run twice — it fills only blanks.
"""

import frappe


def execute():
	if not frappe.db.table_exists("Employee Attendance Regularization"):
		return
	frappe.db.sql(
		"""
		update `tabEmployee Attendance Regularization` r
		join `tabEmployee` e on e.name = r.employee
		set r.company = e.company
		where ifnull(r.company, '') = '' and ifnull(e.company, '') != ''
		"""
	)
	frappe.db.commit()
