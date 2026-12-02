import { createContext, useContext, useEffect, useMemo, useState } from "react";

/**
 * In-widget search ("Ctrl+F").
 *
 * FileVista owns the search bar and sends the typed text to the active viewer
 * through SearchContext. Each viewer finds the matches in its own content,
 * highlights them and reports the count back, so every file type shares one
 * search bar that looks and behaves the same.
 */

/** Search results are capped so very common terms stay fast. */
export const MAX_SEARCH_MATCHES = 1000;

export interface SearchRequest {
    /** Text to find; empty when the search bar is closed. Case is ignored. */
    query: string;
    /** Increments on every Next/Previous; the viewer moves one match. */
    step: number;
    direction: 1 | -1;
}

export interface SearchResult {
    total: number;
    /** 1-based position of the current match; 0 when there is none. */
    current: number;
    /** True while the viewer is still looking (large PDFs). */
    searching: boolean;
    /** True when there are more than MAX_SEARCH_MATCHES matches. */
    capped: boolean;
}

export const EMPTY_SEARCH_RESULT: SearchResult = { total: 0, current: 0, searching: false, capped: false };

export interface SearchContextValue {
    request: SearchRequest;
    report: (result: SearchResult) => void;
}

export const SearchContext = createContext<SearchContextValue>({
    request: { query: "", step: 0, direction: 1 },
    report: () => undefined
});

export function useSearchRequest(): SearchContextValue {
    return useContext(SearchContext);
}

/** Start offsets of every case-insensitive occurrence of `query` in `text`. */
export function findMatchOffsets(text: string, query: string, limit = MAX_SEARCH_MATCHES): number[] {
    const offsets: number[] = [];

    if (!query || !text) {
        return offsets;
    }

    const haystack = foldCase(text);
    const needle = foldCase(query);
    let index = haystack.indexOf(needle);

    while (index !== -1 && offsets.length < limit) {
        offsets.push(index);
        index = haystack.indexOf(needle, index + needle.length);
    }

    return offsets;
}

/** Lower-cases without changing the string length, so offsets stay valid. */
function foldCase(value: string): string {
    const lower = value.toLowerCase();
    return lower.length === value.length ? lower : value;
}

/**
 * Text is matched inside one block at a time, so a search never joins the end
 * of one paragraph, table cell or code line with the start of the next.
 */
const BLOCK_SELECTOR =
    "p, li, td, th, div, section, article, header, footer, h1, h2, h3, h4, h5, h6, pre, code, blockquote, caption";

/** Elements marked with this attribute (line numbers, headers) are not searched. */
export const SEARCH_SKIP_ATTRIBUTE = "data-ufv-search-skip";

interface TextSegment {
    node: Text;
    start: number;
}

/** Finds `query` in the rendered text below `root` and returns one Range per match. */
export function findDomMatches(root: HTMLElement, query: string, limit = MAX_SEARCH_MATCHES): Range[] {
    const ranges: Range[] = [];

    if (!query) {
        return ranges;
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: node => {
            const parent = node.parentElement;

            if (!parent || !node.nodeValue || parent.closest(`style, script, [${SEARCH_SKIP_ATTRIBUTE}]`)) {
                return NodeFilter.FILTER_REJECT;
            }

            return NodeFilter.FILTER_ACCEPT;
        }
    });

    let block: Element | null = null;
    let text = "";
    let segments: TextSegment[] = [];

    const flush = (): void => {
        for (const offset of findMatchOffsets(text, query, limit - ranges.length)) {
            const range = document.createRange();
            const start = locate(segments, offset);
            const end = locate(segments, offset + query.length);

            range.setStart(start.node, start.offset);
            range.setEnd(end.node, end.offset);
            ranges.push(range);
        }
    };

    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const nodeBlock = node.parentElement?.closest(BLOCK_SELECTOR) ?? null;

        if (nodeBlock !== block) {
            flush();

            if (ranges.length >= limit) {
                return ranges;
            }

            block = nodeBlock;
            text = "";
            segments = [];
        }

        segments.push({ node, start: text.length });
        text += node.nodeValue ?? "";
    }

    flush();
    return ranges;
}

/** Maps an offset in the joined block text back to a text node and offset. */
function locate(segments: TextSegment[], offset: number): { node: Text; offset: number } {
    for (let index = segments.length - 1; index >= 0; index--) {
        const segment = segments[index];

        if (offset >= segment.start) {
            const length = segment.node.nodeValue?.length ?? 0;
            return { node: segment.node, offset: Math.min(offset - segment.start, length) };
        }
    }

    return { node: segments[0].node, offset: 0 };
}

/* ---------------------------------------------------------------------------
 * Highlighting
 *
 * Uses the CSS Custom Highlight API, which paints matches without changing
 * the DOM (the viewers' DOM belongs to React or to third-party renderers).
 * The registry is shared by every FileVista on the page, so each widget only
 * adds and removes its own ranges. Browsers without the API select the
 * current match instead.
 * ------------------------------------------------------------------------- */

const MATCH_HIGHLIGHT = "ufv-search-match";
const CURRENT_HIGHLIGHT = "ufv-search-current";

interface HighlightLike {
    priority: number;
    add(range: Range): void;
    delete(range: Range): boolean;
}

interface HighlightRegistryLike {
    get(name: string): HighlightLike | undefined;
    set(name: string, highlight: HighlightLike): void;
}

interface HighlightApi {
    registry: HighlightRegistryLike;
    create: () => HighlightLike;
}

function getHighlightApi(): HighlightApi | null {
    const registry = (window.CSS as unknown as { highlights?: HighlightRegistryLike } | undefined)?.highlights;
    const HighlightClass = (window as unknown as { Highlight?: new () => HighlightLike }).Highlight;

    return registry && HighlightClass ? { registry, create: () => new HighlightClass() } : null;
}

function getHighlight(api: HighlightApi, name: string): HighlightLike {
    let highlight = api.registry.get(name);

    if (!highlight) {
        highlight = api.create();
        api.registry.set(name, highlight);
    }

    return highlight;
}

/** Paints all matches and the current one. Returns a function that removes them. */
export function paintMatches(ranges: Range[], current: Range | undefined): () => void {
    const api = getHighlightApi();

    if (!api) {
        if (!current) {
            return () => undefined;
        }

        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(current);

        return () => {
            if (selection?.rangeCount && selection.getRangeAt(0) === current) {
                selection.removeAllRanges();
            }
        };
    }

    const matches = getHighlight(api, MATCH_HIGHLIGHT);
    const active = getHighlight(api, CURRENT_HIGHLIGHT);
    // The current match is also in `matches`; paint it on top.
    active.priority = 1;

    ranges.forEach(range => matches.add(range));

    if (current) {
        active.add(current);
    }

    return () => {
        ranges.forEach(range => matches.delete(range));

        if (current) {
            active.delete(current);
        }
    };
}

/** Scrolls `container` just enough to show the match, centering it when it moves. */
export function scrollRangeIntoView(range: Range, container: HTMLElement): void {
    const rect = range.getBoundingClientRect();

    if (rect.width === 0 && rect.height === 0) {
        return;
    }

    const box = container.getBoundingClientRect();
    const margin = 24;
    let top = container.scrollTop;
    let left = container.scrollLeft;

    if (rect.top < box.top + margin || rect.bottom > box.bottom - margin) {
        top += rect.top - box.top - (box.height - rect.height) / 2;
    }

    if (rect.left < box.left + margin || rect.right > box.right - margin) {
        left += rect.left - box.left - (box.width - rect.width) / 2;
    }

    if (top !== container.scrollTop || left !== container.scrollLeft) {
        container.scrollTo({ top, left });
    }
}

/* ---------------------------------------------------------------------------
 * Hooks
 * ------------------------------------------------------------------------- */

/**
 * Index of the current match. Starts at the first match for every new search
 * (new query or new `resetKey`) and follows Next/Previous, wrapping around at
 * both ends.
 */
export function useMatchCursor(total: number, request: SearchRequest, resetKey: unknown): number {
    const { query, step, direction } = request;
    const [cursor, setCursor] = useState({ index: 0, query, resetKey, step });
    let index = cursor.index;

    // Adjusting state while rendering (instead of in an effect) avoids a
    // second render with a stale cursor.
    if (cursor.query !== query || cursor.resetKey !== resetKey) {
        index = 0;
        setCursor({ index, query, resetKey, step });
    } else if (cursor.step !== step) {
        index = total > 0 ? (cursor.index + direction + total) % total : 0;
        setCursor({ index, query, resetKey, step });
    }

    return total > 0 ? Math.min(index, total - 1) : 0;
}

interface DomSearchState {
    query: string;
    ranges: Range[];
}

const NO_DOM_MATCHES: DomSearchState = { query: "", ranges: [] };

/**
 * Search for viewers that render real HTML text (Word, spreadsheets, text and
 * code). `contentKey` must change whenever the rendered content changes.
 */
export function useDomSearch(root: HTMLElement | null, scrollContainer: HTMLElement | null, contentKey: unknown): void {
    const { request, report } = useSearchRequest();
    const [found, setFound] = useState<DomSearchState>(NO_DOM_MATCHES);
    const query = request.query;

    // Searched after the next paint, so the DOM shows the latest content.
    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            setFound(
                root && query ? { query, ranges: findDomMatches(root, query, MAX_SEARCH_MATCHES + 1) } : NO_DOM_MATCHES
            );
        });

        return () => cancelAnimationFrame(frame);
    }, [root, query, contentKey]);

    const searching = Boolean(query) && found.query !== query;
    const ranges = searching ? NO_DOM_MATCHES.ranges : found.ranges;
    const capped = ranges.length > MAX_SEARCH_MATCHES;
    const matches = useMemo(() => (capped ? ranges.slice(0, MAX_SEARCH_MATCHES) : ranges), [ranges, capped]);
    const index = useMatchCursor(matches.length, request, found);
    const current: Range | undefined = matches[index];

    useEffect(() => {
        report(
            query ? { total: matches.length, current: current ? index + 1 : 0, searching, capped } : EMPTY_SEARCH_RESULT
        );
    }, [query, matches, current, index, searching, capped, report]);

    useEffect(() => {
        if (matches.length === 0) {
            return;
        }

        const clear = paintMatches(matches, current);

        if (current && scrollContainer) {
            scrollRangeIntoView(current, scrollContainer);
        }

        return clear;
    }, [matches, current, scrollContainer]);
}
