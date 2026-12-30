"use client";
import { useState } from "react";
import { label } from "../../../i18n/launch";
import { voiceBudget } from "../../../showcase/voice-budget";

export function SoundBudget() {
  const [fields, setFields] = useState(["10", "48", "45", "100", "", ""]);
  const [listeners, rate, minutes, relay, remaining, price] = fields.map(Number);
  const data = fields[3].trim() ? voiceBudget(listeners, rate, minutes, relay) : null;
  const hasLimit = fields[4] !== "" && remaining >= 0;
  return (
    <details style={{ marginBlock: "1rem" }} data-testid="voice-budget">
      <summary style={{ cursor: "pointer", paddingBlock: ".75rem" }}>
        {label(
          "Voice capacity planner",
          "음성 대역폭·비용 계산",
          "音声帯域・費用の試算",
        )}
      </summary>
      <p>
        {label(
          "Example values. Include audio-only listeners. Enter the sample kbps from Voice connection.",
          "예시 값입니다. 청취 전용 관객도 포함하고 음성 연결 상태에서 측정한 kbps를 입력하세요.",
          "例示値です。音声のみの観客を含め、音声接続の実測 kbps を入力してください。",
        )}
      </p>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,11rem),1fr))",
          gap: "1rem",
        }}
      >
        {[
          label("Listeners", "음성 청취자", "リスナー"),
          label("Audio kbps each", "1인당 음성 kbps", "1人あたりの kbps"),
          label("Minutes", "공연 시간(분)", "公演時間(分)"),
          label("Relayed %", "중계 비율 %", "中継比率 %"),
          label("Remaining GB", "남은 중계 GB", "残量 GB"),
          label("USD per GB", "GB당 USD", "USD / GB"),
        ].map((title, i) => (
          <label key={title}>
            {title}
            <input
              type="number"
              min={0}
              max={[10000, 1024, 1440, 100][i]}
              step={i === 0 ? 1 : "any"}
              style={{
                display: "block",
                width: "100%",
                minHeight: 44,
                color: "inherit",
                background: "#14121b",
                border: "1px solid #ffffff45",
                padding: 8,
                borderRadius: 8,
              }}
              value={fields[i]}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setFields((old) => old.map((v, j) => (i === j ? value : v)));
              }}
            />
          </label>
        ))}
      </div>
      <p aria-live="polite">
        {data ? (
          <>
            {label("Artist upload", "공연자 업로드", "出演者の送信")}{" "}
            {data.mbps.toFixed(3)} Mbps · TURN {data.relayGB.toFixed(3)} GB
            {fields[5] && price >= 0 && ` · $${(price * data.relayGB).toFixed(2)}`}
            {hasLimit && remaining < data.relayGB && (
              <strong style={{ color: "#ffad83" }}>
                {" "}
                · {label("Over remaining traffic", "남은 전송량 초과", "残量超過")}
              </strong>
            )}
          </>
        ) : (
          label(
            "Check the values.",
            "입력 범위를 확인하세요.",
            "入力を確認してください。",
          )
        )}
      </p>
      <small>
        {label(
          "One-way audio payload only. Excludes transport overhead, music and provider billing rules.",
          "단방향 음성만 계산합니다. 통신 부가량, 반주와 공급자 과금 규칙은 제외됩니다.",
          "片道の音声のみ。通信ヘッダー、伴奏、事業者の課金条件は含みません。",
        )}
      </small>
    </details>
  );
}
