/** The Head Office tag on the Employee record (HR, 1 January 2027): who works at
    the head office, whichever company employs them. A label and a filter, and no
    rule reads it — the Office tag (lib/monthlyleave.js) is the one that says who
    approves somebody's corrections and leave. */
export const HEAD_OFFICE_FIELD = "custom_is_head_office";

export const isTaggedHeadOffice = (e) => Number(e?.[HEAD_OFFICE_FIELD]) === 1;
