import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { NoteBanner, NoteBannerCrop } from "@kos/domain";

interface FrameMetrics {
  width: number;
  height: number;
  panX: number;
  panY: number;
}

const DEFAULT_CROP: NoteBannerCrop = { x: 50, y: 50, zoom: 1 };

/**
 * Computes the exact Fill dimensions and the maximum safe pan in both axes.
 * The source image is rendered at its natural aspect ratio, scaled until the
 * frame is covered, then panned inside the clipped frame.
 */
export function getBannerFrameMetrics(
  frameWidth: number,
  frameHeight: number,
  imageWidth: number,
  imageHeight: number,
  zoom: number,
): FrameMetrics {
  if (
    frameWidth <= 0 ||
    frameHeight <= 0 ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return { width: frameWidth, height: frameHeight, panX: 0, panY: 0 };
  }

  const fillScale = Math.max(frameWidth / imageWidth, frameHeight / imageHeight);
  const width = imageWidth * fillScale;
  const height = imageHeight * fillScale;

  return {
    width,
    height,
    panX: Math.max(0, (width * zoom - frameWidth) / 2),
    panY: Math.max(0, (height * zoom - frameHeight) / 2),
  };
}

export function getBannerFrameImageStyle(
  crop: NoteBannerCrop,
  frameWidth: number,
  frameHeight: number,
  imageWidth: number,
  imageHeight: number,
): CSSProperties {
  const metrics = getBannerFrameMetrics(
    frameWidth,
    frameHeight,
    imageWidth,
    imageHeight,
    crop.zoom,
  );
  const offsetX = ((50 - crop.x) / 50) * metrics.panX;
  const offsetY = ((50 - crop.y) / 50) * metrics.panY;

  return {
    position: "absolute",
    left: `calc(50% + ${offsetX}px)`,
    top: `calc(50% + ${offsetY}px)`,
    width: `${metrics.width}px`,
    height: `${metrics.height}px`,
    maxWidth: "none",
    maxHeight: "none",
    transform: `translate(-50%, -50%) scale(${crop.zoom})`,
    transformOrigin: "center center",
  };
}

interface BannerFrameImageProps {
  banner: NoteBanner;
}

/**
 * Shared image renderer used by both the live banner and its reposition frame,
 * ensuring the on-canvas preview and the saved result use identical geometry.
 */
export function BannerFrameImage({ banner }: BannerFrameImageProps) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const crop = banner.crop ?? DEFAULT_CROP;

  useEffect(() => {
    const frame = imageRef.current?.parentElement;
    if (!frame) return;

    const measure = () => {
      const rect = frame.getBoundingClientRect();
      setFrameSize({ width: rect.width, height: rect.height });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const style = getBannerFrameImageStyle(
    crop,
    frameSize.width,
    frameSize.height,
    imageSize.width,
    imageSize.height,
  );

  return (
    <img
      ref={imageRef}
      className="banner-frame-image"
      src={banner.src}
      alt={banner.alt}
      draggable={false}
      onLoad={(event) => {
        const image = event.currentTarget;
        setImageSize({ width: image.naturalWidth, height: image.naturalHeight });
        const frame = image.parentElement;
        if (frame) {
          const rect = frame.getBoundingClientRect();
          setFrameSize({ width: rect.width, height: rect.height });
        }
      }}
      style={style}
    />
  );
}
