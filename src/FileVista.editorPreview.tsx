import { Component, ReactNode } from "react";
import { FileVistaPreviewProps } from "../typings/FileVistaProps";
import { ViewerMessage } from "./components/ViewerShell";
import {
    DownloadIcon,
    FitIcon,
    FullscreenIcon,
    MinusIcon,
    PlusIcon,
    PrintIcon,
    ReloadIcon,
    RotateIcon,
    SearchIcon,
    ZoomInIcon,
    ZoomOutIcon
} from "./components/Icons";

/** Studio Pro design mode: the widget's frame and toolbar for the chosen theme, without a file. */
export class preview extends Component<FileVistaPreviewProps> {
    render(): ReactNode {
        // Keep design mode compact; the configured height applies at runtime.
        const height = this.props.heightUnit === "pixels" && this.props.height ? `${this.props.height}px` : "400px";
        const classic = this.props.theme === "classic";

        return (
            <div
                className={classic ? "ufv-container ufv-theme-classic" : "ufv-container ufv-theme-modern"}
                style={{ height }}
            >
                {classic ? this.renderClassicToolbar() : this.renderModernToolbar()}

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

    private renderModernToolbar(): ReactNode {
        return (
            <div className="ufv-toolbar">
                <div className="ufv-toolbar-group ufv-toolbar-left">
                    <button type="button" className="ufv-icon-button" disabled aria-label="Zoom out">
                        <ZoomOutIcon />
                    </button>
                    <button type="button" className="ufv-zoom-value" disabled>
                        100%
                    </button>
                    <button type="button" className="ufv-icon-button" disabled aria-label="Zoom in">
                        <ZoomInIcon />
                    </button>
                </div>

                <div className="ufv-header-title">{this.props.headert || "FileVista"}</div>

                <div className="ufv-toolbar-group ufv-toolbar-right">
                    <button type="button" className="ufv-icon-button" disabled aria-label="Find">
                        <SearchIcon />
                    </button>
                    {this.props.showRotate && (
                        <button type="button" className="ufv-icon-button" disabled aria-label="Rotate">
                            <RotateIcon />
                        </button>
                    )}
                    {this.props.showDownload && (
                        <button type="button" className="ufv-icon-button" disabled aria-label="Download">
                            <DownloadIcon />
                        </button>
                    )}
                    {this.props.showPrint && (
                        <button type="button" className="ufv-icon-button" disabled aria-label="Print">
                            <PrintIcon />
                        </button>
                    )}
                    <button type="button" className="ufv-icon-button" disabled aria-label="Reload">
                        <ReloadIcon />
                    </button>
                    <button type="button" className="ufv-icon-button" disabled aria-label="Fullscreen">
                        <FullscreenIcon exit={false} />
                    </button>
                </div>
            </div>
        );
    }

    private renderClassicToolbar(): ReactNode {
        return (
            <div className="ufv-classic-toolbar">
                <div className="ufv-classic-group ufv-classic-left">
                    <span className="ufv-classic-title">{this.props.headert || "FileVista"}</span>
                </div>

                <div className="ufv-classic-group ufv-classic-center">
                    <span className="ufv-classic-field ufv-classic-page-input">1</span>
                    <span className="ufv-classic-page-count">/ 1</span>
                    <span className="ufv-classic-divider" />
                    <button type="button" className="ufv-classic-button" disabled aria-label="Zoom out">
                        <MinusIcon />
                    </button>
                    <span className="ufv-classic-field ufv-classic-zoom">100%</span>
                    <button type="button" className="ufv-classic-button" disabled aria-label="Zoom in">
                        <PlusIcon />
                    </button>
                    <span className="ufv-classic-divider" />
                    <button type="button" className="ufv-classic-button" disabled aria-label="Fit">
                        <FitIcon />
                    </button>
                    <button type="button" className="ufv-classic-button" disabled aria-label="Rotate">
                        <RotateIcon />
                    </button>
                </div>

                <div className="ufv-classic-group ufv-classic-right">
                    <button type="button" className="ufv-classic-button" disabled aria-label="Download">
                        <DownloadIcon />
                    </button>
                    <button type="button" className="ufv-classic-button" disabled aria-label="Print">
                        <PrintIcon />
                    </button>
                </div>
            </div>
        );
    }
}

export function getPreviewCss(): string {
    return require("./ui/FileVista.css") + require("./components/ViewerShell.css");
}
