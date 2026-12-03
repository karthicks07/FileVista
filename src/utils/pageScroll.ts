import { useCallback, useEffect, useRef, useState } from "react";

/**
 * How users move between pages (PDF) or slides (presentations):
 * "scroll" shows them all one below the other, "buttons" one at a time.
 */
export type PageNavigation = "scroll" | "buttons";

/** Pages within this distance of the visible area are drawn in advance. */
const PRELOAD_MARGIN = "150% 0px";

/**
 * Tracks which pages are on or near the screen inside `root`, so a long
 * document only draws the pages that can be seen. Pass `root` null to stop.
 */
export function useVisiblePages(root: HTMLElement | null): {
    visiblePages: ReadonlySet<number>;
    observe: (page: number, element: HTMLElement | null) => void;
} {
    const [visiblePages, setVisiblePages] = useState<ReadonlySet<number>>(new Set());
    const elementsRef = useRef(new Map<number, HTMLElement>());
    const pagesRef = useRef(new WeakMap<Element, number>());
    const observerRef = useRef<IntersectionObserver | null>(null);

    useEffect(() => {
        if (!root) {
            return;
        }

        const observer = new IntersectionObserver(
            entries => {
                setVisiblePages(current => {
                    const next = new Set(current);

                    for (const entry of entries) {
                        const page = pagesRef.current.get(entry.target);

                        if (page === undefined) {
                            continue;
                        }

                        if (entry.isIntersecting) {
                            next.add(page);
                        } else {
                            next.delete(page);
                        }
                    }

                    return next;
                });
            },
            { root, rootMargin: PRELOAD_MARGIN }
        );

        elementsRef.current.forEach(element => observer.observe(element));
        observerRef.current = observer;

        return () => {
            observer.disconnect();
            observerRef.current = null;
        };
    }, [root]);

    const observe = useCallback((page: number, element: HTMLElement | null) => {
        const previous = elementsRef.current.get(page);

        if (previous && previous !== element) {
            observerRef.current?.unobserve(previous);
            elementsRef.current.delete(page);
        }

        if (element) {
            elementsRef.current.set(page, element);
            pagesRef.current.set(element, page);
            observerRef.current?.observe(element);
        }
    }, []);

    return { visiblePages, observe };
}

/** Space kept above a page when it is scrolled to the top of the view. */
const PAGE_TOP_GAP = 16;

/** The page at the top of the view: the last one whose top has scrolled past a line near the top. */
export function findPageAtScroll(container: HTMLElement, pages: ReadonlyMap<number, HTMLElement>): number | null {
    if (pages.size === 0) {
        return null;
    }

    const numbers = Array.from(pages.keys()).sort((a, b) => a - b);

    // At the very end, the last page counts even if it is short.
    if (container.scrollTop + container.clientHeight >= container.scrollHeight - 2) {
        return numbers[numbers.length - 1];
    }

    const line = container.scrollTop + Math.min(container.clientHeight * 0.3, 240);
    let current = numbers[0];

    for (const page of numbers) {
        const element = pages.get(page);

        if (element && element.offsetTop <= line) {
            current = page;
        } else {
            break;
        }
    }

    return current;
}

/** Scrolls `container` so `element` starts at the top of the view. */
export function scrollToElement(container: HTMLElement, element: HTMLElement): void {
    container.scrollTo({ top: Math.max(0, element.offsetTop - PAGE_TOP_GAP), left: container.scrollLeft });
}
