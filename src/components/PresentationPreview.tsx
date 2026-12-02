import { KeyboardEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PPTXViewer } from "pptxviewjs";
import * as XLSX from "xlsx";
import { fetchFileBuffer, getErrorMessage, hasZipSignature } from "../utils/fileFetch";
import {
    EMPTY_SEARCH_RESULT,
    MAX_SEARCH_MATCHES,
    findMatchOffsets,
    useMatchCursor,
    useSearchRequest
} from "../utils/search";
import { useElementSize } from "../utils/useElementSize";
import { ViewerError, ViewerStatus } from "./ViewerShell";
import "./PresentationPreview.css";

interface PresentationPreviewProps {
    url: string;
    fileName: string;
    /** 1 = 100 %. */
    zoom: number;
}

/** Slides are drawn on a 16:9 canvas; other ratios are letterboxed. */
const SLIDE_ASPECT_RATIO = 16 / 9;
const MAX_FIT_WIDTH = 1280;

type ViewerTask = (viewer: PPTXViewer, canvas: HTMLCanvasElement) => Promise<unknown>;

/** One search match: the n-th occurrence (`local`) on a slide (0-based). */
interface SlideMatch {
    slide: number;
    local: number;
}

const RELATIONSHIPS_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/**
 * The text of every slide, in slide order. Slides are drawn on a canvas, so
 * the search reads the text from the .pptx itself: each paragraph's runs
 * (a:t), one paragraph per line. The zip reader comes with SheetJS (CFB).
 */
function readSlideTexts(buffer: ArrayBuffer): string[] {
    // SheetJS types its bundled CFB/zip reader as `any`.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cfb: any = XLSX.CFB;
    const archive = cfb.read(new Uint8Array(buffer), { type: "array" });

    const readXml = (path: string): Document | null => {
        // CFB looks zip entries up by absolute path ("/ppt/...").
        const entry = cfb.find(archive, `/${path}`);
        const content: ArrayLike<number> | undefined = entry?.content;

        return content?.length
            ? new DOMParser().parseFromString(
                  new TextDecoder("utf-8").decode(new Uint8Array(content)),
                  "application/xml"
              )
            : null;
    };

    const presentation = readXml("ppt/presentation.xml");
    const relationships = readXml("ppt/_rels/presentation.xml.rels");

    if (!presentation || !relationships) {
        return [];
    }

    const targets = new Map<string, string>();

    for (const relationship of Array.from(relationships.getElementsByTagName("Relationship"))) {
        targets.set(relationship.getAttribute("Id") ?? "", relationship.getAttribute("Target") ?? "");
    }

    return Array.from(presentation.getElementsByTagNameNS("*", "sldId")).map(slideId => {
        const id = slideId.getAttributeNS(RELATIONSHIPS_NS, "id") ?? slideId.getAttribute("r:id") ?? "";
        const target = targets.get(id) ?? "";
        const path = target.startsWith("/") ? target.slice(1) : `ppt/${target}`;
        const slide = target ? readXml(path) : null;

        if (!slide) {
            return "";
        }

        return Array.from(slide.getElementsByTagNameNS("*", "p"))
            .map(paragraph =>
                Array.from(paragraph.getElementsByTagNameNS("*", "t"))
                    .map(run => run.textContent ?? "")
                    .join("")
            )
            .join("\n");
    });
}

export function PresentationPreview({ url, fileName, zoom }: PresentationPreviewProps): ReactNode {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const viewerRef = useRef<PPTXViewer | null>(null);
    const queueRef = useRef<Promise<void>>(Promise.resolve());
    const [bodyRef, bodySize] = useElementSize<HTMLDivElement>();

    const [ready, setReady] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [slideCount, setSlideCount] = useState(0);
    const [currentSlide, setCurrentSlide] = useState(0);
    const [slideTexts, setSlideTexts] = useState<string[]>([]);
    const { request, report } = useSearchRequest();
    const query = request.query;

    // PPTXViewer draws on one canvas; run every draw call one after another.
    const enqueue = useCallback((task: ViewerTask): void => {
        queueRef.current = queueRef.current
            .then(async () => {
                const viewer = viewerRef.current;
                const canvas = canvasRef.current;

                if (viewer && canvas) {
                    await task(viewer, canvas);
                }
            })
            .catch((reason: unknown) => {
                console.error("PPTX rendering failed:", reason);
            });
    }, []);

    useEffect(() => {
        let cancelled = false;
        const controller = new AbortController();

        const loadPresentation = async (): Promise<void> => {
            setReady(false);
            setLoading(true);
            setError("");
            setSlideCount(0);
            setCurrentSlide(0);
            setSlideTexts([]);

            try {
                const buffer = await fetchFileBuffer(url, controller.signal);

                if (cancelled) {
                    return;
                }

                if (!hasZipSignature(buffer)) {
                    throw new Error("The file does not have a valid PPTX archive signature.");
                }

                const canvas = canvasRef.current;

                if (!canvas) {
                    throw new Error("Presentation canvas is unavailable.");
                }

                const viewer = new PPTXViewer({
                    canvas,
                    slideSizeMode: "fit",
                    backgroundColor: "#ffffff"
                });

                await viewer.loadFile(buffer);

                if (cancelled) {
                    viewer.destroy();
                    return;
                }

                const totalSlides = viewer.getSlideCount();

                if (totalSlides < 1) {
                    viewer.destroy();
                    throw new Error("No slides were found in this presentation.");
                }

                viewerRef.current = viewer;

                try {
                    setSlideTexts(readSlideTexts(buffer));
                } catch (reason) {
                    // Search is optional: the slides still show.
                    console.warn("Unable to read the slide text for search:", reason);
                }

                setSlideCount(totalSlides);
                setCurrentSlide(viewer.getCurrentSlideIndex());
                setReady(true);
                setLoading(false);
            } catch (reason: unknown) {
                if (!cancelled) {
                    console.error("PPTX preview failed:", reason);
                    setError(`Unable to preview the presentation: ${getErrorMessage(reason)}`);
                    setLoading(false);
                }
            }
        };

        loadPresentation().catch(() => undefined);

        return () => {
            cancelled = true;
            controller.abort();
            viewerRef.current?.destroy();
            viewerRef.current = null;
        };
    }, [url]);

    // 100 % = slide fitted inside the viewer; zoom enlarges it from there.
    const fitWidth = Math.max(0, Math.min(MAX_FIT_WIDTH, bodySize.width, bodySize.height * SLIDE_ASPECT_RATIO));
    const displayWidth = Math.round(fitWidth * zoom);
    const displayHeight = Math.round(displayWidth / SLIDE_ASPECT_RATIO);

    // Re-render at the displayed size (sharp at any zoom level). PPTXViewer
    // reads the canvas' CSS pixel size to pick its drawing resolution.
    useEffect(() => {
        if (!ready || displayWidth <= 0) {
            return;
        }

        const timeoutId = setTimeout(() => {
            enqueue(async (viewer, canvas) => {
                canvas.style.width = `${displayWidth}px`;
                canvas.style.height = `${displayHeight}px`;
                await viewer.render(canvas, { scale: 1, quality: "high" });
            });
        }, 60);

        return () => clearTimeout(timeoutId);
    }, [ready, displayWidth, displayHeight, enqueue]);

    const goToSlide = (index: number): void => {
        if (!ready || index < 0 || index >= slideCount) {
            return;
        }

        enqueue(async (viewer, canvas) => {
            await viewer.goToSlide(index, canvas);
            setCurrentSlide(viewer.getCurrentSlideIndex());
        });
    };

    // Search: slides are pictures, so the search jumps to the slide that holds
    // the match; it cannot highlight the words on the slide.
    const matches = useMemo(() => {
        const found: SlideMatch[] = [];

        if (!query) {
            return found;
        }

        slideTexts.forEach((text, slide) => {
            const count = findMatchOffsets(text, query, MAX_SEARCH_MATCHES + 1 - found.length).length;

            for (let local = 0; local < count; local++) {
                found.push({ slide, local });
            }
        });

        return found;
    }, [slideTexts, query]);

    const capped = matches.length > MAX_SEARCH_MATCHES;
    const matchCount = capped ? MAX_SEARCH_MATCHES : matches.length;
    const matchIndex = useMatchCursor(matchCount, request, matches);
    const currentMatch: SlideMatch | undefined = matches[matchIndex];

    useEffect(() => {
        if (!query) {
            report(EMPTY_SEARCH_RESULT);
        } else {
            report({ total: matchCount, current: currentMatch ? matchIndex + 1 : 0, searching: false, capped });
        }
    }, [query, matchCount, currentMatch, matchIndex, capped, report]);

    useEffect(() => {
        if (currentMatch && ready) {
            enqueue(async (viewer, canvas) => {
                if (viewer.getCurrentSlideIndex() !== currentMatch.slide) {
                    await viewer.goToSlide(currentMatch.slide, canvas);
                    setCurrentSlide(viewer.getCurrentSlideIndex());
                }
            });
        }
    }, [currentMatch, ready, enqueue]);

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.target !== event.currentTarget) {
            return;
        }

        if (event.key === "ArrowRight" || event.key === "PageDown") {
            event.preventDefault();
            goToSlide(currentSlide + 1);
        } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
            event.preventDefault();
            goToSlide(currentSlide - 1);
        }
    };

    return (
        <div className="ufv-viewer ufv-presentation-viewer">
            {ready && (
                <div className="ufv-viewer-bar">
                    <div className="ufv-viewer-bar-group ufv-viewer-bar-group--center">
                        <button
                            type="button"
                            className="ufv-viewer-button"
                            onClick={() => goToSlide(currentSlide - 1)}
                            disabled={currentSlide <= 0}
                            aria-label="Previous slide"
                            title="Previous slide"
                        >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M15 18l-6-6 6-6" />
                            </svg>
                        </button>

                        <span className="ufv-viewer-label ufv-presentation-count">
                            Slide {currentSlide + 1} of {slideCount}
                        </span>

                        <button
                            type="button"
                            className="ufv-viewer-button"
                            onClick={() => goToSlide(currentSlide + 1)}
                            disabled={currentSlide >= slideCount - 1}
                            aria-label="Next slide"
                            title="Next slide"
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
                aria-label={ready ? `${fileName}, slide ${currentSlide + 1} of ${slideCount}` : undefined}
            >
                {loading && <ViewerStatus message={`Loading ${fileName}...`} />}

                {error ? (
                    <ViewerError title="Presentation preview error" message={error} />
                ) : (
                    <canvas
                        ref={canvasRef}
                        className="ufv-viewer-center-item ufv-viewer-page ufv-presentation-canvas"
                        style={{ visibility: ready ? "visible" : "hidden" }}
                    />
                )}
            </div>

            {ready && (
                <div className="ufv-viewer-footer">
                    <span>{slideCount === 1 ? "1 slide" : `${slideCount} slides`}</span>
                    <span>{Math.round(zoom * 100)}% of fitted size</span>
                </div>
            )}
        </div>
    );
}
