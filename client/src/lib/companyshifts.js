/* ---------------------------------------------------------------------------
   A company whose shift lists are a fixed set, each shown by its hours rather
   than its name (asked for 15 December 2026, Manna Treads only).

   Manna Treads has thirteen Shift Types on the site, several under Hi-Tech
   Pretreads' old names and two pairs with the same hours. HR picks a shift by
   its hours, so for this company every picker offers these seven, in this
   order, and every place that names a shift for a picker says the hours.

   Where two shifts on the site have the same hours, the one listed is the
   one in use: `shift-12Hrs-1` over `MT-Day Shift`, and `Manna Treads
   Pvt.Ltd-Office shift` over `Hi-Tech Pretreads-Other location`. People
   already on any other shift keep it, and their own picker still offers it
   (the `keep` of `shiftsOfCompany`) — a list that dropped somebody's current
   shift would read as if they had none.

   `12Hrs-2` and `shift6` were made on the site for this list the same day.
   A picker offers only what the site holds, so a name here the site has lost
   is simply not offered.

   A list here is what is *offered*. It is not a rule: the site still takes any
   shift on a Shift Assignment or an Employee.
   --------------------------------------------------------------------------- */

export const COMPANY_SHIFTS = {
	"Manna Treads": [
		{ hours: "08:30 AM – 05:00 PM", shift: "Hi-Tech Pretreads-Production shift1" },
		{ hours: "08:30 AM – 08:30 PM", shift: "Hi-Tech Pretreads-Production shift-12Hrs-1" },
		{ hours: "05:00 PM – 01:00 AM", shift: "Hi-Tech Pretreads-Production shift2" },
		{ hours: "05:00 PM – 05:00 AM", shift: "Hi-Tech Pretreads-Production shift-12Hrs-2" },
		{ hours: "08:30 PM – 08:30 AM", shift: "MT-Night Shift" },
		{ hours: "07:00 AM – 03:00 PM", shift: "Hi-Tech Pretreads-Production shift6" },
		{ hours: "09:30 AM – 06:30 PM", shift: "Manna Treads Pvt.Ltd-Office shift" },
	],
};

const HOURS = new Map(
	Object.values(COMPANY_SHIFTS).flat().map((r) => [r.shift, r.hours]),
);

/** The shift names one company's pickers are limited to, in order, or null
    for a company with no fixed list. */
export function listedFor(company) {
	const rows = company && COMPANY_SHIFTS[company];
	return rows ? rows.map((r) => r.shift) : null;
}

/** The hours a listed shift is shown by, or "" for any other shift. */
export function hoursOfListed(name) {
	return HOURS.get(name) || "";
}

/** How a picker shows a shift: a listed shift by its hours, else `fallback`. */
export function pickerText(name, fallback = name) {
	return hoursOfListed(name) || fallback;
}
