import { KeyboardEvent, ReactNode, RefObject } from "react";
import { SearchResult } from "../utils/search";
import "./SearchBar.css";

interface SearchBarProps {
    inputRef: RefObject<HTMLInputElement | null>;
    value: string;
    /** The text the viewer is currently searching for (after debouncing). */
    activeQuery: string;
    result: SearchResult;
    onChange: (value: string) => void;
    onNext: () => void;
    onPrevious: () => void;
    onClose: () => void;
}

/** One search bar shared by every viewer that has searchable text. */
export function SearchBar(props: SearchBarProps): ReactNode {
    const { inputRef, value, activeQuery, result, onChange, onNext, onPrevious, onClose } = props;
    const hasQuery = value.trim().length > 0;
    const pending = hasQuery && (result.searching || value !== activeQuery);
    const canMove = !pending && result.total > 0;

    let status = "";

    if (pending) {
        status = "Searching...";
    } else if (hasQuery) {
        status = result.total === 0 ? "No results" : `${result.current} of ${result.total}${result.capped ? "+" : ""}`;
    }

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
        if (event.key === "Enter") {
            event.preventDefault();

            if (event.shiftKey) {
                onPrevious();
            } else {
                onNext();
            }
        } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
        }
    };

    return (
        <div className="ufv-search-bar" role="search">
            <label className="ufv-search-field">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="10.8" cy="10.8" r="6.8" />
                    <path d="M16 16l5 5" />
                </svg>

                <input
                    ref={inputRef}
                    type="text"
                    className="ufv-search-input"
                    placeholder="Find in document"
                    aria-label="Find in document"
                    value={value}
                    onChange={event => onChange(event.target.value)}
                    onKeyDown={handleKeyDown}
                    spellCheck={false}
                    autoComplete="off"
                />

                <span
                    className={
                        hasQuery && !pending && result.total === 0
                            ? "ufv-search-status ufv-search-status--empty"
                            : "ufv-search-status"
                    }
                    role="status"
                    aria-live="polite"
                >
                    {status}
                </span>
            </label>

            <button
                type="button"
                className="ufv-viewer-button"
                onClick={onPrevious}
                disabled={!canMove}
                aria-label="Previous match"
                title="Previous match (Shift+Enter)"
            >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18 15l-6-6-6 6" />
                </svg>
            </button>

            <button
                type="button"
                className="ufv-viewer-button"
                onClick={onNext}
                disabled={!canMove}
                aria-label="Next match"
                title="Next match (Enter)"
            >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                </svg>
            </button>

            <button
                type="button"
                className="ufv-viewer-button"
                onClick={onClose}
                aria-label="Close search"
                title="Close (Esc)"
            >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                </svg>
            </button>
        </div>
    );
}
