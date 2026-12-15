"""The site half of `shiftexpiry.py`: stop hrms's expiry job, undo what it did."""

import frappe

from manna_hr.shiftexpiry import JOB, switched_off_by_hrms

ROLES = ("HR Manager", "System Manager")


def stop_hrms_expiry():
	"""Stop the job. Run on every migrate, so a scheduler sync cannot bring it back."""
	for name in frappe.get_all("Scheduled Job Type", filters={"method": JOB, "stopped": 0}, pluck="name"):
		frappe.db.set_value("Scheduled Job Type", name, "stopped", 1)


def after_migrate():
	stop_hrms_expiry()


@frappe.whitelist(methods=["GET", "POST"])
def restore(write=False):
	"""The assignments hrms switched off, and with `write` Active again.

	`frappe.db.set_value`, like the switch it undoes: the days were built while
	the assignment was Active, so nothing is rebuilt — a save would start
	reprocess_site for every one of them. Run without `write` first."""
	frappe.only_for(ROLES)
	write = frappe.parse_json(write) if isinstance(write, str) else bool(write)
	rows = frappe.get_all(
		"Shift Assignment",
		filters={"docstatus": 1, "status": "Inactive", "end_date": ["is", "set"]},
		fields=["name", "employee", "employee_name", "company", "shift_type", "start_date", "end_date", "owner", "docstatus", "status"],
		limit_page_length=0,
	)
	versions = {}
	if rows:
		for v in frappe.get_all(
			"Version",
			filters={"ref_doctype": "Shift Assignment", "docname": ["in", [r.name for r in rows]]},
			fields=["docname", "data"],
			limit_page_length=0,
		):
			versions.setdefault(v.docname, []).append(v.data)
	found = [r for r in rows if switched_off_by_hrms(r, versions.get(r.name, []))]
	if write:
		for r in found:
			frappe.db.set_value("Shift Assignment", r.name, "status", "Active", update_modified=False)
		frappe.db.commit()
	return {"count": len(found), "written": bool(write), "rows": found}
