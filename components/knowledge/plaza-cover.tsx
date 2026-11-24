"use client";

import { useEffect, useState } from "react";

import { fetchKnowledgePlazaCover } from "@/lib/api";
import { cn } from "@/lib/utils";

export function PlazaCover({
  kbId,
  coverUrl,
  alt,
  className,
}: {
  kbId: number;
  coverUrl?: string | null;
  alt: string;
  className?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!coverUrl) {
      setSrc(null);
      return;
    }
    let alive = true;
    let objectUrl: string | null = null;
    void fetchKnowledgePlazaCover(kbId)
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (alive) setSrc(null);
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [coverUrl, kbId]);

  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={cn("h-full w-full object-cover", className)}
    />
  );
}
