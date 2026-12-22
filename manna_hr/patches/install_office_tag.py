"""Put `Employee.custom_is_office` onto a site that already has this app.

Asked for by HR, 22 December 2026: an Office tag, and everybody carrying it is
an office employee. Nobody is ticked here — the office designations still count
on their own, so the site reads the same until HR tags somebody. Safe to run
twice — `create_custom_fields` upserts.
"""

import frappe

from manna_hr.install import CUSTOM_FIELDS
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	fields = [f for f in CUSTOM_FIELDS["Employee"] if f["fieldname"] == "custom_is_office"]
	create_custom_fields({"Employee": fields}, ignore_validate=True)
	frappe.db.commit()
