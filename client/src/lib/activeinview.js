import { useCallback, useEffect, useState } from "react";

const glide = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** Where a strip has to be scrolled to for `item` to sit in its middle.
 *
 *  Measured from the strip's own edge, never by `offsetLeft`: that counts from
 *  the nearest positioned ancestor, which for Employee Profile is the page. The
 *  strip went too far by everything to its left, and the tab just pressed was
 *  the one it scrolled out of sight (31 December 2026). */
export function centredAt(strip, item) {
	const s = strip.getBoundingClientRect();
	const i = item.getBoundingClientRect();
	return Math.max(0, strip.scrollLeft + (i.left - s.left) - (strip.clientWidth - i.width) / 2);
}

/** Whether a strip has more to its left and to its right, and a way to move it
 *  most of its width either way — for the arrows over a strip that draws no
 *  scrollbar. Measured after every render, because opening a group of tabs
 *  makes the strip longer without resizing it. */
export function useStripArrows(ref) {
	const [ends, setEnds] = useState({ left: false, right: false });
	const measure = useCallback(() => {
		const el = ref.current;
		if (!el) return;
		/* A pixel of slack: a zoomed page stops at a fraction short of the end. */
		const left = el.scrollLeft > 1;
		const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
		setEnds((was) => (was.left === left && was.right === right ? was : { left, right }));
	}, [ref]);
	useEffect(measure);
	useEffect(() => {
		window.addEventListener("resize", measure);
		return () => window.removeEventListener("resize", measure);
	}, [measure]);
	const move = (way) => {
		const el = ref.current;
		el?.scrollTo({ left: el.scrollLeft + way * el.clientWidth * 0.7, behavior: glide() });
	};
	return { ...ends, move, onScroll: measure };
}

/** Keep the open page's button on screen in a strip that scrolls sideways.
 *
 *  `ref` is the strip, `at` anything that changes when the page does. The open
 *  one is found by `aria-current="page"`, which both strips already say.
 *
 *  `scrollLeft` rather than `scrollIntoView`, which also scrolls the page
 *  vertically and would jump the panel you just opened out of view. */
export function useActiveInView(ref, at) {
	useEffect(() => {
		const el = ref.current;
		const active = el?.querySelector('[aria-current="page"]');
		if (!el || !active || el.scrollWidth <= el.clientWidth) return;
		el.scrollTo({ left: centredAt(el, active), behavior: glide() });
	}, [ref, at]);
}
