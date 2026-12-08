import { ReactNode } from "react";

/* Toolbar icons. Stroke icons on a 24 x 24 grid; colour comes from CSS
   (stroke: currentColor), so they fit both the Modern and Classic themes. */

export function SearchIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="M16 16l5 5" />
        </svg>
    );
}

export function ZoomOutIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="M16 16l5 5M7.5 10.8h6.6" />
        </svg>
    );
}

export function ZoomInIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="M16 16l5 5M10.8 7.5v6.6M7.5 10.8h6.6" />
        </svg>
    );
}

export function MinusIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h14" />
        </svg>
    );
}

export function PlusIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
        </svg>
    );
}

/** Fit to view: a page with arrows to its edges. */
export function FitIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="3" width="12" height="18" rx="1.5" />
            <path d="M12 6.5v3M10.6 8l1.4-1.5L13.4 8M12 17.5v-3M10.6 16l1.4 1.5 1.4-1.5" />
        </svg>
    );
}

/** Rotate counterclockwise: a turning arrow around a page. */
export function RotateIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7.5 9.5 12.5 4.5l6 6-5 5z" />
            <path d="M4 13a8 8 0 0 0 12.2 6.8" />
            <path d="M4 9v4h4" />
        </svg>
    );
}

export function PrintIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 8V3.5h10V8" />
            <rect x="3.5" y="8" width="17" height="8.5" rx="2" />
            <path d="M7 14h10v6.5H7z" />
            <path d="M16.5 11h.01" />
        </svg>
    );
}

export function DownloadIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />
        </svg>
    );
}

export function FullscreenIcon({ exit }: { exit: boolean }): ReactNode {
    return exit ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
        </svg>
    ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
        </svg>
    );
}

export function ChevronLeftIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
        </svg>
    );
}

export function ChevronRightIcon(): ReactNode {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 18l6-6-6-6" />
        </svg>
    );
}

/** The FileVista reload icon (drawn exactly as supplied, see ufv-refresh-icon in FileVista.css). */
export function ReloadIcon(): ReactNode {
    return (
        <svg className="ufv-refresh-icon" width="14" height="17" viewBox="0 0 14 17" fill="none" aria-hidden="true">
            <path
                d="M5.26416 11.5833H1.09749V15.75M8.59749 4.91667H12.7642V0.75M0.75 5.75284C1.21724 4.59638 1.99953 3.5942 3.00795 2.86019C4.01638 2.12618 5.21154 1.6896 6.45562 1.60042C7.6997 1.51125 8.94311 1.77284 10.0459 2.35551C11.1487 2.93819 12.0652 3.81878 12.6926 4.89677M13.1121 10.7476C12.6449 11.904 11.8626 12.9062 10.8542 13.6402C9.84574 14.3742 8.6518 14.8102 7.40772 14.8994C6.16363 14.9886 4.91921 14.727 3.81641 14.1444C2.7136 13.5617 1.79651 12.6813 1.16911 11.6033"
                stroke="#1877F2"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}
