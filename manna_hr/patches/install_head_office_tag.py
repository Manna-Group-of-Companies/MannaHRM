"""Put `Employee.custom_is_head_office` onto a site that already has this app.

Asked for by HR, 1 January 2027: a tag of its own for the people who work at the
head office. Nobody is ticked here, and nothing is decided by it — it is a label
and a filter. Safe to run twice — `create_custom_fields` upserts.
"""

import frappe

from manna_hr.install import CUSTOM_FIELDS
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	fields = [f for f in CUSTOM_FIELDS["Employee"] if f["fieldname"] == "custom_is_head_office"]
	create_custom_fields({"Employee": fields}, ignore_validate=True)
	frappe.db.commit()
