import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import hljs from "highlight.js/lib/common";
import "highlight.js/styles/github.css";
import { fetchFileBuffer, getErrorMessage } from "../utils/fileFetch";
import { SEARCH_SKIP_ATTRIBUTE, useDomSearch } from "../utils/search";
import { escapeHtml as escapeForPrint, printHtml } from "../utils/fileActions";
import { usePrintAction } from "../utils/viewerHost";
import { ViewerError, ViewerStatus } from "./ViewerShell";
import "./TextCodePreview.css";

interface TextCodePreviewProps {
    url: string;
    fileName: string;
    /** 1 = 100 %. */
    zoom: number;
}

const MAX_PREVIEW_SIZE = 5 * 1024 * 1024;
/** Syntax highlighting very large files freezes the browser. */
const MAX_HIGHLIGHT_SIZE = 1024 * 1024;
const BASE_FONT_SIZE = 12;

const LANGUAGE_MAP: Record<string, string> = {
    js: "javascript",
    jsx: "javascript",
    ts: "typescript",
    tsx: "typescript",
    py: "python",
    html: "xml",
    xml: "xml",
    json: "json",
    css: "css",
    java: "java",
    sql: "sql",
    c: "c",
    cpp: "cpp",
    md: "markdown",
    log: "plaintext",
    txt: "plaintext"
};

const LANGUAGE_LABELS: Record<string, string> = {
    javascript: "JavaScript",
    typescript: "TypeScript",
    python: "Python",
    xml: "XML / HTML",
    json: "JSON",
    css: "CSS",
    java: "Java",
    sql: "SQL",
    c: "C",
    cpp: "C++",
    markdown: "Markdown",
    plaintext: "Plain text"
};

export function TextCodePreview({ url, fileName, zoom }: TextCodePreviewProps): ReactNode {
    const [content, setContent] = useState("");
    const [byteLength, setByteLength] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [wrapLines, setWrapLines] = useState(false);
    const [copyMessage, setCopyMessage] = useState("");
    const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const extension = fileName.includes(".") ? fileName.split(".").pop()?.toLowerCase() ?? "" : "";
    const language = LANGUAGE_MAP[extension] ?? "plaintext";
    const isCode = language !== "plaintext" && language !== "markdown";

    useEffect(() => {
        let cancelled = false;
        const controller = new AbortController();

        const loadText = async (): Promise<void> => {
            setLoading(true);
            setError("");
            setContent("");

            try {
                const buffer = await fetchFileBuffer(url, controller.signal, {
                    maxBytes: MAX_PREVIEW_SIZE
                });

                if (cancelled) {
                    return;
                }

                const text = new TextDecoder("utf-8").decode(buffer).replace(/\r\n?/g, "\n");

                setContent(text);
                setByteLength(buffer.byteLength);
                setLoading(false);
            } catch (reason: unknown) {
                if (!cancelled) {
                    console.error("Text preview failed:", reason);
                    setError(`Unable to preview the file: ${getErrorMessage(reason)}`);
                    setLoading(false);
                }
            }
        };

        loadText().catch(() => undefined);

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [url]);

    useEffect(() => () => clearTimeout(copyTimeoutRef.current), []);

    const lines = useMemo(() => {
        if (isCode && content.length <= MAX_HIGHLIGHT_SIZE) {
            try {
                return splitHighlightedLines(hljs.highlight(content, { language }).value);
            } catch (reason) {
                console.warn("Syntax highlighting failed:", reason);
            }
        }

        return content.split("\n").map(escapeHtml);
    }, [content, language, isCode]);

    const [textBody, setTextBody] = useState<HTMLDivElement | null>(null);
    useDomSearch(textBody, textBody, lines);

    usePrintAction(
        !loading && !error
            ? () =>
                  printHtml(
                      `<pre>${escapeForPrint(content)}</pre>`,
                      "pre { margin: 0; font: 9pt/1.45 Consolas, 'Courier New', monospace; white-space: pre-wrap; overflow-wrap: anywhere; }"
                  )
            : null
    );

    const copyContent = async (): Promise<void> => {
        try {
            await navigator.clipboard.writeText(content);
            setCopyMessage("Copied");
        } catch (reason) {
            console.error("Unable to copy file content:", reason);
            setCopyMessage("Copy failed");
        }

        clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = setTimeout(() => setCopyMessage(""), 2000);
    };

    if (loading || error) {
        return (
            <div className="ufv-viewer ufv-text-viewer">
                <div className="ufv-viewer-body">
                    {loading && <ViewerStatus message={`Loading ${fileName}...`} />}
                    {error && <ViewerError title="File preview error" message={error} />}
                </div>
            </div>
        );
    }

    return (
        <div className="ufv-viewer ufv-text-viewer">
            <div className="ufv-viewer-bar">
                <div className="ufv-viewer-bar-group">
                    <span className="ufv-viewer-badge">{extension.toUpperCase() || "TEXT"}</span>
                    <span className="ufv-viewer-label">{LANGUAGE_LABELS[language] ?? language}</span>
                </div>

                <div className="ufv-viewer-bar-group">
                    <button
                        type="button"
                        onClick={() => setWrapLines(current => !current)}
                        className={wrapLines ? "ufv-viewer-button active" : "ufv-viewer-button"}
                        aria-pressed={wrapLines}
                    >
                        Word wrap
                    </button>

                    <button type="button" onClick={copyContent} className="ufv-viewer-button">
                        {copyMessage || "Copy"}
                    </button>
                </div>
            </div>

            <div
                className={wrapLines ? "ufv-viewer-body ufv-text-body wrap-lines" : "ufv-viewer-body ufv-text-body"}
                ref={setTextBody}
                tabIndex={0}
                aria-label={fileName}
            >
                {/* Zoom scales the font size, so wrapped text re-flows to the frame width. */}
                <table className="ufv-text-code-table" style={{ fontSize: BASE_FONT_SIZE * zoom }}>
                    <tbody>
                        {lines.map((line, index) => (
                            <tr key={index}>
                                <td className="ufv-text-line-number" {...{ [SEARCH_SKIP_ATTRIBUTE]: "" }}>
                                    {index + 1}
                                </td>
                                <td className="ufv-text-code-cell">
                                    <code
                                        className={isCode ? "hljs" : "ufv-text-plain"}
                                        dangerouslySetInnerHTML={{ __html: line }}
                                    />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="ufv-viewer-footer">
                <span>{lines.length === 1 ? "1 line" : `${lines.length} lines`}</span>
                <span>{formatBytes(byteLength)}</span>
            </div>
        </div>
    );
}

/**
 * highlight.js returns one HTML string in which a <span> may cover several
 * lines (block comments, template strings). Splitting it naively on "\n"
 * leaves unbalanced tags per row and loses the colouring. Close the open
 * spans at the end of every line and re-open them on the next one.
 */
function splitHighlightedLines(html: string): string[] {
    const lines: string[] = [];
    const openTags: string[] = [];
    const tokenPattern = /(<span[^>]*>)|(<\/span>)|(\n)/g;
    let current = "";
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenPattern.exec(html)) !== null) {
        current += html.slice(lastIndex, match.index);

        if (match[1]) {
            openTags.push(match[1]);
            current += match[1];
        } else if (match[2]) {
            openTags.pop();
            current += match[2];
        } else {
            lines.push(current + "</span>".repeat(openTags.length));
            current = openTags.join("");
        }

        lastIndex = tokenPattern.lastIndex;
    }

    lines.push(current + html.slice(lastIndex));
    return lines;
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
