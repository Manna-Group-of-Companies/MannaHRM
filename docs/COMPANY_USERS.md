# Company dashboards and their logins

Asked for on 16 September 2026: three dashboards — **HR, Attendance, Payroll** —
for each of four companies, and a login per company that sees only its own.

## The dashboards

Dashboard module → three new tabs after Approvals:

| Tab | Address | What it reads |
|---|---|---|
| HR Dashboard | `/dashboard/hr` | `Employee` (already loaded) and open `Leave Application` |
| Attendance Dashboard | `/dashboard/attendance` | today's `Employee Checkin`, approved leave today, the month's `Attendance`, pending corrections |
| Payroll Dashboard | `/dashboard/payroll` | the month's `Salary Slip`, `Salary Structure Assignment`, `Payroll Entry` |

Each page has a company strip and (Attendance, Payroll) a month picker. The
arithmetic is `client/src/lib/companydash.js`, tested in
`client/tests/companydash.test.js`.

## The logins

| Company | Login | Roles | Lock |
|---|---|---|---|
| Hi-Tech Rubber Industries | `hitechrubber@gmail.com` | HR Manager, HR User | User Permission → Company |
| Manna Rubber Products Private Limited | `mannarubber@gmail.com` | HR Manager, HR User | User Permission → Company |
| Manna Treads | `mannatreads@gmail.com` | HR Manager, HR User | User Permission → Company |
| Manna Tyre Retreads | `mannatyreretreads@gmail.com` | HR Manager, HR User | User Permission → Company |

Passwords follow Manna's `Stem@2026` convention and are **not** written here.
Change them after first sign-in.

**The lock is the User Permission, not the dashboard.** It applies to all
doctypes, so the site itself filters employees, punches, attendance and slips.
A company login reads exactly one `Company`, and the dashboard sets its picker
to that one — a courtesy, never the permission (CLAUDE.md §5).

### Time corrections go to the employee's company (30 November 2026)

HR asked that a correction raised on the phone app go to the company the
employee belongs to, and be decided by group HR and that company's own logins —
nobody from another company. `manna_hr/permissions.py` (`correction_scope`)
holds the rule on the site:

| Login | Sees and decides |
|---|---|
| An HR role (`HR Manager`, `HR User`, `System Manager`) with **no** Company lock | Every company — group HR |
| An HR role **with** a Company lock — the four logins above | That company's corrections only |
| `Manna Attendance Approver`, no HR role | Their direct reports in their own company |
| Anybody else | Their own, and decides none |

Nobody decides their own correction. A Company lock alone decides nothing:
ERPNext gives one to every Employee with a login. The correction's `company` is
set from its employee on the site, whatever a client sends
(`_send_to_the_employees_company`), and an approval or rejection from outside
that company is refused on every path (`_refuse_a_decision_from_another_company`).
The dashboard asks `manna_hr.api.my_correction_scope` and lists only what the
login may decide. On a site without that method (manna_hr not deployed), it
uses the companies the login can read instead — one for a company login, all of
them for group HR — so the dashboard never depends on one named approver.

**Leave goes the same way** (same day). Every login has the Approvals → Leave
queue, holding its own company's open applications, or every company's for
group HR. The site enforces it without manna_hr: hrms requires `company` on a
Leave Application and Frappe's Company lock filters it. hrms does not require
the approver to be the named `leave_approver` (the phone app still names
`hr@mannarubber.com`, which only decides who hrms notifies).

**Group HR must hold no Company lock**, or it is a company login for this rule.

Earlier logins — `hri.hr@`, `mrppl.hr@`, `mt.hr@`, `mtr.hr@`, `hitech.hr@`,
`treads.hr@`, `retreads.hr@` — were disabled on 16 September 2026, their roles
and Company locks removed. Delete them on the desk if they are not wanted.

`python tools/create_company_users.py` reports the state; `--apply` creates
anything missing.
