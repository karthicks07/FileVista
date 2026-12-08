import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import { fetchFileBuffer, getErrorMessage, hasZipSignature } from "../utils/fileFetch";
import { useElementSize } from "../utils/useElementSize";
import { useDomSearch } from "../utils/search";
import { useZoomScrollAnchor } from "../utils/zoom";
import { printHtml } from "../utils/fileActions";
import { usePrintAction } from "../utils/viewerHost";
import { ViewerError, ViewerStatus } from "./ViewerShell";
import "./DocxPreview.css";

interface DocxPreviewProps {
    url: string;
    fileName: string;
    /** 1 = 100 %. */
    zoom: number;
}

const DOCX_CLASS_NAME = "ufv-docx-document";

/** Pages already carry their margins: print them edge to edge, one per sheet. */
const DOCX_PRINT_CSS = `
    @page { margin: 0; }
    .${DOCX_CLASS_NAME}-wrapper { padding: 0 !important; background: none !important; }
    section.${DOCX_CLASS_NAME} { margin: 0 auto !important; box-shadow: none !important; break-after: page; }
    section.${DOCX_CLASS_NAME}:last-child { break-after: auto; }
`;

export function DocxPreview({ url, fileName, zoom }: DocxPreviewProps): ReactNode {
    const documentRef = useRef<HTMLDivElement | null>(null);
    /** Same element as documentRef, as state so the search can use it while rendering. */
    const [documentElement, setDocumentElement] = useState<HTMLDivElement | null>(null);
    const setDocumentRef = useCallback((element: HTMLDivElement | null) => {
        documentRef.current = element;
        setDocumentElement(element);
    }, []);
    const stylesRef = useRef<HTMLDivElement>(null);
    const [bodyRef, bodySize, bodyElement] = useElementSize<HTMLDivElement>();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [naturalWidth, setNaturalWidth] = useState(0);
    const [pageCount, setPageCount] = useState(0);

    useEffect(() => {
        let cancelled = false;
        const controller = new AbortController();

        const loadDocument = async (): Promise<void> => {
            setLoading(true);
            setError("");
            setNaturalWidth(0);
            setPageCount(0);

            documentRef.current?.replaceChildren();
            stylesRef.current?.replaceChildren();

            try {
                const buffer = await fetchFileBuffer(url, controller.signal);

                if (cancelled) {
                    return;
                }

                if (!hasZipSignature(buffer)) {
                    throw new Error("The file does not have a valid DOCX archive signature.");
                }

                const container = documentRef.current;

                if (!container || !stylesRef.current) {
                    throw new Error("Document preview container is unavailable.");
                }

                await renderAsync(buffer, container, stylesRef.current, {
                    className: DOCX_CLASS_NAME,
                    inWrapper: true,
                    ignoreWidth: false,
                    ignoreHeight: false,
                    ignoreFonts: false,
                    breakPages: true,
                    renderHeaders: true,
                    renderFooters: true,
                    renderFootnotes: true,
                    renderEndnotes: true,
                    renderComments: false,
                    useBase64URL: true,
                    experimental: false
                });

                if (cancelled) {
                    return;
                }

                // Measure the unscaled document width once. The zoom applied
                // afterwards is "fit to width" x "toolbar zoom".
                const previousZoom = container.style.zoom;
                container.style.zoom = "1";
                const width = container.offsetWidth;
                container.style.zoom = previousZoom;

                setNaturalWidth(width);
                setPageCount(container.querySelectorAll(`section.${DOCX_CLASS_NAME}`).length);
                setLoading(false);
            } catch (reason: unknown) {
                if (!cancelled) {
                    console.error("DOCX preview failed:", reason);
                    setError(`Unable to preview the document: ${getErrorMessage(reason)}`);
                    setLoading(false);
                }
            }
        };

        loadDocument().catch(() => undefined);

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [url]);

    // At 100 % pages are shown at their real size, or shrunk to fit the frame.
    const fitScale = naturalWidth > 0 && bodySize.width > 0 ? Math.min(1, bodySize.width / naturalWidth) : 1;
    const scale = fitScale * zoom;

    // Keep the same part of the document in view while zooming.
    useZoomScrollAnchor(bodyElement, scale);

    const rendered = !loading && !error;
    useDomSearch(rendered ? documentElement : null, bodyElement, rendered);

    // Print the rendered pages with the document's own styles, at real size.
    usePrintAction(
        rendered && documentElement
            ? () => printHtml((stylesRef.current?.innerHTML ?? "") + documentElement.innerHTML, DOCX_PRINT_CSS)
            : null
    );

    return (
        <div className="ufv-viewer ufv-docx-viewer">
            <div className="ufv-viewer-body ufv-viewer-body--stage" ref={bodyRef}>
                {loading && <ViewerStatus message={`Loading ${fileName}...`} />}

                {error && <ViewerError title="Document preview error" message={error} />}

                <div className="ufv-docx-styles" ref={stylesRef} />

                <div
                    className="ufv-docx-content"
                    ref={setDocumentRef}
                    style={{
                        display: error ? "none" : undefined,
                        zoom: scale
                    }}
                />
            </div>

            {!loading && !error && (
                <div className="ufv-viewer-footer">
                    <span>{pageCount === 1 ? "1 page" : `${pageCount} pages`}</span>
                    <span>{Math.round(scale * 100)}% of actual size</span>
                </div>
            )}
        </div>
    );
}
