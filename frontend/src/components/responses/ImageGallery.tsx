"use client";

import React, { useState } from "react";
import { ImageOff } from "lucide-react";
import { sanitizeSafeHttpUrl } from "@/lib/richResponse";

export interface ImageItem {
  url: string;
  alt: string;
  caption?: string | null;
  attribution?: string | null;
}

export function ImageCard({ image }: { image: ImageItem }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const safeUrl = sanitizeSafeHttpUrl(image.url);

  if (!safeUrl || failed) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-border bg-elevated p-3 text-xs text-secondary">
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Image unavailable ({image.alt})</span>
      </div>
    );
  }

  return (
    <figure className="overflow-hidden rounded-md border border-border bg-elevated">
      {!loaded && <div className="h-48 w-full animate-pulse bg-surface" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={safeUrl}
        alt={image.alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`max-h-80 w-full object-contain bg-surface ${loaded ? "block" : "hidden"}`}
      />
      {(image.caption || image.attribution) && (
        <figcaption className="border-t border-border px-3 py-2 text-xs text-secondary">
          {image.caption && <span className="text-foreground">{image.caption}</span>}
          {image.attribution && (
            <span className="ml-2 text-secondary">· Source: {image.attribution}</span>
          )}
        </figcaption>
      )}
    </figure>
  );
}

export function ImageGallery({ images }: { images: ImageItem[] }) {
  if (!images.length) return null;
  return (
    <div className="my-4 grid gap-4 md:grid-cols-2">
      {images.map((img, i) => (
        <ImageCard key={`${img.url}-${i}`} image={img} />
      ))}
    </div>
  );
}
