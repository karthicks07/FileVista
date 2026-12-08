/**
 * Download and print helpers for the toolbar buttons.
 *
 * Printing happens in a hidden iframe: the widget's own page (toolbar, other
 * Mendix content) is never printed, only the file.
 */

/** Saves the file under its own name. */
export async function downloadFile(url: string, fileName: string): Promise<void> {
    try {
        const response = await fetch(url, { credentials: "same-origin" });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const objectUrl = URL.createObjectURL(await response.blob());
        clickLink(objectUrl, fileName);
        // Give the browser time to start the download before releasing it.
        setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (reason) {
        // Let the browser download the URL itself (it may still prompt).
        console.warn("FileVista: download via fetch failed, using a direct link.", reason);
        clickLink(url, fileName);
    }
}

function clickLink(href: string, fileName: string): void {
    const link = document.createElement("a");
    link.href = href;
    link.download = fileName;
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
}

/** How long a print frame is kept after printing starts (ms). */
const PRINT_FRAME_LIFETIME = 60_000;

function createPrintFrame(): HTMLIFrameElement {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // Not display:none, which stops some browsers from printing the frame.
    Object.assign(frame.style, {
        position: "fixed",
        right: "0",
        bottom: "0",
        width: "0",
        height: "0",
        border: "0",
        visibility: "hidden"
    });
    // In fullscreen only the fullscreen element and its children render.
    (document.fullscreenElement ?? document.body).appendChild(frame);
    return frame;
}

function printFrame(frame: HTMLIFrameElement, cleanup?: () => void): void {
    const target = frame.contentWindow;

    const remove = (): void => {
        frame.remove();
        cleanup?.();
    };

    if (!target) {
        remove();
        throw new Error("The print frame could not be created.");
    }

    target.addEventListener("afterprint", () => setTimeout(remove, 1000), { once: true });
    setTimeout(remove, PRINT_FRAME_LIFETIME);
    target.focus();
    target.print();
}

/** Prints a PDF with the browser's own PDF printing (all pages, original quality). */
export function printPdf(data: Uint8Array): Promise<void> {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/pdf" }));
        const frame = createPrintFrame();

        frame.addEventListener(
            "load",
            () => {
                // The browser's PDF viewer needs a moment after "load" to lay out.
                setTimeout(() => {
                    try {
                        printFrame(frame, () => URL.revokeObjectURL(objectUrl));
                        resolve();
                    } catch (reason) {
                        reject(reason);
                    }
                }, 300);
            },
            { once: true }
        );
        frame.src = objectUrl;
    });
}

/** Prints an HTML body, with `css` for the print page. */
export async function printHtml(bodyHtml: string, css = ""): Promise<void> {
    const frame = createPrintFrame();
    const frameDocument = frame.contentDocument;

    if (!frameDocument) {
        frame.remove();
        throw new Error("The print frame could not be created.");
    }

    frameDocument.open();
    frameDocument.write(
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title></title><style>${BASE_PRINT_CSS}${css}</style></head><body>${bodyHtml}</body></html>`
    );
    frameDocument.close();

    // Wait for images (slides, pictures) before printing.
    await Promise.all(
        Array.from(frameDocument.images).map(image =>
            image.complete ? Promise.resolve() : new Promise(done => (image.onload = image.onerror = done))
        )
    );

    printFrame(frame);
}

const BASE_PRINT_CSS = `
    @page { margin: 12mm; }
    html, body { margin: 0; padding: 0; background: #ffffff; }
    .ufv-print-image { display: block; max-width: 100%; max-height: 100vh; margin: 0 auto; object-fit: contain; }
    .ufv-print-page { break-after: page; page-break-after: always; }
    .ufv-print-page:last-child { break-after: auto; page-break-after: auto; }
`;

/** Prints images, one per printed page (slides, pictures). */
export function printImages(sources: string[]): Promise<void> {
    const pages = sources
        .map(
            source =>
                `<div class="ufv-print-page"><img class="ufv-print-image" src="${escapeAttribute(
                    source
                )}" alt=""></div>`
        )
        .join("");

    return printHtml(pages);
}

export function escapeHtml(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
    return escapeHtml(value).replace(/"/g, "&quot;");
}
