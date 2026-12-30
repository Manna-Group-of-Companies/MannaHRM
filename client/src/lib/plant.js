/* ---------------------------------------------------------------------------
   Plant — Manna Treads' plant helpers, one choice on the Attendance page's
   category box (asked for 15 December 2026).

   Their department does not say who works on the plant, so HR named them:
   twenty-three names, matched to Employee records by code that day. AMIT was
   not among Manna Treads' employees and is not here. Somebody joining or
   leaving the plant is a line added or taken out below, by Employee ID
   (`Employee.name`), which never changes when a name is corrected.

   Manna Treads only: a person on this list who is in another company is not
   drawn, so Plant never shows anybody from elsewhere.
   --------------------------------------------------------------------------- */

/** The category box's value for Plant. Not a department name, so it can
    never be mistaken for one. */
import { sameDept } from "@/lib/oncename";

export const PLANT = "__plant";

export const PLANT_LABEL = "Plant";

export const PLANT_COMPANY = "Manna Treads";

export const PLANT_HELPERS = [
	"HR-EMP-00068", // MANOJ C THAMPAN
	"HR-EMP-00002", // CHARLEYS JOSEPH — "CHARLIE"
	"HR-EMP-00008", // SANTHOSH M K
	"HR-EMP-00006", // PAUL T A
	"HR-EMP-00007", // RAVINDRAN T N — "REVINDRAN"
	"HR-EMP-00011", // VINCENT ABRAHAM
	"HR-EMP-00031", // SIVAN VN
	"HR-EMP-00005", // AJITHA KRISHNAN V K
	"HR-EMP-00010", // SINDHU AJI
	"HR-EMP-00014", // BIPUL KONCH
	"HR-EMP-00028", // JITUL GOGOI
	"HR-EMP-00024", // SANKAR BARUAH
	"HR-EMP-00023", // RUPJYOTI DUTTA
	"HR-EMP-00036", // LALIT BORUAH — "LOLITH"
	"HR-EMP-00013", // LOPSA SOREN
	"HR-EMP-00038", // MILANJOTI NOROH
	"HR-EMP-00034", // HAHADEV SONOWAL
	"HR-EMP-00035", // RAKTIM LALUNG
	"HR-EMP-00018", // AJIT BORAH
	"HR-EMP-00520", // DIPU BORAH
	"HR-EMP-00543", // HARAL PATAR
	"HR-EMP-00542", // SAMIL MANDAL
];

const ON_PLANT = new Set(PLANT_HELPERS);

/** Whether this person is one of Manna Treads' plant helpers. */
export const onPlant = (e) => !!e && e.company === PLANT_COMPANY && ON_PLANT.has(e.name);

/** Whether a person falls in the category box's choice: Plant, a department,
    or nothing chosen. */
export function inCategory(e, cat) {
	if (!cat) return true;
	if (cat === PLANT) return onPlant(e);
	return !!e && sameDept(e.department, cat);
}

/** How the category box names a choice. */
export const categoryLabel = (cat, tidy = (d) => d) => (cat === PLANT ? PLANT_LABEL : tidy(cat));
