import { useEffect } from "react";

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
		const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		el.scrollTo({
			left: Math.max(0, active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2),
			behavior: smooth ? "smooth" : "auto",
		});
	}, [ref, at]);
}
