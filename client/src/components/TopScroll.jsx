import { useCallback, useEffect, useRef, useState } from "react";

/** A `Scroll` with its scrollbar above it as well as below (HR, 31 December
 *  2026). A month of a person is taller than the screen, so the bar under it
 *  was out of sight from every row but the last — and with it the late, early
 *  and AR columns. The one above stays under the header while the rows pass.
 *
 *  The browser draws one bar per box and only at its foot, so this is a second,
 *  empty box as wide inside as the table, and each moves the other. It is for
 *  the mouse alone: a screen reader and the keyboard already have the table. */
export default function TopScroll({ children, style }) {
	const box = useRef(null);
	const bar = useRef(null);
	const [wide, setWide] = useState(0);

	const measure = useCallback(() => {
		const el = box.current;
		if (!el) return;
		/* The table's box has a border and this one has none, so without it the
		   bar would stop two pixels short of the last column. */
		const border = Math.max(0, el.offsetWidth - el.clientWidth);
		setWide(el.scrollWidth > el.clientWidth + 1 ? el.scrollWidth + border : 0);
	}, []);
	/* After every render, for rows that arrive; and on its own resize, for the
	   rail being shut, which renders nothing here. */
	useEffect(measure);
	useEffect(() => {
		if (typeof ResizeObserver === "undefined") return undefined;
		const seen = new ResizeObserver(measure);
		seen.observe(box.current);
		return () => seen.disconnect();
	}, [measure]);
	/* The bar arrives after the table may already have been moved. */
	useEffect(() => { if (wide && bar.current) bar.current.scrollLeft = box.current.scrollLeft; }, [wide]);

	/* Only on a real difference: setting it back a fraction of a pixel would
	   have the two boxes answering each other. */
	const follow = (from, to) => {
		if (from.current && to.current && Math.abs(from.current.scrollLeft - to.current.scrollLeft) > 1) {
			to.current.scrollLeft = from.current.scrollLeft;
		}
	};

	return (
		<div className="topscrollwrap">
			{wide ? (
				<div className="topscroll" ref={bar} aria-hidden="true" tabIndex={-1} onScroll={() => follow(bar, box)}>
					<div style={{ width: wide }} />
				</div>
			) : null}
			<div className="scroll" style={style} ref={box} onScroll={() => follow(box, bar)}>
				{children}
			</div>
		</div>
	);
}
