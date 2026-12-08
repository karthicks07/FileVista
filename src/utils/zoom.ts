import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** How long a zoom gesture must pause before pages are redrawn sharply (ms). */
export const ZOOM_SETTLE_DELAY = 180;

/**
 * `value`, but only after it has stopped changing for `delay` ms.
 *
 * Zooming resizes the page at once (cheap: CSS sizes), while redrawing a PDF
 * page or slide at the new resolution is expensive. Viewers lay out with the
 * live zoom and draw with the settled one, so a wheel or pinch gesture stays
 * smooth and the sharp redraw happens once, when the gesture pauses.
 */
export function useSettledValue<T>(value: T, delay = ZOOM_SETTLE_DELAY): T {
    const [settled, setSettled] = useState(value);

    useEffect(() => {
        const timeoutId = setTimeout(() => setSettled(value), delay);
        return () => clearTimeout(timeoutId);
    }, [value, delay]);

    return settled;
}

interface ScrollAnchor {
    /** Position of the view's center, as a fraction of the content size. */
    x: number;
    y: number;
    atTop: boolean;
}

/**
 * Keeps the same part of the document in view when the zoom changes: the
 * point at the center of the view stays at the center (the top stays at the
 * top). Without it, zooming a long document jumps to an unrelated place.
 */
export function useZoomScrollAnchor(container: HTMLElement | null, zoom: unknown): void {
    const anchorRef = useRef<ScrollAnchor | null>(null);

    useEffect(() => {
        if (!container) {
            return;
        }

        const record = (): void => {
            const { scrollLeft, scrollTop, clientWidth, clientHeight, scrollWidth, scrollHeight } = container;

            anchorRef.current = {
                x: scrollWidth > 0 ? (scrollLeft + clientWidth / 2) / scrollWidth : 0.5,
                y: scrollHeight > 0 ? (scrollTop + clientHeight / 2) / scrollHeight : 0,
                atTop: scrollTop <= 0
            };
        };

        record();
        container.addEventListener("scroll", record, { passive: true });

        return () => container.removeEventListener("scroll", record);
    }, [container]);

    useLayoutEffect(() => {
        const anchor = anchorRef.current;

        if (container && anchor) {
            restoreAnchor(container, anchor);
        }
        // Only a zoom change moves the view.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [zoom]);
}

function restoreAnchor(container: HTMLElement, anchor: ScrollAnchor): void {
    const { clientWidth, clientHeight, scrollWidth, scrollHeight } = container;

    container.scrollTo({
        left: anchor.x * scrollWidth - clientWidth / 2,
        top: anchor.atTop ? 0 : anchor.y * scrollHeight - clientHeight / 2
    });
}
