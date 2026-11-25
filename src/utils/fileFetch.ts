const DEFAULT_TIMEOUT_MS = 60000;

interface FetchFileOptions {
    accept?: string;
    timeoutMs?: number;
    maxBytes?: number;
}

/**
 * Downloads a Mendix file as an ArrayBuffer.
 * All viewers that need the raw file bytes use this helper so that
 * security checks, timeouts and error messages are identical.
 */
export async function fetchFileBuffer(
    url: string,
    signal: AbortSignal,
    options: FetchFileOptions = {}
): Promise<ArrayBuffer> {
    const fileUrl = new URL(url, window.location.href);

    if (fileUrl.origin !== window.location.origin) {
        throw new Error("The file URL must belong to the current Mendix application.");
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    let timedOut = false;

    if (signal.aborted) {
        controller.abort();
    } else {
        signal.addEventListener("abort", abort);
    }

    const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);

    try {
        const response = await fetch(fileUrl.toString(), {
            method: "GET",
            credentials: "same-origin",
            headers: options.accept ? { Accept: options.accept } : undefined,
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error(`The file request failed with HTTP ${response.status}.`);
        }

        const declaredLength = Number(response.headers.get("content-length") ?? 0);

        if (options.maxBytes && declaredLength > options.maxBytes) {
            throw new Error(tooLargeMessage(options.maxBytes));
        }

        const buffer = await response.arrayBuffer();

        if (buffer.byteLength === 0) {
            throw new Error("The file is empty.");
        }

        if (options.maxBytes && buffer.byteLength > options.maxBytes) {
            throw new Error(tooLargeMessage(options.maxBytes));
        }

        return buffer;
    } catch (reason: unknown) {
        if (timedOut) {
            throw new Error(`The file took longer than ${Math.round(timeoutMs / 1000)} seconds to download.`);
        }

        throw reason;
    } finally {
        clearTimeout(timeoutId);
        signal.removeEventListener("abort", abort);
    }
}

/** Office Open XML files (docx, xlsx, pptx) are ZIP archives starting with "PK". */
export function hasZipSignature(buffer: ArrayBuffer): boolean {
    const bytes = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
    return bytes[0] === 0x50 && bytes[1] === 0x4b;
}

export function getErrorMessage(reason: unknown): string {
    if (reason instanceof Error && reason.message) {
        return reason.message;
    }

    return typeof reason === "string" && reason ? reason : "Unknown error";
}

function tooLargeMessage(maxBytes: number): string {
    return `The file is larger than the ${Math.round(maxBytes / (1024 * 1024))} MB preview limit.`;
}
