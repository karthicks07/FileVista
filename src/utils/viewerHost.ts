import { createContext, useContext, useEffect, useRef } from "react";

/**
 * Link between FileVista (toolbar, theme, rotation) and the viewer showing
 * the file. Viewers read the theme and rotation from it, report their page
 * position for the Classic toolbar's page box, and offer a print action.
 */

export type Theme = "modern" | "classic";

export interface PagePosition {
    /** 1-based. */
    page: number;
    count: number;
    unit: "page" | "slide";
}

export type PrintAction = () => Promise<void>;

export interface ViewerHostValue {
    theme: Theme;
    /** Clockwise rotation in degrees: 0, 90, 180 or 270. */
    rotation: number;
    /** Turns the view by `delta` degrees (positive is clockwise). */
    rotate: (delta: number) => void;
    reportPages: (position: PagePosition | null, goTo: ((page: number) => void) | null) => void;
    registerPrint: (print: PrintAction | null) => void;
}

export const ViewerHostContext = createContext<ViewerHostValue>({
    theme: "modern",
    rotation: 0,
    rotate: () => undefined,
    reportPages: () => undefined,
    registerPrint: () => undefined
});

export function useViewerHost(): ViewerHostValue {
    return useContext(ViewerHostContext);
}

/** Offers `print` to the toolbar's print button while it is not null. */
export function usePrintAction(print: PrintAction | null): void {
    const { registerPrint } = useViewerHost();
    const printRef = useRef(print);
    const available = print !== null;

    useEffect(() => {
        printRef.current = print;
    });

    useEffect(() => {
        if (!available) {
            return;
        }

        registerPrint(() => printRef.current?.() ?? Promise.resolve());
        return () => registerPrint(null);
    }, [available, registerPrint]);
}

/** Reports the viewer's page position (null when it has none) and how to go to a page. */
export function usePagePosition(position: PagePosition | null, goTo: (page: number) => void): void {
    const { reportPages } = useViewerHost();
    const goToRef = useRef(goTo);
    const page = position?.page ?? 0;
    const count = position?.count ?? 0;
    const unit = position?.unit ?? "page";

    useEffect(() => {
        goToRef.current = goTo;
    });

    useEffect(() => {
        reportPages(count > 0 ? { page, count, unit } : null, count > 0 ? target => goToRef.current(target) : null);
    }, [page, count, unit, reportPages]);

    useEffect(() => () => reportPages(null, null), [reportPages]);
}

/**
 * Box for content turned by `rotation` degrees: its size, and the transform
 * that turns content of `width` x `height` around the box's center.
 */
export function getRotatedBox(
    width: number,
    height: number,
    rotation: number
): { boxWidth: number; boxHeight: number; transform: string } {
    const sideways = rotation % 180 !== 0;

    return {
        boxWidth: sideways ? height : width,
        boxHeight: sideways ? width : height,
        transform: `translate(-50%, -50%) rotate(${rotation}deg)`
    };
}
