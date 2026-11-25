import { ChangeEvent, ReactNode, useId, useRef, useState } from "react";
import { ViewerError, ViewerStatus } from "./ViewerShell";
import "./MediaPreview.css";

interface MediaPreviewProps {
    url: string;
    fileName: string;
    mediaType: "video" | "audio";
}

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function MediaPreview({ url, fileName, mediaType }: MediaPreviewProps): ReactNode {
    const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
    const speedId = useId();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [playbackRate, setPlaybackRate] = useState(1);

    const isVideo = mediaType === "video";

    const handlePlaybackRateChange = (event: ChangeEvent<HTMLSelectElement>): void => {
        const rate = Number(event.target.value);
        setPlaybackRate(rate);

        if (mediaRef.current) {
            mediaRef.current.playbackRate = rate;
        }
    };

    const handleLoaded = (): void => {
        setLoading(false);
        setError(false);

        // A reload resets the element's rate; keep the selected one.
        if (mediaRef.current) {
            mediaRef.current.playbackRate = playbackRate;
        }
    };

    const handleError = (): void => {
        setLoading(false);
        setError(true);
    };

    if (error) {
        return (
            <div className="ufv-viewer ufv-media-viewer">
                <div className="ufv-viewer-body">
                    <ViewerError
                        title={`Unable to play ${mediaType}`}
                        message={`${fileName} could not be played. Check the file format, the server response and browser codec support.`}
                    />
                </div>
            </div>
        );
    }

    return (
        <div className={`ufv-viewer ufv-media-viewer ufv-${mediaType}-viewer`}>
            <div className="ufv-viewer-bar">
                <div className="ufv-viewer-bar-group">
                    <span className="ufv-viewer-badge">{isVideo ? "VIDEO" : "AUDIO"}</span>
                    <span className="ufv-viewer-label" title={fileName}>
                        {fileName}
                    </span>
                </div>

                <div className="ufv-viewer-bar-group">
                    <label className="ufv-viewer-label" htmlFor={speedId}>
                        Speed
                    </label>

                    <select
                        id={speedId}
                        className="ufv-media-speed"
                        value={playbackRate}
                        onChange={handlePlaybackRateChange}
                    >
                        {PLAYBACK_RATES.map(rate => (
                            <option key={rate} value={rate}>
                                {rate}x
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            <div className={`ufv-viewer-body ufv-media-body ufv-media-body--${mediaType}`}>
                {loading && <ViewerStatus message={`Loading ${mediaType}...`} />}

                {isVideo ? (
                    <video
                        ref={mediaRef}
                        className="ufv-video-element"
                        src={url}
                        controls
                        playsInline
                        preload="metadata"
                        onLoadedMetadata={handleLoaded}
                        onError={handleError}
                    >
                        Your browser does not support video playback.
                    </video>
                ) : (
                    <div className="ufv-audio-player">
                        <div className="ufv-audio-icon" aria-hidden="true">
                            ♫
                        </div>

                        <div className="ufv-audio-information">
                            <h3 title={fileName}>{fileName}</h3>
                            <p>Audio playback</p>
                        </div>

                        <audio
                            ref={mediaRef}
                            className="ufv-audio-element"
                            src={url}
                            controls
                            preload="metadata"
                            onLoadedMetadata={handleLoaded}
                            onError={handleError}
                        >
                            Your browser does not support audio playback.
                        </audio>
                    </div>
                )}
            </div>
        </div>
    );
}
