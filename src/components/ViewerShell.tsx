import { ReactNode } from "react";
import "./ViewerShell.css";

interface ViewerStatusProps {
    message: string;
}

/** Loading indicator shown on top of the viewer body. */
export function ViewerStatus({ message }: ViewerStatusProps): ReactNode {
    return (
        <div className="ufv-viewer-status" role="status" aria-live="polite">
            <span className="ufv-spinner" aria-hidden="true" />
            <span>{message}</span>
        </div>
    );
}

interface ViewerErrorProps {
    title: string;
    message: string;
}

/** Error panel used by every viewer. */
export function ViewerError({ title, message }: ViewerErrorProps): ReactNode {
    return (
        <div className="ufv-viewer-message" role="alert">
            <div className="ufv-viewer-message-icon ufv-viewer-message-icon--error" aria-hidden="true">
                !
            </div>
            <h3>{title}</h3>
            <p>{message}</p>
        </div>
    );
}

interface ViewerMessageProps {
    badge: string;
    title: string;
    message: string;
}

/** Neutral message (no file, unsupported format, ...). */
export function ViewerMessage({ badge, title, message }: ViewerMessageProps): ReactNode {
    return (
        <div className="ufv-viewer-message">
            <div className="ufv-viewer-message-icon">{badge}</div>
            <h3>{title}</h3>
            <p>{message}</p>
        </div>
    );
}
