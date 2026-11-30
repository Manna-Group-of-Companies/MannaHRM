/**
 * The site: one read on open, the URL kept in step, and the chrome around it.
 *
 * What used to be here — the menus, the page table, the rail, the top bar and
 * the page strip — moved out in the restructure of 31 August 2026. The menus
 * and pages are `routes/registry.jsx`; the addresses are `routes/router.js`;
 * the chrome is `layout/`. What is left is the three things that are genuinely
 * about the whole site rather than about one part of it: the first read, the
 * URL, and the click that closes whatever menu is open.
 */

import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { set, getState, store, useApp } from "@/store";
import { startDrafts } from "@/lib/drafts";
import { isAdmin, whoIs, whoami } from "@/api/client";
import { clearPageRules, loadPageRules } from "@/api/pagerules";
import { startLeaveRules } from "@/api/leaverules";
import Login from "@/features/auth/Login";
import { loadAll } from "@/store/thunks";
import { startRouter } from "@/routes/router";
import AppShell from "@/layout/AppShell";
import { watchSystem } from "@/lib/mode";

export default function App() {
	const dispatch = useDispatch();

	/* Before the first read, so a refresh on /attendance/shifts draws that page
	   rather than drawing the Dashboard and then replacing it. */
	useEffect(() => startRouter(), []);

	/* Follow the machine while the appearance is `system`, and stop the moment
	   somebody picks for themselves. Without this, a person who opened the app
	   at four and is still on it at seven has a light app in a dark room — which
	   is the exact complaint the palette exists to answer. */
	useEffect(() => watchSystem(() => getState().mode, () => set({ mode: getState().mode })), []);

	/* One read on open. Everything after it is a refresh somebody asked for.

	   Dispatched rather than called so the read has a pending / fulfilled /
	   rejected pair on the devtools timeline — the loader swallows its own
	   failures into the status line, and without this a load that failed left
	   nothing behind to look at. See store/thunks.js. */
	const user = useApp().user;
	useEffect(() => {
		/* Ask the site who the session belongs to. Guest means the sign-in
		   screen; anyone else means the first read. */
		whoami()
			.then((u) => set({ user: u === "Guest" ? "" : u }))
			.catch(() => set({ user: "" }));
	}, []);
	useEffect(() => {
		if (user) void dispatch(loadAll());
	}, [dispatch, user]);

	/* Half-typed forms, given back after a sign-in or a reload, and only to the
	   login that typed them. See lib/drafts.js. */
	useEffect(() => startDrafts(user, { getState, set, subscribe: store.subscribe }), [user]);

	/* Asked again for every sign-in, and cleared first, so the next person is
	   never drawn with the last one's menu. */
	useEffect(() => {
		set({ admin: null, me: null });
		clearPageRules();
		if (!user) return undefined;
		let live = true;
		isAdmin().then((admin) => { if (live) set({ admin }); });
		whoIs(user).then((me) => { if (live) set({ me }); });
		void loadPageRules();
		return () => { live = false; };
	}, [user]);

	/* HR's two leave rules, by themselves (3 October 2026): a Sunday worked
	   adds a day of Casual Leave, and the month's first absence takes one —
	   now and every half hour, for as long as somebody from HR has the page
	   open. Waits for the employee list, because designation is what says who
	   is office staff. See api/leaverules.js — and why this is a stand-in for
	   the site's own hourly jobs. */
	const admin = useApp().admin;
	const staffRead = useApp().employees.length > 0;
	useEffect(() => (admin && staffRead ? startLeaveRules() : undefined), [admin, staffRead]);

	/* Every drop-down that opens over the page — the status dots on Employee
	   Master, regularization, daily detail and salary, and the export list on
	   the In / Out report. They are the same control on their side and they
	   close the same way on ours. Bound once on the document rather than per
	   render: a menu that closes only when you click it a second time is a menu
	   people leave open. */
	useEffect(() => {
		const closeMenus = () => {
			const s = getState();
			const dda = s.dda.menu || s.dda.fmenu || s.dda.gmenu;
			const mb = s.mb.fmenu || s.mb.gmenu;
			const lv = s.apply.menu || s.apply.notifymenu;
			const sreg = s.sreg.menu || s.sreg.gmenu;
			const psl = s.psl.menu || s.psl.gmenu;
			if (s.empmenu || s.empnew || s.empmore || s.reg.menu || dda || mb || lv || sreg || psl || s.sal.menu
				|| s.adhoc.menu || s.io.menu || s.io.fmenu || s.io.gmenu || s.ctcMenu || s.asg.menu || s.catimp || s.calimp
				|| s.tbnotif || s.tbme || s.catdlg.rcdopen || s.catnew.rcdopen) {
				set({
					empmenu: false, reg: { ...s.reg, menu: false }, sal: { ...s.sal, menu: false },
					/* The header's two: the bell and the avatar. They are on every
					   page rather than on one, so they are the two most likely to be
					   left open behind somebody — which is the whole reason this
					   handler exists. */
					tbnotif: false, tbme: false,
					/* On Board → Assets Assignment carries the same dot on the same bar,
					   and its own selection with it. */
					asg: { ...s.asg, menu: false },
					// Employee Master's Add New Employee caret — its import list.
					empnew: false,
					// The ⋯ next to it — the two module imports and the export.
					empmore: false,
					// CTC / Earnings → CTC Rating Data Import, which is two items.
					ctcMenu: false,
					// Categories → the ↑, which is Data import from file and its template.
					catimp: false,
					// The calendar's own copy of that menu, behind ⭳ Data Import.
					calimp: false,
					/* Report Category Display, on the Category Type dialog. Inside a
					   modal rather than on a page, which changes nothing: it is an
					   `.empdrop` like the rest and closes on a click elsewhere. */
					catdlg: { ...s.catdlg, rcdopen: false },
					// The same list on Create Category Type.
					catnew: { ...s.catnew, rcdopen: false },
					/* The employee dot on Adhoc Payments, which is Salary Master's control
					   on a different screen and so must not share its selection. */
					adhoc: { ...s.adhoc, menu: false },
					/* A status dot, an export list and a Generate list, spread over the
					   three attendance reports — every drop-down that opens over a page. */
					dda: { ...s.dda, menu: false, fmenu: false, gmenu: false },
					mb: { ...s.mb, fmenu: false, gmenu: false },
					io: { ...s.io, menu: false, fmenu: false, gmenu: false },
					/* Two on Apply Leave: the employee search's dot and the one on Email
					   Notification To, which filter the same list. */
					apply: { ...s.apply, menu: false, notifymenu: false },
					/* Two on the Salary Register: the status dot and the Generate list,
					   which their form pins to the tab row rather than to a bar. */
					sreg: { ...s.sreg, menu: false, gmenu: false },
					/* Two on Salary Payslip: the status dot and the Generate list. That bar
					   carries no export split button — Report Output does that job on their
					   payslip screen, so there is no third menu to close. */
					psl: { ...s.psl, menu: false, gmenu: false },
				});
			}
		};
		const onClick = (e) => {
			if (!e.target?.closest?.(".empdrop")) closeMenus();
		};
		const onKey = (e) => {
			if (e.key !== "Escape") return;
			if (getState().appdialog) return set({ appdialog: "", dlgmsg: "" });
			if (getState().ioDoc) return set({ ioDoc: "" });
			if (getState().punchMap) return set({ punchMap: null });
			if (getState().punchPhoto) return set({ punchPhoto: null });
			if (getState().ddaDoc) return set({ ddaDoc: "" });
			if (getState().mbDoc) return set({ mbDoc: "" });
			if (getState().pslDoc) return set({ pslDoc: "" });
			closeMenus();
		};
		document.addEventListener("click", onClick);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("click", onClick);
			document.removeEventListener("keydown", onKey);
		};
	}, []);

	if (user === null) return null;
	if (!user) return <Login />;
	return <AppShell />;
}
