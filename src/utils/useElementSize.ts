import { useLayoutEffect, useState } from "react";

export interface ElementSize {
    width: number;
    height: number;
}

/**
 * Tracks the content-box size (excluding padding and scrollbars) of an element.
 * Returns a callback ref so it also works for elements that mount later.
 */
export function useElementSize<T extends HTMLElement>(): [(element: T | null) => void, ElementSize, T | null] {
    const [element, setElement] = useState<T | null>(null);
    const [size, setSize] = useState<ElementSize>({ width: 0, height: 0 });

    useLayoutEffect(() => {
        if (!element) {
            return;
        }

        const observer = new ResizeObserver(entries => {
            const rect = entries[0]?.contentRect;

            if (!rect) {
                return;
            }

            const width = Math.floor(rect.width);
            const height = Math.floor(rect.height);

            setSize(current => (current.width === width && current.height === height ? current : { width, height }));
        });

        observer.observe(element);

        return () => observer.disconnect();
    }, [element]);

    return [setElement, size, element];
}
