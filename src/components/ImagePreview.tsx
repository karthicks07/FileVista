import { ReactNode, useState } from "react";
import { useElementSize } from "../utils/useElementSize";
import { useZoomScrollAnchor } from "../utils/zoom";
import { printImages } from "../utils/fileActions";
import { usePrintAction, useViewerHost } from "../utils/viewerHost";
import { ViewerError, ViewerStatus } from "./ViewerShell";
import "./ImagePreview.css";

interface ImagePreviewProps {
    url: string;
    fileName: string;
    /** 1 = 100 %. */
    zoom: number;
}

interface NaturalSize {
    width: number;
    height: number;
}

export function ImagePreview({ url, fileName, zoom }: ImagePreviewProps): ReactNode {
    const [bodyRef, bodySize, bodyElement] = useElementSize<HTMLDivElement>();
    // Rotation is shared with the toolbar's rotate button.
    const { rotation, rotate } = useViewerHost();
    const [natural, setNatural] = useState<NaturalSize | null>(null);
    const [error, setError] = useState(false);

    // Keep the same part of the image in view while zooming.
    useZoomScrollAnchor(bodyElement, zoom);
    usePrintAction(natural && !error ? () => printImages([url]) : null);

    const rotateLeft = (): void => rotate(-90);
    const rotateRight = (): void => rotate(90);

    if (error) {
        return (
            <div className="ufv-viewer ufv-image-viewer">
                <div className="ufv-viewer-body">
                    <ViewerError
                        title="Unable to display image"
                        message="The image could not be loaded. Check the file format, file permissions and the Mendix file response."
                    />
                </div>
            </div>
        );
    }

    // SVGs without explicit dimensions report 0 x 0; fall back to the frame size.
    const imageWidth = natural?.width || bodySize.width || 300;
    const imageHeight = natural?.height || bodySize.height || 150;
    const sideways = rotation % 180 !== 0;
    const boxWidth = sideways ? imageHeight : imageWidth;
    const boxHeight = sideways ? imageWidth : imageHeight;

    // 100 % = real size, or shrunk to fit the viewer when the image is larger.
    const fitScale =
        bodySize.width > 0 && bodySize.height > 0
            ? Math.min(1, bodySize.width / boxWidth, bodySize.height / boxHeight)
            : 1;
    const scale = fitScale * zoom;

    return (
        <div className="ufv-viewer ufv-image-viewer">
            <div className="ufv-viewer-bar">
                <div className="ufv-viewer-bar-group">
                    <span className="ufv-viewer-badge">IMAGE</span>
                    <span className="ufv-viewer-label" title={fileName}>
                        {fileName}
                    </span>
                </div>

                <div className="ufv-viewer-bar-group">
                    <button
                        type="button"
                        className="ufv-viewer-button"
                        onClick={rotateLeft}
                        disabled={!natural}
                        title="Rotate left"
                        aria-label="Rotate left"
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M3 4v6h6" />
                            <path d="M3.5 15a9 9 0 1 0 2.1-9.4L3 10" />
                        </svg>
                    </button>

                    <button
                        type="button"
                        className="ufv-viewer-button"
                        onClick={rotateRight}
                        disabled={!natural}
                        title="Rotate right"
                        aria-label="Rotate right"
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M21 4v6h-6" />
                            <path d="M20.5 15a9 9 0 1 1-2.1-9.4L21 10" />
                        </svg>
                    </button>
                </div>
            </div>

            <div
                className="ufv-viewer-body ufv-viewer-body--stage ufv-viewer-body--center ufv-image-body"
                ref={bodyRef}
            >
                {!natural && <ViewerStatus message={`Loading ${fileName}...`} />}

                <div
                    className="ufv-viewer-center-item ufv-image-frame"
                    style={{
                        width: Math.round(boxWidth * scale),
                        height: Math.round(boxHeight * scale),
                        visibility: natural ? "visible" : "hidden"
                    }}
                >
                    <img
                        src={url}
                        alt={fileName}
                        className="ufv-image-content"
                        style={{
                            width: imageWidth * scale,
                            height: imageHeight * scale,
                            transform: `translate(-50%, -50%) rotate(${rotation}deg)`
                        }}
                        onLoad={event => {
                            const image = event.currentTarget;
                            setNatural({ width: image.naturalWidth, height: image.naturalHeight });
                        }}
                        onError={() => setError(true)}
                        draggable={false}
                    />
                </div>
            </div>

            <div className="ufv-viewer-footer">
                <span>{natural?.width ? `${natural.width} × ${natural.height} px` : ""}</span>
                <span>{natural ? `${Math.round(scale * 100)}% of actual size` : ""}</span>
            </div>
        </div>
    );
}
