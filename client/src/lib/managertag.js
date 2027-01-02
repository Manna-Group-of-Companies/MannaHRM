/** What the gold Manager tag says (2 January 2027): a sales manager's reads
    Sales Manager. The tick behind it is the same one, so they are still found
    under Manager in the Tag filter and offered as Reporting Manager. */
export const managerTag = (e) => (/^sales\s+manager$/i.test(String(e?.designation || "").trim()) ? "Sales Manager" : "Manager");
