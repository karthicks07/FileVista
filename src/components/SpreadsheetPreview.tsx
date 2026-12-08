import { ReactNode, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { fetchFileBuffer, getErrorMessage } from "../utils/fileFetch";
import { SEARCH_SKIP_ATTRIBUTE, useDomSearch } from "../utils/search";
import { escapeHtml, printHtml } from "../utils/fileActions";
import { usePrintAction } from "../utils/viewerHost";
import { ViewerError, ViewerStatus } from "./ViewerShell";
import "./SpreadsheetPreview.css";

interface SpreadsheetPreviewProps {
    url: string;
    fileName: string;
    /** 1 = 100 %. */
    zoom: number;
}

interface SheetData {
    rows: string[][];
    truncated: boolean;
}

interface SpreadsheetData {
    sheetNames: string[];
    sheets: Record<string, SheetData>;
}

const MAX_PREVIEW_ROWS = 500;

const SHEET_PRINT_CSS = `
    body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #1f2937; }
    h1 { margin: 0 0 8pt; font-size: 12pt; }
    table { border-collapse: collapse; }
    th, td { padding: 2pt 5pt; border: 0.5pt solid #b8bec8; text-align: left; vertical-align: top; white-space: nowrap; }
    th { background: #eef1f5; font-weight: 600; }
    thead { display: table-header-group; }
`;
const MAX_PREVIEW_COLUMNS = 30;

function getColumnLabel(columnIndex: number): string {
    let label = "";
    let index = columnIndex + 1;

    while (index > 0) {
        const remainder = (index - 1) % 26;
        label = String.fromCharCode(65 + remainder) + label;
        index = Math.floor((index - 1) / 26);
    }

    return label;
}

function readSheet(worksheet: XLSX.WorkSheet | undefined): SheetData {
    if (!worksheet || !worksheet["!ref"]) {
        return { rows: [], truncated: false };
    }

    const usedRange = XLSX.utils.decode_range(worksheet["!ref"]);
    const lastRow = Math.min(usedRange.e.r, MAX_PREVIEW_ROWS - 1);
    const lastColumn = Math.min(usedRange.e.c, MAX_PREVIEW_COLUMNS - 1);

    // Always start at A1 so row numbers and column letters match Excel.
    const previewRange = XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: lastRow, c: lastColumn }
    });

    const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        raw: false,
        defval: "",
        blankrows: true,
        range: previewRange
    });

    return {
        rows: rows.map(row => row.map(cell => (cell === null || cell === undefined ? "" : String(cell)))),
        truncated: usedRange.e.r >= MAX_PREVIEW_ROWS || usedRange.e.c >= MAX_PREVIEW_COLUMNS
    };
}

export function SpreadsheetPreview({ url, fileName, zoom }: SpreadsheetPreviewProps): ReactNode {
    const [spreadsheet, setSpreadsheet] = useState<SpreadsheetData | null>(null);
    const [activeSheet, setActiveSheet] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        let cancelled = false;
        const controller = new AbortController();

        const loadSpreadsheet = async (): Promise<void> => {
            setLoading(true);
            setError("");
            setSpreadsheet(null);
            setActiveSheet("");

            try {
                const buffer = await fetchFileBuffer(url, controller.signal);

                if (cancelled) {
                    return;
                }

                const workbook = XLSX.read(new Uint8Array(buffer), {
                    type: "array",
                    cellDates: true
                });

                if (workbook.SheetNames.length === 0) {
                    throw new Error("No worksheets were found in this file.");
                }

                const sheets: Record<string, SheetData> = {};

                for (const sheetName of workbook.SheetNames) {
                    sheets[sheetName] = readSheet(workbook.Sheets[sheetName]);
                }

                if (cancelled) {
                    return;
                }

                setSpreadsheet({ sheetNames: workbook.SheetNames, sheets });
                setActiveSheet(workbook.SheetNames[0]);
                setLoading(false);
            } catch (reason: unknown) {
                if (!cancelled) {
                    console.error("Spreadsheet loading failed:", reason);
                    setError(`Unable to preview the spreadsheet: ${getErrorMessage(reason)}`);
                    setLoading(false);
                }
            }
        };

        loadSpreadsheet().catch(() => undefined);

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [url]);

    const sheet = spreadsheet?.sheets[activeSheet];
    const rows = useMemo(() => sheet?.rows ?? [], [sheet]);
    const columnCount = useMemo(() => rows.reduce((max, row) => Math.max(max, row.length), 0), [rows]);

    // Searches the worksheet on screen; row numbers and column letters are skipped.
    const [gridBody, setGridBody] = useState<HTMLDivElement | null>(null);
    useDomSearch(gridBody, gridBody, rows);

    // Print the worksheet on screen (the previewed rows and columns).
    usePrintAction(
        rows.length > 0
            ? () => {
                  const table = gridBody?.querySelector("table")?.cloneNode(true) as HTMLTableElement | undefined;

                  if (!table) {
                      return Promise.resolve();
                  }

                  table.style.removeProperty("zoom");
                  return printHtml(`<h1>${escapeHtml(activeSheet)}</h1>${table.outerHTML}`, SHEET_PRINT_CSS);
              }
            : null
    );

    if (loading || error || !spreadsheet) {
        return (
            <div className="ufv-viewer ufv-spreadsheet-viewer">
                <div className="ufv-viewer-body">
                    {loading && <ViewerStatus message={`Loading ${fileName}...`} />}
                    {error && <ViewerError title="Spreadsheet preview error" message={error} />}
                </div>
            </div>
        );
    }

    return (
        <div className="ufv-viewer ufv-spreadsheet-viewer">
            {spreadsheet.sheetNames.length > 1 && (
                <div className="ufv-viewer-bar ufv-spreadsheet-tabs" role="tablist" aria-label="Worksheets">
                    {spreadsheet.sheetNames.map(sheetName => (
                        <button
                            key={sheetName}
                            type="button"
                            role="tab"
                            aria-selected={activeSheet === sheetName}
                            className={activeSheet === sheetName ? "ufv-spreadsheet-tab active" : "ufv-spreadsheet-tab"}
                            onClick={() => setActiveSheet(sheetName)}
                            title={sheetName}
                        >
                            {sheetName}
                        </button>
                    ))}
                </div>
            )}

            {sheet?.truncated && (
                <div className="ufv-spreadsheet-notice">
                    Preview is limited to the first {MAX_PREVIEW_ROWS} rows and {MAX_PREVIEW_COLUMNS} columns of this
                    worksheet.
                </div>
            )}

            <div
                className="ufv-viewer-body ufv-spreadsheet-body"
                ref={setGridBody}
                tabIndex={0}
                aria-label={`Worksheet ${activeSheet}`}
            >
                {rows.length === 0 || columnCount === 0 ? (
                    <div className="ufv-spreadsheet-empty">This worksheet is empty.</div>
                ) : (
                    <table className="ufv-spreadsheet-grid" style={{ zoom }}>
                        <thead {...{ [SEARCH_SKIP_ATTRIBUTE]: "" }}>
                            <tr>
                                <th className="ufv-spreadsheet-row-header" aria-label="Row" />
                                {Array.from({ length: columnCount }, (_, index) => (
                                    <th key={index}>{getColumnLabel(index)}</th>
                                ))}
                            </tr>
                        </thead>

                        <tbody>
                            {rows.map((row, rowIndex) => (
                                <tr key={rowIndex}>
                                    <th className="ufv-spreadsheet-row-header" {...{ [SEARCH_SKIP_ATTRIBUTE]: "" }}>
                                        {rowIndex + 1}
                                    </th>

                                    {Array.from({ length: columnCount }, (_, columnIndex) => (
                                        <td key={columnIndex} title={row[columnIndex] || undefined}>
                                            {row[columnIndex] ?? ""}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            <div className="ufv-viewer-footer">
                <span>{activeSheet}</span>
                <span>
                    {rows.length} rows · {columnCount} columns
                </span>
            </div>
        </div>
    );
}
