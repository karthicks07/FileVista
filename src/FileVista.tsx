import { Component, CSSProperties, ReactNode, createRef } from "react";
import classNames from "classnames";
import { FileValue, ValueStatus } from "mendix";
import { FileVistaContainerProps } from "../typings/FileVistaProps";
import { PdfPreview } from "./components/PdfPreview";
import { ImagePreview } from "./components/ImagePreview";
import { MediaPreview } from "./components/MediaPreview";
import { DocxPreview } from "./components/DocxPreview";
import { SpreadsheetPreview } from "./components/SpreadsheetPreview";
import { PresentationPreview } from "./components/PresentationPreview";
import { TextCodePreview } from "./components/TextCodePreview";
import { ViewerMessage, ViewerStatus } from "./components/ViewerShell";
import "./ui/FileVista.css";

type FileCategory =
    | "pdf"
    | "image"
    | "video"
    | "audio"
    | "document"
    | "spreadsheet"
    | "presentation"
    | "text"
    | "code"
    | "archive"
    | "unknown";

interface FileVistaState {
    isFullscreen: boolean;
    /** Percentage, 100 = fitted / actual size. */
    zoom: number;
    refreshKey: number;
}

/** Zoom levels used by the toolbar buttons (percent). */
const ZOOM_LEVELS = [50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300];
const MIN_ZOOM = ZOOM_LEVELS[0];
const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1];

const CATEGORIES: Record<string, FileCategory> = {
    pdf: "pdf",

    png: "image",
    jpg: "image",
    jpeg: "image",
    gif: "image",
    bmp: "image",
    webp: "image",
    svg: "image",
    ico: "image",

    mp4: "video",
    webm: "video",
    ogv: "video",
    mov: "video",

    mp3: "audio",
    wav: "audio",
    ogg: "audio",
    m4a: "audio",
    aac: "audio",

    doc: "document",
    docx: "document",
    odt: "document",
    rtf: "document",

    xls: "spreadsheet",
    xlsx: "spreadsheet",
    csv: "spreadsheet",
    ods: "spreadsheet",

    ppt: "presentation",
    pptx: "presentation",
    odp: "presentation",

    txt: "text",
    md: "text",
    log: "text",
    xml: "text",
    json: "text",

    js: "code",
    jsx: "code",
    ts: "code",
    tsx: "code",
    css: "code",
    html: "code",
    java: "code",
    py: "code",
    sql: "code",
    c: "code",
    cpp: "code",

    zip: "archive"
};

const TYPE_LABELS: Record<FileCategory, string> = {
    pdf: "PDF document",
    image: "Image",
    video: "Video",
    audio: "Audio",
    document: "Document",
    spreadsheet: "Spreadsheet",
    presentation: "Presentation",
    text: "Text file",
    code: "Code file",
    archive: "ZIP archive",
    unknown: "This file type"
};

/** Extensions that have a working viewer. Everything else shows a message. */
const SUPPORTED_EXTENSIONS = new Set(
    Object.keys(CATEGORIES).filter(extension => {
        const category = CATEGORIES[extension];

        if (category === "document") {
            return extension === "docx";
        }

        if (category === "presentation") {
            return extension === "pptx";
        }

        return category !== "archive";
    })
);

/** Viewers where zooming makes sense. */
const ZOOMABLE_CATEGORIES = new Set<FileCategory>([
    "pdf",
    "image",
    "document",
    "spreadsheet",
    "presentation",
    "text",
    "code"
]);

export class FileVista extends Component<FileVistaContainerProps, FileVistaState> {
    private viewerRef = createRef<HTMLDivElement>();

    constructor(props: FileVistaContainerProps) {
        super(props);

        this.state = {
            isFullscreen: false,
            zoom: 100,
            refreshKey: 0
        };
    }

    componentDidMount(): void {
        document.addEventListener("fullscreenchange", this.handleFullscreenChange);
    }

    componentDidUpdate(previousProps: FileVistaContainerProps): void {
        // A different file starts again at 100 %.
        if (previousProps.file?.value?.uri !== this.props.file?.value?.uri && this.state.zoom !== 100) {
            this.setState({ zoom: 100 });
        }
    }

    componentWillUnmount(): void {
        document.removeEventListener("fullscreenchange", this.handleFullscreenChange);
    }

    private handleFullscreenChange = (): void => {
        this.setState({ isFullscreen: document.fullscreenElement === this.viewerRef.current });
    };

    private handleZoomIn = (): void => {
        this.setState(current => ({
            zoom: ZOOM_LEVELS.find(level => level > current.zoom) ?? MAX_ZOOM
        }));
    };

    private handleZoomOut = (): void => {
        this.setState(current => ({
            zoom: [...ZOOM_LEVELS].reverse().find(level => level < current.zoom) ?? MIN_ZOOM
        }));
    };

    private handleZoomReset = (): void => {
        this.setState({ zoom: 100 });
    };

    private handleRefresh = (): void => {
        this.setState(current => ({
            refreshKey: current.refreshKey + 1,
            zoom: 100
        }));
    };

    private handleFullscreen = async (): Promise<void> => {
        const viewer = this.viewerRef.current;

        if (!viewer) {
            return;
        }

        try {
            if (document.fullscreenElement === viewer) {
                await document.exitFullscreen();
            } else {
                await viewer.requestFullscreen();
            }
        } catch (error) {
            console.error("Fullscreen operation failed:", error);
        }
    };

    private getFile(): FileValue | undefined {
        return this.props.file?.value;
    }

    private getFileName(): string {
        return this.getFile()?.name || "Unknown file";
    }

    private getFileExtension(): string {
        const fileName = this.getFile()?.name ?? "";
        const lastDot = fileName.lastIndexOf(".");

        return lastDot === -1 ? "" : fileName.substring(lastDot + 1).toLowerCase();
    }

    private getFileCategory(): FileCategory {
        return CATEGORIES[this.getFileExtension()] ?? "unknown";
    }

    private isZoomable(): boolean {
        return (
            Boolean(this.getFile()?.uri) &&
            SUPPORTED_EXTENSIONS.has(this.getFileExtension()) &&
            ZOOMABLE_CATEGORIES.has(this.getFileCategory())
        );
    }

    private getContainerStyle(): CSSProperties {
        const { heightUnit, height } = this.props;
        const value = height && height > 0 ? height : 600;
        let resolvedHeight: string;

        switch (heightUnit) {
            case "percentageOfParent":
                resolvedHeight = `${value}%`;
                break;
            case "percentageOfView":
                resolvedHeight = `${value}vh`;
                break;
            default:
                resolvedHeight = `${value}px`;
        }

        return { height: resolvedHeight, ...this.props.style };
    }

    private renderPreview(): ReactNode {
        const file = this.getFile();
        const fileUrl = file?.uri ?? "";
        const fileName = this.getFileName();
        const extension = this.getFileExtension();
        const category = this.getFileCategory();
        const zoom = this.state.zoom / 100;

        if (this.props.file?.status === ValueStatus.Loading && !fileUrl) {
            return (
                <div className="ufv-viewer">
                    <div className="ufv-viewer-body">
                        <ViewerStatus message="Loading file..." />
                    </div>
                </div>
            );
        }

        if (!file || !fileUrl) {
            return this.renderMessage(
                "FILE",
                "No file selected",
                "Configure a System.FileDocument object in the widget properties."
            );
        }

        if (!SUPPORTED_EXTENSIONS.has(extension)) {
            return this.renderMessage(
                extension.toUpperCase() || "FILE",
                "Preview not available",
                extension
                    ? `${TYPE_LABELS[category]} files (.${extension}) cannot be previewed yet.`
                    : "The file has no extension, so its type cannot be determined."
            );
        }

        switch (category) {
            case "pdf":
                return <PdfPreview url={fileUrl} fileName={fileName} zoom={zoom} />;
            case "image":
                return <ImagePreview url={fileUrl} fileName={fileName} zoom={zoom} />;
            case "video":
            case "audio":
                return <MediaPreview url={fileUrl} fileName={fileName} mediaType={category} />;
            case "document":
                return <DocxPreview url={fileUrl} fileName={fileName} zoom={zoom} />;
            case "spreadsheet":
                return <SpreadsheetPreview url={fileUrl} fileName={fileName} zoom={zoom} />;
            case "presentation":
                return <PresentationPreview url={fileUrl} fileName={fileName} zoom={zoom} />;
            case "text":
            case "code":
                return <TextCodePreview url={fileUrl} fileName={fileName} zoom={zoom} />;
            default:
                return null;
        }
    }

    private renderMessage(badge: string, title: string, message: string): ReactNode {
        return (
            <div className="ufv-viewer">
                <div className="ufv-viewer-body">
                    <ViewerMessage badge={badge} title={title} message={message} />
                </div>
            </div>
        );
    }

    render(): ReactNode {
        const hasFile = Boolean(this.getFile()?.uri);
        const canZoom = this.isZoomable();
        const { zoom, isFullscreen, refreshKey } = this.state;
        const headerText = this.props.headert?.value ?? "";
        const zoomUnavailable = hasFile && !canZoom ? "Zoom is not available for this file type" : undefined;

        return (
            <div
                className={classNames("ufv-container", this.props.class)}
                style={this.getContainerStyle()}
                ref={this.viewerRef}
                tabIndex={this.props.tabIndex}
            >
                <div className="ufv-toolbar">
                    <div className="ufv-toolbar-group ufv-toolbar-left">
                        <button
                            type="button"
                            className="ufv-icon-button"
                            onClick={this.handleZoomOut}
                            disabled={!canZoom || zoom <= MIN_ZOOM}
                            aria-label="Zoom out"
                            title={zoomUnavailable ?? "Zoom out"}
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="10.8" cy="10.8" r="6.8" />
                                <path d="M16 16l5 5M7.5 10.8h6.6" />
                            </svg>
                        </button>

                        <button
                            type="button"
                            className="ufv-zoom-value"
                            onClick={this.handleZoomReset}
                            disabled={!canZoom || zoom === 100}
                            aria-label={`Zoom ${zoom}%. Reset to 100%`}
                            title={zoomUnavailable ?? "Reset zoom"}
                        >
                            {canZoom ? `${zoom}%` : "–"}
                        </button>

                        <button
                            type="button"
                            className="ufv-icon-button"
                            onClick={this.handleZoomIn}
                            disabled={!canZoom || zoom >= MAX_ZOOM}
                            aria-label="Zoom in"
                            title={zoomUnavailable ?? "Zoom in"}
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="10.8" cy="10.8" r="6.8" />
                                <path d="M16 16l5 5M10.8 7.5v6.6M7.5 10.8h6.6" />
                            </svg>
                        </button>
                    </div>

                    <div className="ufv-header-title" title={headerText}>
                        {headerText}
                    </div>

                    <div className="ufv-toolbar-group ufv-toolbar-right">
                        <button
                            type="button"
                            className="ufv-icon-button"
                            onClick={this.handleRefresh}
                            disabled={!hasFile}
                            aria-label="Reload preview"
                            title="Reload"
                        >
                            <svg
                                className="ufv-refresh-icon"
                                width="14"
                                height="17"
                                viewBox="0 0 14 17"
                                fill="none"
                                aria-hidden="true"
                            >
                                <path
                                    d="M5.26416 11.5833H1.09749V15.75M8.59749 4.91667H12.7642V0.75M0.75 5.75284C1.21724 4.59638 1.99953 3.5942 3.00795 2.86019C4.01638 2.12618 5.21154 1.6896 6.45562 1.60042C7.6997 1.51125 8.94311 1.77284 10.0459 2.35551C11.1487 2.93819 12.0652 3.81878 12.6926 4.89677M13.1121 10.7476C12.6449 11.904 11.8626 12.9062 10.8542 13.6402C9.84574 14.3742 8.6518 14.8102 7.40772 14.8994C6.16363 14.9886 4.91921 14.727 3.81641 14.1444C2.7136 13.5617 1.79651 12.6813 1.16911 11.6033"
                                    stroke="#1877F2"
                                    strokeWidth="1.5"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                />
                            </svg>
                        </button>

                        <button
                            type="button"
                            className="ufv-icon-button"
                            onClick={this.handleFullscreen}
                            disabled={!hasFile && !isFullscreen}
                            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                            title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                        >
                            {isFullscreen ? (
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
                                </svg>
                            ) : (
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
                                </svg>
                            )}
                        </button>
                    </div>
                </div>

                <div className="ufv-preview-area">
                    {/* Keyed by file and reload counter: every viewer starts with fresh state. */}
                    <div className="ufv-preview-content" key={`${refreshKey}|${this.getFile()?.uri ?? ""}`}>
                        {this.renderPreview()}
                    </div>
                </div>
            </div>
        );
    }
}
