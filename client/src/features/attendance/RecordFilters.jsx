import DeptPick from "@/components/DeptPick";
import EmpPick from "@/components/EmpPick";
import { companyOf } from "@/lib/recordfilter";
import { inDept } from "@/lib/oncename";
import { scoped } from "@/lib/scope";

export const NO_FILTER = { from: "", to: "", company: "", dept: "", employee: "" };

/** From, To, Company, Department and Employee over a list of people's daily
    records. `all` is every row read, for the companies worth offering; `f` is
    the page's own choice, before the company picked in the top bar. */
export default function RecordFilters({ s, all, f, setF, err = "" }) {
	const company = s.company || f.company;
	const people = scoped(s).filter((e) => !company || e.company === company);
	const put = (k) => (e) => setF({ ...f, [k]: e.target.value });
	return (
		<div className="embar">
			<label className="inline"><span>From</span>
				<input type="date" value={f.from} max={f.to || undefined} onChange={put("from")} />
			</label>
			<label className="inline"><span>To</span>
				<input type="date" value={f.to} min={f.from || undefined} onChange={put("to")} />
			</label>
			{s.company ? null : (
				<select aria-label="Company" value={f.company}
					/* The person picked may not be in the company picked next. */
					onChange={(e) => setF({ ...f, company: e.target.value, employee: "" })}>
					<option value="">All companies</option>
					{[...new Set(all.map((r) => companyOf(r, s.byName)).filter(Boolean))].sort()
						.map((c) => <option key={c} value={c}>{c}</option>)}
				</select>
			)}
			{/* The person picked may not be in the department picked next. */}
			<DeptPick people={people} value={f.dept} onChange={(dept) => setF({ ...f, dept, employee: "" })} />
			<EmpPick people={people.filter((e) => inDept(e, f.dept))} value={f.employee} all="All employees" onChange={(employee) => setF({ ...f, employee })} />
			{Object.values(f).some(Boolean) ? (
				<button type="button" className="embtn" onClick={() => setF(NO_FILTER)}>Clear</button>
			) : null}
			{err ? <span className="k-err" role="alert">{err}</span> : null}
		</div>
	);
}
