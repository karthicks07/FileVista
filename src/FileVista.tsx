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
import {
    ChevronLeftIcon,
    ChevronRightIcon,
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
import { downloadFile } from "./utils/fileActions";
import { PageNavigation } from "./utils/pageScroll";
import { EMPTY_SEARCH_RESULT, SearchContext, SearchContextValue, SearchRequest, SearchResult } from "./utils/search";
import { PagePosition, PrintAction, Theme, ViewerHostContext, ViewerHostValue } from "./utils/viewerHost";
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
    /** Clockwise rotation in degrees (0, 90, 180, 270) for PDF pages, images and slides. */
    rotation: number;
    /** Page position the viewer reported (PDF, presentation), for the Classic page box. */
    pagePosition: PagePosition | null;
    /** Text typed in the Classic page box; null while not editing. */
    pageDraft: string | null;
    /** The viewer offers printing. */
    canPrint: boolean;
    busyAction: "print" | "download" | null;
}

/** Zoom change per wheel pixel: one mouse-wheel notch is about one zoom step. */
const WHEEL_ZOOM_SPEED = 0.005;
/** Largest wheel movement counted per event, so a fast wheel cannot jump. */
const WHEEL_MAX_DELTA = 40;
/** A wheel or pinch gesture ends after this pause (ms). */
const WHEEL_GESTURE_END = 250;

/** Ctrl/Cmd + "+", "-" or "0" (main keyboard or numeric keypad), as a zoom action. */
function getZoomShortcut(event: KeyboardEvent): "in" | "out" | "reset" | null {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return null;
    }

    if (event.key === "+" || event.key === "=" || event.code === "NumpadAdd") {
        return "in";
    }

    if (event.key === "-" || event.key === "_" || event.code === "NumpadSubtract") {
        return "out";
    }

    if (event.key === "0" || event.code === "Numpad0") {
        return "reset";
    }

    return null;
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

/** Viewers that can show their content turned. */
const ROTATABLE_CATEGORIES = new Set<FileCategory>(["pdf", "image", "presentation"]);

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
    /** Exact zoom during a wheel/pinch gesture (the state holds whole percents). */
    private wheelZoom: number | null = null;
    /** Zoom to apply on the next animation frame. */
    private pendingWheelZoom: number | null = null;
    private wheelFrame = 0;
    private wheelEndTimer: ReturnType<typeof setTimeout> | undefined;
    private printAction: PrintAction | null = null;
    private goToPageAction: ((page: number) => void) | null = null;
    private hostContext: ViewerHostValue;

    constructor(props: FileVistaContainerProps) {
        super(props);

        this.state = {
            isFullscreen: false,
            zoom: 100,
            refreshKey: 0,
            searchOpen: false,
            searchText: "",
            searchRequest: { query: "", step: 0, direction: 1 },
            searchResult: EMPTY_SEARCH_RESULT,
            rotation: 0,
            pagePosition: null,
            pageDraft: null,
            canPrint: false,
            busyAction: null
        };
        this.searchContext = { request: this.state.searchRequest, report: this.handleSearchReport };
        this.hostContext = this.createHostContext();
    }

    componentDidMount(): void {
        document.addEventListener("fullscreenchange", this.handleFullscreenChange);
        document.addEventListener("keydown", this.handleDocumentKeyDown, true);
        // Not passive: Ctrl+wheel must be able to stop the browser's page zoom.
        this.viewerRef.current?.addEventListener("wheel", this.handleWheel, { passive: false });
    }

    componentDidUpdate(previousProps: FileVistaContainerProps): void {
        if (previousProps.file?.value?.uri === this.props.file?.value?.uri) {
            return;
        }

        // A different file starts again at 100 %, unrotated.
        if (this.state.zoom !== 100 || this.state.rotation !== 0) {
            this.setState({ zoom: 100, rotation: 0 });
        }

        if (this.state.searchOpen && !this.isSearchable()) {
            this.closeSearch();
        }
    }

    componentWillUnmount(): void {
        document.removeEventListener("fullscreenchange", this.handleFullscreenChange);
        document.removeEventListener("keydown", this.handleDocumentKeyDown, true);
        this.viewerRef.current?.removeEventListener("wheel", this.handleWheel);
        cancelAnimationFrame(this.wheelFrame);
        clearTimeout(this.wheelEndTimer);
        clearTimeout(this.searchTimer);
    }

    /**
     * Keyboard shortcuts while the widget has focus or is fullscreen. For
     * file types without the feature, or when focus is elsewhere on the page,
     * the browser keeps its own shortcut.
     *
     * - Ctrl+F (Cmd+F on macOS) opens the widget's own search: the browser's
     *   find bar cannot see text drawn on a canvas (PDF pages, slides).
     * - Ctrl + "+" / "-" / "0" zoom the document and update the zoom value,
     *   instead of zooming the whole browser page.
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

        const zoomKey = getZoomShortcut(event);

        if (zoomKey && this.isZoomable()) {
            event.preventDefault();

            if (zoomKey === "in") {
                this.handleZoomIn();
            } else if (zoomKey === "out") {
                this.handleZoomOut();
            } else {
                this.handleZoomReset();
            }
        } else if (isFind && this.isSearchable()) {
            event.preventDefault();
            this.openSearch();
        } else if (event.key === "F3" && this.state.searchOpen) {
            event.preventDefault();
            this.moveSearch(event.shiftKey ? -1 : 1);
        }
    };

    /**
     * Ctrl+wheel and trackpad pinch over the widget zoom the document, not the
     * page. The zoom follows the gesture continuously (a pinch sends many small
     * events, a mouse wheel few large ones) and is applied at most once per
     * frame; the viewers redraw sharply once the gesture pauses.
     */
    private handleWheel = (event: WheelEvent): void => {
        if (!(event.ctrlKey || event.metaKey) || !this.isZoomable()) {
            return;
        }

        event.preventDefault();

        const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
        const delta = Math.max(-WHEEL_MAX_DELTA, Math.min(WHEEL_MAX_DELTA, pixels));
        const base = this.wheelZoom ?? this.state.zoom;

        const target = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, base * Math.exp(-delta * WHEEL_ZOOM_SPEED)));

        this.wheelZoom = target;
        this.pendingWheelZoom = target;

        clearTimeout(this.wheelEndTimer);
        this.wheelEndTimer = setTimeout(() => {
            this.wheelZoom = null;
        }, WHEEL_GESTURE_END);

        if (!this.wheelFrame) {
            this.wheelFrame = requestAnimationFrame(() => {
                this.wheelFrame = 0;

                const pending = this.pendingWheelZoom;
                this.pendingWheelZoom = null;

                if (pending !== null) {
                    const zoom = Math.round(pending);
                    this.setState(current => (current.zoom === zoom ? null : { zoom }));
                }
            });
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
        this.wheelZoom = null;
        this.setState(current => ({
            zoom: ZOOM_LEVELS.find(level => level > current.zoom) ?? MAX_ZOOM
        }));
    };

    private handleZoomOut = (): void => {
        this.wheelZoom = null;
        this.setState(current => ({
            zoom: [...ZOOM_LEVELS].reverse().find(level => level < current.zoom) ?? MIN_ZOOM
        }));
    };

    private handleZoomReset = (): void => {
        this.wheelZoom = null;
        this.setState({ zoom: 100 });
    };

    private handleRefresh = (): void => {
        this.setState(current => ({
            refreshKey: current.refreshKey + 1,
            zoom: 100,
            rotation: 0
        }));
    };

    /** Turns the view by `delta` degrees; the toolbar button turns counterclockwise. */
    private rotate = (delta: number): void => {
        this.setState(current => ({ rotation: (((current.rotation + delta) % 360) + 360) % 360 }));
    };

    private handleRotate = (): void => this.rotate(-90);

    private handleReportPages = (position: PagePosition | null, goTo: ((page: number) => void) | null): void => {
        this.goToPageAction = goTo;
        this.setState(current => {
            const previous = current.pagePosition;
            const unchanged =
                previous === position ||
                (previous !== null &&
                    position !== null &&
                    previous.page === position.page &&
                    previous.count === position.count &&
                    previous.unit === position.unit);

            return unchanged ? null : { pagePosition: position };
        });
    };

    private handleRegisterPrint = (print: PrintAction | null): void => {
        this.printAction = print;
        this.setState(current => (current.canPrint === (print !== null) ? null : { canPrint: print !== null }));
    };

    private handlePrint = async (): Promise<void> => {
        if (!this.printAction || this.state.busyAction) {
            return;
        }

        this.setState({ busyAction: "print" });

        try {
            await this.printAction();
        } catch (reason) {
            console.error("FileVista: printing failed.", reason);
        } finally {
            this.setState({ busyAction: null });
        }
    };

    private handleDownload = async (): Promise<void> => {
        const file = this.getFile();

        if (!file?.uri || this.state.busyAction) {
            return;
        }

        this.setState({ busyAction: "download" });

        try {
            await downloadFile(file.uri, this.getFileName());
        } finally {
            this.setState({ busyAction: null });
        }
    };

    /** Classic page box: go to the typed page. */
    private commitPageDraft = (): void => {
        const { pageDraft, pagePosition } = this.state;
        const target = Number(pageDraft);

        if (pagePosition && pageDraft !== null && target > 0) {
            this.goToPageAction?.(Math.min(pagePosition.count, Math.round(target)));
        }

        this.setState({ pageDraft: null });
    };

    private goToRelativePage = (delta: number): void => {
        const position = this.state.pagePosition;

        if (position) {
            this.goToPageAction?.(Math.min(position.count, Math.max(1, position.page + delta)));
        }
    };

    private createHostContext(): ViewerHostValue {
        return {
            theme: this.getTheme(),
            rotation: this.state.rotation,
            rotate: this.rotate,
            reportPages: this.handleReportPages,
            registerPrint: this.handleRegisterPrint
        };
    }

    /** Same object until one of its values changes, so viewers do not re-render for nothing. */
    private getHostContext(): ViewerHostValue {
        const current = this.hostContext;

        if (current.theme !== this.getTheme() || current.rotation !== this.state.rotation) {
            this.hostContext = this.createHostContext();
        }

        return this.hostContext;
    }

    private getTheme(): Theme {
        return this.props.theme === "classic" ? "classic" : "modern";
    }

    private isRotatable(): boolean {
        return (
            Boolean(this.getFile()?.uri) &&
            SUPPORTED_EXTENSIONS.has(this.getFileExtension()) &&
            ROTATABLE_CATEGORIES.has(this.getFileCategory())
        );
    }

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

    /** "Scroll" unless the widget is set to "Buttons" (also when the property has no value yet). */
    private getPageNavigation(): PageNavigation {
        return this.props.pageNavigation === "buttons" ? "buttons" : "scroll";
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
                return (
                    <PdfPreview
                        url={fileUrl}
                        fileName={fileName}
                        zoom={zoom}
                        pageNavigation={this.getPageNavigation()}
                    />
                );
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
                return (
                    <PresentationPreview
                        url={fileUrl}
                        fileName={fileName}
                        zoom={zoom}
                        pageNavigation={this.getPageNavigation()}
                    />
                );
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
        const classic = this.getTheme() === "classic";
        const { refreshKey, searchOpen, searchText, searchRequest, searchResult } = this.state;

        return (
            <div
                className={classNames(
                    "ufv-container",
                    classic ? "ufv-theme-classic" : "ufv-theme-modern",
                    this.props.class
                )}
                style={this.getContainerStyle()}
                ref={this.viewerRef}
                tabIndex={this.props.tabIndex}
            >
                {classic ? this.renderClassicToolbar() : this.renderModernToolbar()}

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

                    <ViewerHostContext.Provider value={this.getHostContext()}>
                        <SearchContext.Provider value={this.getSearchContext()}>
                            {/* Keyed by file and reload counter: every viewer starts with fresh state. */}
                            <div className="ufv-preview-content" key={`${refreshKey}|${this.getFile()?.uri ?? ""}`}>
                                {this.renderPreview()}
                            </div>
                        </SearchContext.Provider>
                    </ViewerHostContext.Provider>
                </div>
            </div>
        );
    }

    /** Availability of each toolbar action, with the reason when it is not available. */
    private getActions(): {
        hasFile: boolean;
        zoomTitle: string | undefined;
        canZoom: boolean;
        canSearch: boolean;
        canRotate: boolean;
        canPrint: boolean;
    } {
        const hasFile = Boolean(this.getFile()?.uri);
        const canZoom = this.isZoomable();

        return {
            hasFile,
            canZoom,
            zoomTitle: hasFile && !canZoom ? "Zoom is not available for this file type" : undefined,
            canSearch: this.isSearchable(),
            canRotate: this.isRotatable(),
            canPrint: this.state.canPrint
        };
    }

    private renderModernToolbar(): ReactNode {
        const { zoom, searchOpen, busyAction } = this.state;
        const { hasFile, canZoom, zoomTitle, canSearch, canRotate, canPrint } = this.getActions();
        const headerText = this.props.headert?.value ?? "";

        return (
            <div className="ufv-toolbar">
                <div className="ufv-toolbar-group ufv-toolbar-left">
                    <button
                        type="button"
                        className="ufv-icon-button"
                        onClick={this.handleZoomOut}
                        disabled={!canZoom || zoom <= MIN_ZOOM}
                        aria-label="Zoom out"
                        title={zoomTitle ?? "Zoom out"}
                    >
                        <ZoomOutIcon />
                    </button>

                    <button
                        type="button"
                        className="ufv-zoom-value"
                        onClick={this.handleZoomReset}
                        disabled={!canZoom || zoom === 100}
                        aria-label={`Zoom ${zoom}%. Reset to 100%`}
                        title={zoomTitle ?? "Reset zoom"}
                    >
                        {canZoom ? `${zoom}%` : "–"}
                    </button>

                    <button
                        type="button"
                        className="ufv-icon-button"
                        onClick={this.handleZoomIn}
                        disabled={!canZoom || zoom >= MAX_ZOOM}
                        aria-label="Zoom in"
                        title={zoomTitle ?? "Zoom in"}
                    >
                        <ZoomInIcon />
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
                        title={hasFile && !canSearch ? "Search is not available for this file type" : "Find (Ctrl+F)"}
                    >
                        <SearchIcon />
                    </button>

                    {this.props.showRotate && (
                        <button
                            type="button"
                            className="ufv-icon-button"
                            onClick={this.handleRotate}
                            disabled={!canRotate}
                            aria-label="Rotate counterclockwise"
                            title={hasFile && !canRotate ? "Rotate is not available for this file type" : "Rotate"}
                        >
                            <RotateIcon />
                        </button>
                    )}

                    {this.props.showDownload && (
                        <button
                            type="button"
                            className="ufv-icon-button"
                            onClick={this.handleDownload}
                            disabled={!hasFile || busyAction === "download"}
                            aria-label="Download"
                            title="Download"
                        >
                            <DownloadIcon />
                        </button>
                    )}

                    {this.props.showPrint && (
                        <button
                            type="button"
                            className="ufv-icon-button"
                            onClick={this.handlePrint}
                            disabled={!canPrint || busyAction === "print"}
                            aria-label="Print"
                            title={hasFile && !canPrint ? "Print is not available for this file type" : "Print"}
                        >
                            <PrintIcon />
                        </button>
                    )}

                    {this.renderReloadButton("ufv-icon-button")}
                    {this.renderFullscreenButton("ufv-icon-button")}
                </div>
            </div>
        );
    }

    /**
     * Classic theme: one dark bar like a browser PDF viewer. File name on the
     * left; page box, zoom, fit and rotate in the middle; search, reload,
     * fullscreen, download and print on the right.
     */
    private renderClassicToolbar(): ReactNode {
        const { zoom, searchOpen, busyAction, pagePosition, pageDraft } = this.state;
        const { hasFile, canZoom, zoomTitle, canSearch, canRotate, canPrint } = this.getActions();
        const title = this.props.headert?.value || (hasFile ? this.getFileName() : "");
        const showPageArrows = this.getPageNavigation() === "buttons";
        const unitLabel = pagePosition?.unit === "slide" ? "Slide" : "Page";

        return (
            <div className="ufv-classic-toolbar">
                <div className="ufv-classic-group ufv-classic-left">
                    <span className="ufv-classic-title" title={title}>
                        {title}
                    </span>
                </div>

                <div className="ufv-classic-group ufv-classic-center">
                    {pagePosition && (
                        <>
                            {showPageArrows && (
                                <button
                                    type="button"
                                    className="ufv-classic-button"
                                    onClick={() => this.goToRelativePage(-1)}
                                    disabled={pagePosition.page <= 1}
                                    aria-label={`Previous ${unitLabel.toLowerCase()}`}
                                    title={`Previous ${unitLabel.toLowerCase()}`}
                                >
                                    <ChevronLeftIcon />
                                </button>
                            )}

                            <input
                                className="ufv-classic-field ufv-classic-page-input"
                                type="text"
                                inputMode="numeric"
                                aria-label={`${unitLabel} number`}
                                value={pageDraft ?? String(pagePosition.page)}
                                onChange={event =>
                                    this.setState({ pageDraft: event.target.value.replace(/[^0-9]/g, "") })
                                }
                                onBlur={this.commitPageDraft}
                                onKeyDown={event => {
                                    if (event.key === "Enter") {
                                        this.commitPageDraft();
                                    }
                                }}
                            />
                            <span className="ufv-classic-page-count">/ {pagePosition.count}</span>

                            {showPageArrows && (
                                <button
                                    type="button"
                                    className="ufv-classic-button"
                                    onClick={() => this.goToRelativePage(1)}
                                    disabled={pagePosition.page >= pagePosition.count}
                                    aria-label={`Next ${unitLabel.toLowerCase()}`}
                                    title={`Next ${unitLabel.toLowerCase()}`}
                                >
                                    <ChevronRightIcon />
                                </button>
                            )}

                            <span className="ufv-classic-divider" aria-hidden="true" />
                        </>
                    )}

                    <button
                        type="button"
                        className="ufv-classic-button"
                        onClick={this.handleZoomOut}
                        disabled={!canZoom || zoom <= MIN_ZOOM}
                        aria-label="Zoom out"
                        title={zoomTitle ?? "Zoom out"}
                    >
                        <MinusIcon />
                    </button>

                    <span className="ufv-classic-field ufv-classic-zoom" aria-label={`Zoom ${zoom}%`}>
                        {canZoom ? `${zoom}%` : "–"}
                    </span>

                    <button
                        type="button"
                        className="ufv-classic-button"
                        onClick={this.handleZoomIn}
                        disabled={!canZoom || zoom >= MAX_ZOOM}
                        aria-label="Zoom in"
                        title={zoomTitle ?? "Zoom in"}
                    >
                        <PlusIcon />
                    </button>

                    <span className="ufv-classic-divider" aria-hidden="true" />

                    <button
                        type="button"
                        className="ufv-classic-button"
                        onClick={this.handleZoomReset}
                        disabled={!canZoom || zoom === 100}
                        aria-label="Fit to view"
                        title={zoomTitle ?? "Fit to view"}
                    >
                        <FitIcon />
                    </button>

                    <button
                        type="button"
                        className="ufv-classic-button"
                        onClick={this.handleRotate}
                        disabled={!canRotate}
                        aria-label="Rotate counterclockwise"
                        title={
                            hasFile && !canRotate
                                ? "Rotate is not available for this file type"
                                : "Rotate counterclockwise"
                        }
                    >
                        <RotateIcon />
                    </button>
                </div>

                <div className="ufv-classic-group ufv-classic-right">
                    <button
                        type="button"
                        className={classNames("ufv-classic-button", { "ufv-classic-button--active": searchOpen })}
                        onClick={this.toggleSearch}
                        disabled={!canSearch && !searchOpen}
                        aria-label="Find in document"
                        aria-pressed={searchOpen}
                        title={hasFile && !canSearch ? "Search is not available for this file type" : "Find (Ctrl+F)"}
                    >
                        <SearchIcon />
                    </button>

                    {this.renderReloadButton("ufv-classic-button")}
                    {this.renderFullscreenButton("ufv-classic-button")}

                    <span className="ufv-classic-divider" aria-hidden="true" />

                    <button
                        type="button"
                        className="ufv-classic-button"
                        onClick={this.handleDownload}
                        disabled={!hasFile || busyAction === "download"}
                        aria-label="Download"
                        title="Download"
                    >
                        <DownloadIcon />
                    </button>

                    <button
                        type="button"
                        className="ufv-classic-button"
                        onClick={this.handlePrint}
                        disabled={!canPrint || busyAction === "print"}
                        aria-label="Print"
                        title={hasFile && !canPrint ? "Print is not available for this file type" : "Print"}
                    >
                        <PrintIcon />
                    </button>
                </div>
            </div>
        );
    }

    private renderReloadButton(className: string): ReactNode {
        return (
            <button
                type="button"
                className={className}
                onClick={this.handleRefresh}
                disabled={!this.getFile()?.uri}
                aria-label="Reload preview"
                title="Reload"
            >
                <ReloadIcon />
            </button>
        );
    }

    private renderFullscreenButton(className: string): ReactNode {
        const { isFullscreen } = this.state;

        return (
            <button
                type="button"
                className={className}
                onClick={this.handleFullscreen}
                disabled={!this.getFile()?.uri && !isFullscreen}
                aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            >
                <FullscreenIcon exit={isFullscreen} />
            </button>
        );
    }
}
