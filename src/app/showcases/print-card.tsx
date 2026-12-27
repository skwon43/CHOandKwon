"use client";
import { useState } from "react";
import { label } from "../../i18n/launch";
import { ServiceButton } from "../service-ui";
import type { PrintInfo } from "./poster";
export function PrintCard({ show }: { show: PrintInfo }) {
  const [state, set] = useState<"ready" | "printing" | "error">("ready");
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
          disabled={state === "printing"}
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
