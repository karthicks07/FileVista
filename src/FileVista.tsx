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
import { SearchBar } from "./components/SearchBar";
import { EMPTY_SEARCH_RESULT, SearchContext, SearchContextValue, SearchRequest, SearchResult } from "./utils/search";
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
    searchOpen: boolean;
    /** Text in the search box, as typed. */
    searchText: string;
    /** What the viewer searches for: the typed text, applied after a short pause. */
    searchRequest: SearchRequest;
    searchResult: SearchResult;
}

/** Pause after typing before the viewer starts searching (ms). */
const SEARCH_DELAY = 250;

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
    mkv: "video",
    m4v: "video",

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

/** Viewers with text the in-widget search can find. */
const SEARCHABLE_CATEGORIES = new Set<FileCategory>(["pdf", "document", "spreadsheet", "presentation", "text", "code"]);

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
    private searchInputRef = createRef<HTMLInputElement>();
    private searchTimer: ReturnType<typeof setTimeout> | undefined;
    private searchContext: SearchContextValue;

    constructor(props: FileVistaContainerProps) {
        super(props);

        this.state = {
            isFullscreen: false,
            zoom: 100,
            refreshKey: 0,
            searchOpen: false,
            searchText: "",
            searchRequest: { query: "", step: 0, direction: 1 },
            searchResult: EMPTY_SEARCH_RESULT
        };
        this.searchContext = { request: this.state.searchRequest, report: this.handleSearchReport };
    }

    componentDidMount(): void {
        document.addEventListener("fullscreenchange", this.handleFullscreenChange);
        document.addEventListener("keydown", this.handleDocumentKeyDown, true);
    }

    componentDidUpdate(previousProps: FileVistaContainerProps): void {
        if (previousProps.file?.value?.uri === this.props.file?.value?.uri) {
            return;
        }

        // A different file starts again at 100 %.
        if (this.state.zoom !== 100) {
            this.setState({ zoom: 100 });
        }

        if (this.state.searchOpen && !this.isSearchable()) {
            this.closeSearch();
        }
    }

    componentWillUnmount(): void {
        document.removeEventListener("fullscreenchange", this.handleFullscreenChange);
        document.removeEventListener("keydown", this.handleDocumentKeyDown, true);
        clearTimeout(this.searchTimer);
    }

    /**
     * Ctrl+F (Cmd+F on macOS) opens the widget's own search while the widget
     * has focus or is fullscreen: the browser's find bar cannot see text drawn
     * on a canvas (PDF pages, slides). For other file types, or when focus is
     * elsewhere on the page, the browser's own Ctrl+F is left alone.
     */
    private handleDocumentKeyDown = (event: KeyboardEvent): void => {
        const container = this.viewerRef.current;

        if (!container || event.defaultPrevented) {
            return;
        }

        const active = document.fullscreenElement === container || container.contains(document.activeElement);

        if (!active) {
            return;
        }

        const isFind = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f";

        if (isFind && this.isSearchable()) {
            event.preventDefault();
            this.openSearch();
        } else if (event.key === "F3" && this.state.searchOpen) {
            event.preventDefault();
            this.moveSearch(event.shiftKey ? -1 : 1);
        }
    };

    private openSearch = (): void => {
        const focusInput = (): void => {
            this.searchInputRef.current?.focus();
            this.searchInputRef.current?.select();
        };

        if (this.state.searchOpen) {
            focusInput();
        } else {
            this.setState({ searchOpen: true }, focusInput);
        }
    };

    private closeSearch = (): void => {
        clearTimeout(this.searchTimer);
        const hadFocus = this.searchInputRef.current === document.activeElement;

        this.setState(
            current => ({
                searchOpen: false,
                searchText: "",
                searchRequest: { query: "", step: current.searchRequest.step, direction: 1 },
                searchResult: EMPTY_SEARCH_RESULT
            }),
            () => {
                // Keep keyboard focus inside the widget (fullscreen, arrow keys).
                if (hadFocus) {
                    this.viewerRef.current?.querySelector<HTMLElement>(".ufv-viewer-body[tabindex='0']")?.focus();
                }
            }
        );
    };

    private toggleSearch = (): void => {
        if (this.state.searchOpen) {
            this.closeSearch();
        } else {
            this.openSearch();
        }
    };

    private handleSearchChange = (value: string): void => {
        clearTimeout(this.searchTimer);
        this.setState({ searchText: value }, () => {
            this.searchTimer = setTimeout(() => this.applySearchText(), SEARCH_DELAY);
        });
    };

    /** Sends the typed text to the viewer. Returns false if it was already sent. */
    private applySearchText(): boolean {
        clearTimeout(this.searchTimer);
        const query = this.state.searchText.trim() ? this.state.searchText : "";

        if (query === this.state.searchRequest.query) {
            return false;
        }

        this.setState(current => ({
            searchRequest: { query, step: current.searchRequest.step, direction: 1 }
        }));
        return true;
    }

    private moveSearch = (direction: 1 | -1): void => {
        // Enter right after typing runs the search instead of skipping a match.
        if (this.applySearchText()) {
            return;
        }

        this.setState(current => ({
            searchRequest: { ...current.searchRequest, step: current.searchRequest.step + 1, direction }
        }));
    };

    private handleSearchReport = (result: SearchResult): void => {
        this.setState(current => {
            const previous = current.searchResult;
            const unchanged =
                previous.total === result.total &&
                previous.current === result.current &&
                previous.searching === result.searching &&
                previous.capped === result.capped;

            return unchanged ? null : { searchResult: result };
        });
    };

    /** Same object until the request changes, so viewers do not search again. */
    private getSearchContext(): SearchContextValue {
        if (this.searchContext.request !== this.state.searchRequest) {
            this.searchContext = { request: this.state.searchRequest, report: this.handleSearchReport };
        }

        return this.searchContext;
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

    private isSearchable(): boolean {
        return (
            Boolean(this.getFile()?.uri) &&
            SUPPORTED_EXTENSIONS.has(this.getFileExtension()) &&
            SEARCHABLE_CATEGORIES.has(this.getFileCategory())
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
            return this.renderMissingFile();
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

    /**
     * Mendix sent no usable file. Says which case it is, because "nothing
     * configured" and "this object's file cannot be read" need different fixes.
     */
    private renderMissingFile(): ReactNode {
        const property = this.props.file;
        const file = property?.value;

        if (!property) {
            return this.renderMessage(
                "FILE",
                "No file selected",
                "Configure a System.FileDocument object in the widget properties."
            );
        }

        console.warn("FileVista: no file to preview.", {
            status: property.status,
            name: file?.name,
            uri: file?.uri
        });

        if (property.status === ValueStatus.Unavailable) {
            return this.renderMessage(
                "FILE",
                "File not available",
                "The file of this object could not be read. Check that the object exists, that its file was uploaded completely (large videos can exceed the upload size limit), and that the current user role can read it."
            );
        }

        return this.renderMessage(
            file?.name ? file.name.split(".").pop()?.toUpperCase() ?? "FILE" : "FILE",
            "File has no content",
            `${
                file?.name || "This file"
            } has no stored content. Upload the file again and make sure the upload finishes.`
        );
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
        const canSearch = this.isSearchable();
        const { searchOpen, searchText, searchRequest, searchResult } = this.state;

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
                            className={classNames("ufv-icon-button", { "ufv-icon-button--active": searchOpen })}
                            onClick={this.toggleSearch}
                            disabled={!canSearch && !searchOpen}
                            aria-label="Find in document"
                            aria-pressed={searchOpen}
                            title={
                                hasFile && !canSearch ? "Search is not available for this file type" : "Find (Ctrl+F)"
                            }
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="10.8" cy="10.8" r="6.8" />
                                <path d="M16 16l5 5" />
                            </svg>
                        </button>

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
                    {searchOpen && (
                        <SearchBar
                            inputRef={this.searchInputRef}
                            value={searchText}
                            activeQuery={searchRequest.query}
                            result={searchResult}
                            onChange={this.handleSearchChange}
                            onNext={() => this.moveSearch(1)}
                            onPrevious={() => this.moveSearch(-1)}
                            onClose={this.closeSearch}
                        />
                    )}

                    <SearchContext.Provider value={this.getSearchContext()}>
                        {/* Keyed by file and reload counter: every viewer starts with fresh state. */}
                        <div className="ufv-preview-content" key={`${refreshKey}|${this.getFile()?.uri ?? ""}`}>
                            {this.renderPreview()}
                        </div>
                    </SearchContext.Provider>
                </div>
            </div>
        );
    }
}
