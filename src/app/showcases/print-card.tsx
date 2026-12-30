"use client";
import { useEffect, useRef, useState } from "react";
import { label } from "../../i18n/launch";
import { ServiceButton } from "../service-ui";
import type { PrintInfo } from "./poster";
export function PrintCard({ show }: { show: PrintInfo }) {
  const [state, set] = useState<"ready" | "printing" | "error">("ready");
  const canExport = !!show.stats;
  const [supported, enable] = useState(false);
  const [recording, record] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    enable(
      Boolean(
        canExport &&
          typeof MediaRecorder !== "undefined" &&
          typeof HTMLCanvasElement.prototype.captureStream === "function",
      ),
    );
    return () => active.current?.abort();
  }, [canExport]);
  async function reel() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    set("ready");
    record(true);
    try {
      const { exportReel } = await import("./encore-film");
      await exportReel(show, controller.signal);
    } catch {
      if (!controller.signal.aborted) set("error");
    } finally {
      active.current = null;
      record(false);
    }
  }
  async function run(tall: boolean) {
    set("printing");
    try {
      const { poster } = await import("./poster");
      await poster(show, tall);
      set("ready");
    } catch {
      set("error");
    }
  }
  return (
    <>
      {[true, false].map((tall) => (
        <ServiceButton
          key={String(tall)}
          data-testid={tall ? "poster-story" : "poster-feed"}
          disabled={state === "printing" || recording}
          onClick={() => void run(tall)}
        >
          {state === "printing"
            ? "…"
            : show.stats
              ? label("Result", "결과 카드", "結果")
              : label("Poster", "포스터", "ポスター")}{" "}
          {tall ? "9:16" : "4:5"}
        </ServiceButton>
      ))}
      {supported && (
        <ServiceButton
          data-testid="recap-motion"
          disabled={state === "printing"}
          onClick={() => (recording ? active.current?.abort() : void reel())}
        >
          {recording
            ? label("Cancel export", "내보내기 취소", "書き出しを中止")
            : label(
                "Silent motion card · 10s",
                "무음 모션 카드 · 10초",
                "無音の動画カード · 10秒",
              )}
        </ServiceButton>
      )}
      {recording && (
        <small role="status">
          {label(
            "Keep this tab open for 10 seconds.",
            "10초간 이 탭을 열어 두세요.",
            "10秒間このタブを開いたままにしてください。",
          )}
        </small>
      )}
      {state === "error" && (
        <span role="alert">
          {label(
            "Could not export. Try again.",
            "이미지 저장 실패. 다시 시도해 주세요.",
            "画像を保存できませんでした。",
          )}
        </span>
      )}
    </>
  );
}
