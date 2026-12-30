"use client";
import { useState } from "react";
import { label } from "../../../i18n/launch";
import { CopyScheduleLink } from "../../showcases/live-schedule-view";

export function ArtistInvite({ path }: { path: string }) {
  const [code, setCode] = useState<{ size: number; d: string }>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function generate() {
    if (code || busy) return;
    setBusy(true);
    try {
      const { default: qr } = await import("qrcode-generator");
      const matrix = qr(0, "M");
      matrix.addData(new URL(path, window.location.origin).href);
      matrix.make();
      const n = matrix.getModuleCount();
      let d = "";
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          if (matrix.isDark(i, j)) d += `M${j + 4} ${i + 4}h1v1h-1z`;
      setCode({ size: n + 8, d });
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      style={{ maxWidth: "100%", minWidth: 0 }}
      data-testid="artist-invite"
      onToggle={(e) => {
        if (e.currentTarget.open) void generate();
      }}
    >
      <summary style={{ cursor: "pointer", padding: ".75rem 0" }}>
        {label("Share artist · QR", "아티스트 공유 · QR", "アーティストを共有 · QR")}
      </summary>
      {code && (
        <svg
          data-testid="artist-qr"
          role="img"
          aria-label={label(
            "Artist profile QR code",
            "아티스트 페이지 QR 코드",
            "アーティストページのQRコード",
          )}
          style={{
            width: code.size * 5,
            maxWidth: "100%",
            height: "auto",
            display: "block",
          }}
          shapeRendering="crispEdges"
          viewBox={`0 0 ${code.size} ${code.size}`}
        >
          <title>{label("Artist page", "아티스트 페이지", "アーティストページ")}</title>
          <rect width="100%" height="100%" fill="white" />
          <path d={code.d} fill="black" />
        </svg>
      )}
      {failed && (
        <p role="status">
          {label(
            "QR unavailable. Use the link below.",
            "QR을 불러오지 못했어요. 아래 링크를 사용하세요.",
            "QRを表示できません。リンクを使ってください。",
          )}
        </p>
      )}
      <CopyScheduleLink path={path} />
    </details>
  );
}
