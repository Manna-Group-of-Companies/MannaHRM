"""A number typed in a web form reaches `validate` as text.

Frappe casts it only when the row is written, after validate, so a controller
comparing it with 0 raised a TypeError and the save was lost: HR could not
change an actual salary on 1 January 2027.
"""

import importlib
import sys
import types

import pytest

AMOUNTS = (
	("employee_actual_salary", "EmployeeActualSalary", "actual_salary"),
	("employee_festival_bonus", "EmployeeFestivalBonus", "amount"),
)


class Refused(Exception):
	pass


class Row(dict):
	__getattr__ = dict.get

	def __setattr__(self, k, v):
		self[k] = v


@pytest.fixture
def controller(monkeypatch):
	fr = types.ModuleType("frappe")
	fr._ = lambda t: t
	fr.session = types.SimpleNamespace(user="hr@example.invalid")
	fr.db = types.SimpleNamespace(get_value=lambda *a, **k: None)

	def throw(msg, *a, **k):
		raise Refused(msg)

	fr.throw = throw
	utils = types.ModuleType("frappe.utils")
	utils.flt = lambda v, *a: float(v or 0)
	model, document = types.ModuleType("frappe.model"), types.ModuleType("frappe.model.document")
	document.Document = Row
	for name, mod in {"frappe": fr, "frappe.utils": utils, "frappe.model": model,
			"frappe.model.document": document}.items():
		monkeypatch.setitem(sys.modules, name, mod)

	paths = [f"manna_hr.manna_hr.doctype.{d}.{d}" for d, _, _ in AMOUNTS]
	for p in paths:
		sys.modules.pop(p, None)
	yield lambda d, cls: getattr(importlib.import_module(f"manna_hr.manna_hr.doctype.{d}.{d}"), cls)
	for p in paths:
		sys.modules.pop(p, None)


@pytest.mark.parametrize("doctype,cls,field", AMOUNTS)
def test_an_amount_typed_in_a_web_form_is_saved(controller, doctype, cls, field):
	doc = controller(doctype, cls)(employee="E1", name="X-1", **{field: "17100"})
	doc.validate()
	assert doc[field] == 17100


@pytest.mark.parametrize("doctype,cls,field", AMOUNTS)
@pytest.mark.parametrize("value", ["0", "-5", "", None, 0])
def test_an_amount_of_nothing_is_still_refused(controller, doctype, cls, field, value):
	with pytest.raises(Refused, match="more than 0"):
		controller(doctype, cls)(employee="E1", name="X-1", **{field: value}).validate()
