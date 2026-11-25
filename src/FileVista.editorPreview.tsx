import { Component, ReactNode } from "react";
import { FileVistaPreviewProps } from "../typings/FileVistaProps";
import { ViewerMessage } from "./components/ViewerShell";

export class preview extends Component<FileVistaPreviewProps> {
    render(): ReactNode {
        // Keep design mode compact; the configured height applies at runtime.
        const height = this.props.heightUnit === "pixels" && this.props.height ? `${this.props.height}px` : "400px";

        return (
            <div className="ufv-container" style={{ height }}>
                <div className="ufv-toolbar">
                    <div className="ufv-toolbar-group ufv-toolbar-left">
                        <button type="button" className="ufv-icon-button" disabled aria-label="Zoom out">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="10.8" cy="10.8" r="6.8" />
                                <path d="M16 16l5 5M7.5 10.8h6.6" />
                            </svg>
                        </button>
                        <button type="button" className="ufv-zoom-value" disabled>
                            100%
                        </button>
                        <button type="button" className="ufv-icon-button" disabled aria-label="Zoom in">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="10.8" cy="10.8" r="6.8" />
                                <path d="M16 16l5 5M10.8 7.5v6.6M7.5 10.8h6.6" />
                            </svg>
                        </button>
                    </div>

                    <div className="ufv-header-title">{this.props.headert || "FileVista"}</div>

                    <div className="ufv-toolbar-group ufv-toolbar-right">
                        <button type="button" className="ufv-icon-button" disabled aria-label="Reload">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M20 7v5h-5M4 17v-5h5" />
                                <path d="M5.6 9a7 7 0 0 1 11.8-2L20 12M4 12l2.6 5a7 7 0 0 0 11.8-2" />
                            </svg>
                        </button>
                        <button type="button" className="ufv-icon-button" disabled aria-label="Fullscreen">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
                            </svg>
                        </button>
                    </div>
                </div>

                <div className="ufv-preview-area">
                    <div className="ufv-preview-content">
                        <div className="ufv-viewer">
                            <div className="ufv-viewer-body">
                                <ViewerMessage
                                    badge="FILE"
                                    title="FileVista"
                                    message="The file preview will appear here."
                                />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }
}

export function getPreviewCss(): string {
    return require("./ui/FileVista.css") + require("./components/ViewerShell.css");
}
