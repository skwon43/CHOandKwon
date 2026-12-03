"use client";

import Image from "next/image";
import { useState } from "react";

export default function ArtworkImage({
  src,
  loading,
  onStatus,
}: {
  src: string;
  loading: "lazy" | "eager";
  onStatus?: (loaded: boolean) => void;
}) {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  if (status === "failed") return null;

  return (
    <Image
      src={src}
      alt=""
      fill
      unoptimized
      loading={loading}
      className="service-artwork-image"
      data-artwork-state={status}
      onLoad={() => {
        setStatus("ready");
        onStatus?.(true);
      }}
      onError={() => {
        setStatus("failed");
        onStatus?.(false);
      }}
    />
  );
}
