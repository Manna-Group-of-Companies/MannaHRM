/* What stands behind this dashboard is not named on it (30 December 2026, asked
   for by IT: HR works here, and a name they cannot open is a question).

   Our own words are written that way, and `tests/sitename.test.js` holds them
   to it. This is for the one thing we do not write: a message the server sends
   back, which is shown word for word because it is usually the only true reason
   a save was refused. */

/** A server's sentence, without the product's name in it. */
export const plainName = (text) => String(text ?? "")
	.replace(/\bfrappe(?:\.\w+)*\.(\w+)/g, "$1")
	.replace(/\b(?:ERPNext|Frappe(?: HR| Framework| Cloud)?)\b(['’]s)?/g, (_, own) => "the site" + (own || ""))
	.replace(/^the site/, "The site");
