import { KeyboardEvent, ReactNode, useEffect, useRef, useState } from "react";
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

type PageTextContent = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;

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

/** Text of a page, loaded once and shared by the search and the text layer. */
function loadTextContent(
    cache: Map<number, Promise<PageTextContent>>,
    pdfDocument: PDFDocumentProxy,
    page: number
): Promise<PageTextContent> {
    let content = cache.get(page);

    if (!content) {
        content = pdfDocument.getPage(page).then(pdfPage => pdfPage.getTextContent());
        cache.set(page, content);
    }

    return content;
}

const NO_MATCHES: PdfMatch[] = [];

interface PdfPreviewProps {
    url: string;
    fileName: string;
    /** 1 = 100 %. */
    zoom: number;
}

export function PdfPreview({ url, fileName, zoom }: PdfPreviewProps): ReactNode {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const textLayerRef = useRef<HTMLDivElement>(null);
    const renderTaskRef = useRef<RenderTask | null>(null);
    const textCacheRef = useRef(new Map<number, Promise<PageTextContent>>());
    const [bodyRef, bodySize, bodyElement] = useElementSize<HTMLDivElement>();

    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [pageNumber, setPageNumber] = useState(1);
    /** Text typed in the page box; null while the user is not editing it. */
    const [pageDraft, setPageDraft] = useState<string | null>(null);
    const [pageCount, setPageCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [renderedScale, setRenderedScale] = useState(0);
    /** Page whose text layer is in the DOM; `version` changes on every rebuild. */
    const [textLayerState, setTextLayerState] = useState({ page: 0, version: 0 });

    const { request, report } = useSearchRequest();
    const query = request.query;
    const [searchState, setSearchState] = useState<{ query: string; matches: PdfMatch[] }>({
        query: "",
        matches: NO_MATCHES
    });
    /** The match whose page was last brought into view. */
    const [shownMatch, setShownMatch] = useState<PdfMatch | undefined>(undefined);

    // Download the Mendix file and open it with PDF.js.
    useEffect(() => {
        let cancelled = false;
        let loadingTask: PDFDocumentLoadingTask | null = null;
        const controller = new AbortController();

        const loadPdf = async (): Promise<void> => {
            setLoading(true);
            setError("");
            setPdf(null);
            textCacheRef.current = new Map();
            setPageNumber(1);
            setPageCount(0);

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

                if (cancelled) {
                    return;
                }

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

    // Render the current page. Zoom is applied by re-rendering at a higher
    // resolution, so the page stays sharp and scrolls inside the viewer.
    const availableWidth = bodySize.width;

    useEffect(() => {
        const canvas = canvasRef.current;

        if (!pdf || !canvas || availableWidth <= 0) {
            return;
        }

        let cancelled = false;

        const renderPage = async (): Promise<void> => {
            // PDF.js refuses two concurrent renders on one canvas: wait for
            // the previous (cancelled) render to settle first.
            const previous = renderTaskRef.current;

            if (previous) {
                previous.cancel();
                await previous.promise.catch(() => undefined);
            }

            if (cancelled) {
                return;
            }

            const page = await pdf.getPage(pageNumber);

            if (cancelled) {
                return;
            }

            const unscaled = page.getViewport({ scale: 1 });
            const fitScale = Math.min(PDF_TO_CSS_UNITS, availableWidth / unscaled.width);
            const scale = fitScale * zoom;
            const viewport = page.getViewport({ scale });
            const outputScale = window.devicePixelRatio || 1;
            const context = canvas.getContext("2d");

            if (!context) {
                throw new Error("Unable to create a canvas context.");
            }

            canvas.width = Math.floor(viewport.width * outputScale);
            canvas.height = Math.floor(viewport.height * outputScale);
            canvas.style.width = `${Math.floor(viewport.width)}px`;
            canvas.style.height = `${Math.floor(viewport.height)}px`;

            const task = page.render({
                canvas,
                viewport,
                transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined
            });

            renderTaskRef.current = task;

            try {
                await task.promise;

                if (!cancelled) {
                    setRenderedScale(scale / PDF_TO_CSS_UNITS);
                }
            } finally {
                if (renderTaskRef.current === task) {
                    renderTaskRef.current = null;
                }
            }

            await renderTextLayer(viewport, scale);
        };

        // Invisible text on top of the canvas, positioned over the drawn
        // glyphs. Search highlights are painted on it, and it also makes the
        // page text selectable.
        const renderTextLayer = async (
            viewport: ReturnType<PDFPageProxy["getViewport"]>,
            scale: number
        ): Promise<void> => {
            const layer = textLayerRef.current;

            if (!layer || cancelled) {
                return;
            }

            const content = await loadTextContent(textCacheRef.current, pdf, pageNumber);

            if (cancelled) {
                return;
            }

            layer.replaceChildren();
            layer.style.setProperty("--total-scale-factor", String(scale));

            const textLayer = new TextLayer({ textContentSource: content, container: layer, viewport });

            try {
                await textLayer.render();
            } catch (reason) {
                // Text is optional: the page itself is already drawn.
                console.warn("PDF text layer failed:", reason);
                return;
            }

            if (!cancelled) {
                setTextLayerState(current => ({ page: pageNumber, version: current.version + 1 }));
            }
        };

        renderPage().catch((reason: unknown) => {
            const cancelledRender = reason instanceof Error && reason.name === "RenderingCancelledException";

            if (!cancelled && !cancelledRender) {
                console.error("PDF rendering failed:", reason);
                setError("The PDF was downloaded, but this page could not be rendered.");
            }
        });

        return () => {
            cancelled = true;
            renderTaskRef.current?.cancel();
        };
    }, [pdf, pageNumber, zoom, availableWidth]);

    const goToPage = (target: number): void => {
        if (!pageCount) {
            return;
        }

        const next = Math.min(pageCount, Math.max(1, Math.round(target)));
        setPageDraft(null);

        if (next !== pageNumber) {
            setPageNumber(next);
            bodyElement?.scrollTo({ top: 0, left: 0 });
        }
    };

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
                const content = await loadTextContent(textCacheRef.current, pdf, page);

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
    }, [pdf, query]);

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

    // Show the page that holds the current match (adjusted while rendering,
    // like the cursor itself, so the page and the match change together).
    if (currentMatch !== shownMatch) {
        setShownMatch(currentMatch);

        if (currentMatch && currentMatch.page !== pageNumber) {
            setPageDraft(null);
            setPageNumber(currentMatch.page);
        }
    }

    // Highlight the matches on the page on screen.
    useEffect(() => {
        const layer = textLayerRef.current;

        if (!layer || !query || textLayerState.page !== pageNumber) {
            return;
        }

        const ranges = findDomMatches(layer, query);
        const current = currentMatch?.page === pageNumber ? ranges[currentMatch.local] : undefined;
        const clear = paintMatches(ranges, current);

        if (current && bodyElement) {
            scrollRangeIntoView(current, bodyElement);
        }

        return clear;
    }, [query, currentMatch, pageNumber, textLayerState, bodyElement]);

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

    return (
        <div className="ufv-viewer ufv-pdf-viewer">
            {ready && (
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
                className="ufv-viewer-body ufv-viewer-body--stage ufv-viewer-body--center"
                ref={bodyRef}
                tabIndex={ready ? 0 : -1}
                onKeyDown={handleKeyDown}
                aria-label={ready ? `${fileName}, page ${pageNumber} of ${pageCount}` : undefined}
            >
                {loading && <ViewerStatus message={`Loading ${fileName}...`} />}

                {error ? (
                    <ViewerError title="PDF preview error" message={error} />
                ) : (
                    <div
                        className="ufv-viewer-center-item ufv-viewer-page ufv-pdf-page"
                        style={{ visibility: ready ? "visible" : "hidden" }}
                    >
                        <canvas ref={canvasRef} className="ufv-pdf-canvas" />
                        <div ref={textLayerRef} className="ufv-pdf-text-layer" />
                    </div>
                )}
            </div>

            {ready && (
                <div className="ufv-viewer-footer">
                    <span>{pageCount === 1 ? "1 page" : `${pageCount} pages`}</span>
                    <span>{renderedScale ? `${Math.round(renderedScale * 100)}% of actual size` : ""}</span>
                </div>
            )}
        </div>
    );
}
