"""Part of a web request as Administrator, with the caller's session given back
intact.

`frappe.set_user` does more than change who is asking: it writes the new name
into `frappe.local.session.sid` and empties `frappe.local.session.data`, and
that object *is* the request's session. Switching back with
`set_user(caller)` restores the name and nothing else, so at the end of the
request Frappe saves the caller's session with its data gone — and their next
request is a Guest's. That was HR being signed out (30 November 2026): Create
Employee calls Allow phone punch for everybody who punches on the phone, and
that, and Change email, both switched user this way.

So the session's own keys are kept before the switch and put back after it.
Background jobs and the ADMS endpoint have no session to lose and may call
`set_user` directly.

No `frappe` import at the top, so the rule can be tested without a site.
"""

from contextlib import contextmanager

#: What `frappe.set_user` overwrites on the request's session.
SESSION_KEYS = ("user", "sid", "data")


@contextmanager
def as_administrator(fr=None):
	"""Run the block as Administrator; yields the caller's user name."""
	if fr is None:
		import frappe as fr
	session = fr.local.session
	kept = {k: session[k] for k in SESSION_KEYS if k in session}
	caller = kept.get("user") or "Guest"
	try:
		fr.set_user("Administrator")
		yield caller
	finally:
		fr.set_user(caller)
		# After set_user, not instead of it: it also resets the caches and
		# roles that belong to whoever is asking.
		fr.local.session.update(kept)
