"""as_administrator gives the caller's session back intact (30 November 2026:
HR was signed out after every Create Employee and Change email)."""

import pathlib
import re
import types

import pytest

from manna_hr.asadmin import as_administrator


class _Dict(dict):
	__getattr__ = dict.get

	def __setattr__(self, k, v):
		self[k] = v


def fake_frappe(user="hr@manna.in", sid="abc123"):
	"""Frappe's set_user, as it touches the session: the name into `user` and
	`sid`, and `data` emptied — on the very object the request will save."""
	fr = types.SimpleNamespace()
	fr.local = types.SimpleNamespace()
	fr.local.session = _Dict(user=user, sid=sid, data=_Dict(user=user, session_expiry="170:00", last_updated="x"))
	fr.calls = []

	def set_user(name):
		fr.calls.append(name)
		fr.local.session.user = name
		fr.local.session.sid = name
		fr.local.session.data = _Dict()

	fr.set_user = set_user
	return fr


def test_set_user_and_back_is_what_signed_hr_out():
	# The trap, stated: switching back restores the name and loses the session.
	fr = fake_frappe()
	fr.set_user("Administrator")
	fr.set_user("hr@manna.in")
	assert fr.local.session.sid != "abc123"
	assert fr.local.session.data == {}


def test_the_callers_session_comes_back_as_it_was():
	fr = fake_frappe()
	before = dict(fr.local.session.data)
	with as_administrator(fr) as caller:
		assert caller == "hr@manna.in"
		assert fr.local.session.user == "Administrator"
	assert (fr.local.session.user, fr.local.session.sid) == ("hr@manna.in", "abc123")
	assert dict(fr.local.session.data) == before
	assert fr.calls == ["Administrator", "hr@manna.in"]


def test_the_session_comes_back_when_the_block_fails():
	fr = fake_frappe()
	with pytest.raises(ValueError):
		with as_administrator(fr):
			raise ValueError("refused")
	assert (fr.local.session.user, fr.local.session.sid) == ("hr@manna.in", "abc123")
	assert fr.local.session.data.session_expiry == "170:00"


def test_no_web_request_switches_user_by_hand_any_more():
	# Only background jobs and the ADMS endpoint (a guest with no session) may.
	root = pathlib.Path(__file__).resolve().parents[1]
	allowed = {"adms_site.py", "latepunch_site.py", "asadmin.py"}
	offenders = [
		p.name for p in root.glob("*.py")
		if p.name not in allowed and re.search(r"frappe\.set_user\(", p.read_text(encoding="utf-8"))
	]
	assert offenders == []
