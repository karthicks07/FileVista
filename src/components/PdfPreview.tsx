import { CSSProperties, KeyboardEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
// Use the *legacy* PDF.js build. The default (modern) build calls very new
// JavaScript APIs such as Uint8Array.prototype.toHex, Uint8Array.fromBase64,
// Promise.try and Math.sumPrecise without polyfills, so on any browser that
// lacks them every PDF fails with "a.toHex is not a function". The legacy
// build ships core-js polyfills for these. The worker must be the matching
// legacy build too (see scripts/package-worker.ps1).
import {
    getDocument,
    GlobalWorkerOptions,
    PDFDocumentLoadingTask,
    PDFDocumentProxy,
    PDFPageProxy,
    RenderTask,
    TextLayer,
    version as pdfjsVersion
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { fetchFileBuffer, getErrorMessage } from "../utils/fileFetch";
import { PageNavigation, findPageAtScroll, scrollToElement, useVisiblePages } from "../utils/pageScroll";
import { useSettledValue, useZoomScrollAnchor } from "../utils/zoom";
import {
    EMPTY_SEARCH_RESULT,
    MAX_SEARCH_MATCHES,
    findDomMatches,
    findMatchOffsets,
    paintMatches,
    scrollRangeIntoView,
    useMatchCursor,
    useSearchRequest
} from "../utils/search";
import { useElementSize } from "../utils/useElementSize";
import { ViewerError, ViewerStatus } from "./ViewerShell";
import "./PdfPreview.css";

// Load the worker from the packaged Mendix widget assets. The version query
// stops browsers reusing a cached worker from an older widget release: the
// worker and the API must be the exact same PDF.js version.
const workerUrl = new URL("./assets/pdf.worker.min.mjs", import.meta.url);
workerUrl.searchParams.set("v", pdfjsVersion);
GlobalWorkerOptions.workerSrc = workerUrl.toString();

/** PDF points (1/72 in) to CSS pixels (1/96 in): 100 % = real paper size. */
const PDF_TO_CSS_UNITS = 96 / 72;

/** A4 portrait in PDF points, used until the real page size is known. */
const DEFAULT_PAGE_SIZE: PageSize = { width: 595, height: 842 };

type PageTextContent = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;
type TextCache = Map<number, Promise<PageTextContent>>;

interface PageSize {
    width: number;
    height: number;
}

/** One search match: the n-th occurrence (`local`) on a page. */
interface PdfMatch {
    page: number;
    local: number;
}

/**
 * The text the invisible text layer shows for a page: the text items joined
 * in order, exactly as the layer's spans join them in the DOM. Counting
 * matches in this string keeps "match n on page p" in step with the spans.
 */
function getPageText(content: PageTextContent): string {
    return content.items.map(item => ("str" in item ? item.str : "")).join("");
}

/** Text of a page, loaded once and shared by the search and the text layers. */
function loadTextContent(cache: TextCache, pdfDocument: PDFDocumentProxy, page: number): Promise<PageTextContent> {
    let content = cache.get(page);

    if (!content) {
        content = pdfDocument.getPage(page).then(pdfPage => pdfPage.getTextContent());
        cache.set(page, content);
    }

    return content;
}

/** Scale that fits a page to the available width (at most real size), times the zoom. */
function getPageScale(size: PageSize, availableWidth: number, zoom: number): number {
    return Math.min(PDF_TO_CSS_UNITS, availableWidth / size.width) * zoom;
}

const NO_MATCHES: PdfMatch[] = [];

interface PdfPageProps {
    pdf: PDFDocumentProxy;
    pageNumber: number;
    /** Size shown until this page's own size is known. */
    placeholderSize: PageSize;
    availableWidth: number;
    zoom: number;
    /**
     * Zoom the page is drawn at. While a zoom gesture runs this lags behind
     * `zoom`: the drawn page is stretched to the new size at once and redrawn
     * sharply when the gesture pauses.
     */
    drawZoom: number;
    /** Draw the page; off-screen pages in scroll mode stay empty placeholders. */
    active: boolean;
    textCache: TextCache;
    onElement: (pageNumber: number, element: HTMLDivElement | null) => void;
    onTextLayer: (pageNumber: number, layer: HTMLDivElement | null) => void;
    onError: (message: string) => void;
}

/** One PDF page: a canvas with the drawn page and an invisible text layer on top. */
function PdfPage(props: PdfPageProps): ReactNode {
    const { pdf, pageNumber, placeholderSize, availableWidth, zoom, drawZoom, active, textCache } = props;
    const { onElement, onTextLayer, onError } = props;
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const textLayerRef = useRef<HTMLDivElement>(null);
    const renderTaskRef = useRef<RenderTask | null>(null);
    const [size, setSize] = useState<PageSize | null>(null);

    // The page's own size (pages in one PDF can differ).
    useEffect(() => {
        let cancelled = false;

        pdf.getPage(pageNumber)
            .then(page => {
                if (!cancelled) {
                    const viewport = page.getViewport({ scale: 1 });
                    setSize({ width: viewport.width, height: viewport.height });
                }
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
        };
    }, [pdf, pageNumber]);

    const pageSize = size ?? placeholderSize;
    const scale = availableWidth > 0 ? getPageScale(pageSize, availableWidth, zoom) : 0;
    const drawScale = availableWidth > 0 ? getPageScale(pageSize, availableWidth, drawZoom) : 0;
    const cssWidth = Math.floor(pageSize.width * scale);
    const cssHeight = Math.floor(pageSize.height * scale);

    const setElement = useCallback(
        (element: HTMLDivElement | null) => onElement(pageNumber, element),
        [onElement, pageNumber]
    );

    // Draw the page at the displayed size (sharp at any zoom), then its text.
    useEffect(() => {
        const canvas = canvasRef.current;
        const layer = textLayerRef.current;

        if (!canvas || !layer || !size || drawScale <= 0) {
            return;
        }

        if (!active) {
            // Free the memory of pages far from the visible area.
            canvas.width = 0;
            canvas.height = 0;
            layer.replaceChildren();
            onTextLayer(pageNumber, null);
            return;
        }

        let cancelled = false;

        const render = async (): Promise<void> => {
            // PDF.js refuses two concurrent renders on one canvas: wait for
            // the previous (cancelled) render to settle first.
            const previous = renderTaskRef.current;

            if (previous) {
                previous.cancel();
                await previous.promise.catch(() => undefined);
            }

            const page = await pdf.getPage(pageNumber);

            if (cancelled) {
                return;
            }

            const viewport = page.getViewport({ scale: drawScale });
            const outputScale = window.devicePixelRatio || 1;

            // Draw off-screen first and copy the result, so the old (stretched)
            // page stays visible while the sharp one is drawn: no white flash.
            const buffer = document.createElement("canvas");
            buffer.width = Math.floor(viewport.width * outputScale);
            buffer.height = Math.floor(viewport.height * outputScale);

            const task = page.render({
                canvas: buffer,
                viewport,
                transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined
            });

            renderTaskRef.current = task;

            try {
                await task.promise;
            } finally {
                if (renderTaskRef.current === task) {
                    renderTaskRef.current = null;
                }
            }

            if (cancelled) {
                return;
            }

            canvas.width = buffer.width;
            canvas.height = buffer.height;
            canvas.getContext("2d")?.drawImage(buffer, 0, 0);
            buffer.width = 0;

            // Invisible text on top of the canvas, positioned over the drawn
            // glyphs. Search highlights are painted on it, and it also makes
            // the page text selectable.
            const content = await loadTextContent(textCache, pdf, pageNumber);

            if (cancelled) {
                return;
            }

            layer.replaceChildren();

            try {
                await new TextLayer({ textContentSource: content, container: layer, viewport }).render();
            } catch (reason) {
                // Text is optional: the page itself is already drawn.
                console.warn("PDF text layer failed:", reason);
                return;
            }

            if (!cancelled) {
                onTextLayer(pageNumber, layer);
            }
        };

        render().catch((reason: unknown) => {
            const cancelledRender = reason instanceof Error && reason.name === "RenderingCancelledException";

            if (!cancelled && !cancelledRender) {
                console.error(`PDF page ${pageNumber} rendering failed:`, reason);
                onError(`The PDF was downloaded, but page ${pageNumber} could not be rendered.`);
            }
        });

        return () => {
            cancelled = true;
            renderTaskRef.current?.cancel();
        };
    }, [pdf, pageNumber, size, drawScale, active, textCache, onTextLayer, onError]);

    useEffect(() => () => onTextLayer(pageNumber, null), [onTextLayer, pageNumber]);

    return (
        <div
            ref={setElement}
            className="ufv-viewer-page ufv-pdf-page"
            data-page={pageNumber}
            style={{ width: cssWidth, height: cssHeight }}
        >
            <canvas ref={canvasRef} className="ufv-pdf-canvas" style={{ width: cssWidth, height: cssHeight }} />
            {/* Text positions are relative to the page, and the font size follows
                this factor, so the text stays aligned while the page is resized. */}
            <div
                ref={textLayerRef}
                className="ufv-pdf-text-layer"
                style={{ "--total-scale-factor": scale } as CSSProperties}
            />
        </div>
    );
}

interface PdfPreviewProps {
    url: string;
    fileName: string;
    /** 1 = 100 %. */
    zoom: number;
    pageNavigation: PageNavigation;
}

export function PdfPreview({ url, fileName, zoom, pageNavigation }: PdfPreviewProps): ReactNode {
    const scrollMode = pageNavigation === "scroll";
    // One cache per viewer: the viewer is remounted for every file.
    const [textCache] = useState<TextCache>(() => new Map());
    const pageElementsRef = useRef(new Map<number, HTMLDivElement>());
    const [bodyRef, bodySize, bodyElement] = useElementSize<HTMLDivElement>();

    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [firstPageSize, setFirstPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE);
    const [pageNumber, setPageNumber] = useState(1);
    /** Text typed in the page box; null while the user is not editing it. */
    const [pageDraft, setPageDraft] = useState<string | null>(null);
    const [pageCount, setPageCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    /** Text layers of the pages that are drawn now, by page number. */
    const [textLayers, setTextLayers] = useState<ReadonlyMap<number, HTMLDivElement>>(new Map());

    const { request, report } = useSearchRequest();
    const query = request.query;
    const [searchState, setSearchState] = useState<{ query: string; matches: PdfMatch[] }>({
        query: "",
        matches: NO_MATCHES
    });
    /** The match whose page was last brought into view. */
    const [shownMatch, setShownMatch] = useState<PdfMatch | undefined>(undefined);
    const scrolledMatchRef = useRef<PdfMatch | undefined>(undefined);

    // Download the Mendix file and open it with PDF.js.
    useEffect(() => {
        let cancelled = false;
        let loadingTask: PDFDocumentLoadingTask | null = null;
        const controller = new AbortController();

        const loadPdf = async (): Promise<void> => {
            try {
                const buffer = await fetchFileBuffer(url, controller.signal, {
                    accept: "application/pdf"
                });

                if (cancelled) {
                    return;
                }

                const data = new Uint8Array(buffer);
                const signature = new TextDecoder().decode(data.subarray(0, 5));

                if (signature !== "%PDF-") {
                    throw new Error("The file does not have a valid PDF signature.");
                }

                loadingTask = getDocument({ data });
                const pdfDocument = await loadingTask.promise;
                const firstPage = await pdfDocument.getPage(1);

                if (cancelled) {
                    return;
                }

                const viewport = firstPage.getViewport({ scale: 1 });
                setFirstPageSize({ width: viewport.width, height: viewport.height });
                setPdf(pdfDocument);
                setPageCount(pdfDocument.numPages);
                setLoading(false);
            } catch (reason: unknown) {
                if (!cancelled) {
                    console.error("PDF loading failed:", reason);
                    setError(`Unable to load the PDF: ${getErrorMessage(reason)}`);
                    setLoading(false);
                }
            }
        };

        loadPdf().catch(() => undefined);

        return () => {
            cancelled = true;
            controller.abort();
            loadingTask?.destroy().catch(() => undefined);
        };
    }, [url]);

    const availableWidth = bodySize.width;

    // Scroll mode: only pages near the visible area are drawn.
    const { visiblePages, observe } = useVisiblePages(scrollMode ? bodyElement : null);

    const handlePageElement = useCallback(
        (page: number, element: HTMLDivElement | null) => {
            if (element) {
                pageElementsRef.current.set(page, element);
            } else {
                pageElementsRef.current.delete(page);
            }

            observe(page, element);
        },
        [observe]
    );

    const handleTextLayer = useCallback((page: number, layer: HTMLDivElement | null) => {
        setTextLayers(current => {
            if ((current.get(page) ?? null) === layer) {
                return current;
            }

            const next = new Map(current);

            if (layer) {
                next.set(page, layer);
            } else {
                next.delete(page);
            }

            return next;
        });
    }, []);

    const handleRenderError = useCallback((message: string) => setError(message), []);

    const scrollToPage = useCallback(
        (page: number): void => {
            const element = pageElementsRef.current.get(page);

            if (element && bodyElement) {
                scrollToElement(bodyElement, element);
            }
        },
        [bodyElement]
    );

    const goToPage = (target: number): void => {
        if (!pageCount) {
            return;
        }

        const next = Math.min(pageCount, Math.max(1, Math.round(target)));
        setPageDraft(null);
        setPageNumber(next);

        if (scrollMode) {
            scrollToPage(next);
        } else if (next !== pageNumber) {
            bodyElement?.scrollTo({ top: 0, left: 0 });
        }
    };

    // Scroll mode: the page box follows the page at the top of the view.
    const handleScroll = (): void => {
        if (scrollMode && bodyElement) {
            const page = findPageAtScroll(bodyElement, pageElementsRef.current);

            if (page && page !== pageNumber) {
                setPageNumber(page);
                setPageDraft(null);
            }
        }
    };

    // Pages are resized at once on every zoom step and redrawn sharply once
    // the zoom stops changing; the same part of the document stays in view.
    const drawZoom = useSettledValue(zoom);
    useZoomScrollAnchor(bodyElement, zoom);

    // Search: count the matches on every page of the document. Results are
    // stored with their query; until they arrive the search is "searching".
    useEffect(() => {
        if (!pdf || !query) {
            return;
        }

        let cancelled = false;

        const search = async (): Promise<PdfMatch[]> => {
            const found: PdfMatch[] = [];

            for (let page = 1; page <= pdf.numPages && found.length <= MAX_SEARCH_MATCHES; page++) {
                const content = await loadTextContent(textCache, pdf, page);

                if (cancelled) {
                    break;
                }

                const limit = MAX_SEARCH_MATCHES + 1 - found.length;
                const count = findMatchOffsets(getPageText(content), query, limit).length;

                for (let local = 0; local < count; local++) {
                    found.push({ page, local });
                }
            }

            return found;
        };

        search()
            .catch((reason: unknown) => {
                console.error("PDF search failed:", reason);
                return [];
            })
            .then(matches => {
                if (!cancelled) {
                    setSearchState({ query, matches });
                }
            });

        return () => {
            cancelled = true;
        };
    }, [pdf, query, textCache]);

    const searching = Boolean(query) && searchState.query !== query;
    const allMatches = searching || !query ? NO_MATCHES : searchState.matches;
    const capped = allMatches.length > MAX_SEARCH_MATCHES;
    const matchCount = capped ? MAX_SEARCH_MATCHES : allMatches.length;
    const matchIndex = useMatchCursor(matchCount, request, searchState);
    const currentMatch: PdfMatch | undefined = allMatches[matchIndex];

    useEffect(() => {
        report(
            query
                ? { total: matchCount, current: currentMatch ? matchIndex + 1 : 0, searching, capped }
                : EMPTY_SEARCH_RESULT
        );
    }, [query, matchCount, currentMatch, matchIndex, searching, capped, report]);

    // Buttons mode: show the page that holds the current match (adjusted while
    // rendering, like the cursor itself, so the page and match change together).
    if (currentMatch !== shownMatch) {
        setShownMatch(currentMatch);

        if (currentMatch && !scrollMode && currentMatch.page !== pageNumber) {
            setPageDraft(null);
            setPageNumber(currentMatch.page);
        }
    }

    // Scroll mode: bring the page of a new match into view; once its text
    // layer is drawn, the highlight effect scrolls to the match itself.
    useEffect(() => {
        if (scrollMode && currentMatch && !textLayers.has(currentMatch.page)) {
            scrollToPage(currentMatch.page);
        }
        // Only a new match moves the view, not pages drawn while scrolling.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentMatch, scrollMode]);

    // Highlight the matches on every drawn page.
    useEffect(() => {
        if (!query) {
            return;
        }

        const ranges: Range[] = [];
        let current: Range | undefined;

        textLayers.forEach((layer, page) => {
            const pageRanges = findDomMatches(layer, query);

            if (currentMatch?.page === page) {
                current = pageRanges[currentMatch.local];
            }

            ranges.push(...pageRanges);
        });

        const clear = paintMatches(ranges, current);

        // Scroll to a match once, not again whenever another page is drawn.
        if (current && bodyElement && scrolledMatchRef.current !== currentMatch) {
            scrolledMatchRef.current = currentMatch;
            scrollRangeIntoView(current, bodyElement);
        }

        return clear;
    }, [query, currentMatch, textLayers, bodyElement]);

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.target !== event.currentTarget) {
            return;
        }

        if (event.key === "PageDown" || event.key === "ArrowRight") {
            event.preventDefault();
            goToPage(pageNumber + 1);
        } else if (event.key === "PageUp" || event.key === "ArrowLeft") {
            event.preventDefault();
            goToPage(pageNumber - 1);
        }
    };

    const ready = !loading && !error && pdf !== null;
    const shownPages = !pdf
        ? []
        : scrollMode
        ? Array.from({ length: pageCount }, (_, index) => index + 1)
        : [pageNumber];
    const displayScale = availableWidth > 0 ? getPageScale(firstPageSize, availableWidth, zoom) / PDF_TO_CSS_UNITS : 0;

    return (
        <div className="ufv-viewer ufv-pdf-viewer">
            {/* Scroll mode needs no page buttons: the footer shows the page. */}
            {ready && !scrollMode && (
                <div className="ufv-viewer-bar">
                    <div className="ufv-viewer-bar-group ufv-viewer-bar-group--center">
                        <button
                            type="button"
                            className="ufv-viewer-button"
                            onClick={() => goToPage(pageNumber - 1)}
                            disabled={pageNumber <= 1}
                            aria-label="Previous page"
                            title="Previous page"
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M15 18l-6-6 6-6" />
                            </svg>
                        </button>

                        <span className="ufv-viewer-label">Page</span>

                        <input
                            className="ufv-viewer-page-input"
                            type="text"
                            inputMode="numeric"
                            aria-label="Page number"
                            value={pageDraft ?? String(pageNumber)}
                            onChange={event => setPageDraft(event.target.value.replace(/[^0-9]/g, ""))}
                            onBlur={() => goToPage(Number(pageDraft) || pageNumber)}
                            onKeyDown={event => {
                                if (event.key === "Enter") {
                                    goToPage(Number(pageDraft) || pageNumber);
                                }
                            }}
                        />

                        <span className="ufv-viewer-label">of {pageCount}</span>

                        <button
                            type="button"
                            className="ufv-viewer-button"
                            onClick={() => goToPage(pageNumber + 1)}
                            disabled={pageNumber >= pageCount}
                            aria-label="Next page"
                            title="Next page"
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M9 18l6-6-6-6" />
                            </svg>
                        </button>
                    </div>
                </div>
            )}

            <div
                className={
                    scrollMode
                        ? "ufv-viewer-body ufv-viewer-body--stage"
                        : "ufv-viewer-body ufv-viewer-body--stage ufv-viewer-body--center"
                }
                ref={bodyRef}
                tabIndex={ready ? 0 : -1}
                onKeyDown={handleKeyDown}
                onScroll={handleScroll}
                aria-label={ready ? `${fileName}, page ${pageNumber} of ${pageCount}` : undefined}
            >
                {loading && <ViewerStatus message={`Loading ${fileName}...`} />}

                {error ? (
                    <ViewerError title="PDF preview error" message={error} />
                ) : (
                    pdf && (
                        <div
                            className={
                                scrollMode
                                    ? "ufv-pdf-pages"
                                    : "ufv-viewer-center-item ufv-pdf-pages ufv-pdf-pages--single"
                            }
                        >
                            {shownPages.map(page => (
                                <PdfPage
                                    key={page}
                                    pdf={pdf}
                                    pageNumber={page}
                                    placeholderSize={firstPageSize}
                                    availableWidth={availableWidth}
                                    zoom={zoom}
                                    drawZoom={drawZoom}
                                    active={!scrollMode || visiblePages.has(page)}
                                    textCache={textCache}
                                    onElement={handlePageElement}
                                    onTextLayer={handleTextLayer}
                                    onError={handleRenderError}
                                />
                            ))}
                        </div>
                    )
                )}
            </div>

            {ready && (
                <div className="ufv-viewer-footer">
                    <span>
                        {scrollMode && pageCount > 1
                            ? `Page ${pageNumber} of ${pageCount}`
                            : pageCount === 1
                            ? "1 page"
                            : `${pageCount} pages`}
                    </span>
                    <span>{displayScale ? `${Math.round(displayScale * 100)}% of actual size` : ""}</span>
                </div>
            )}
        </div>
    );
}
