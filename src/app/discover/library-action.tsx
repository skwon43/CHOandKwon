"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale } from "../../i18n/messages";
import { ServiceButton, ServiceNotice } from "../service-ui";

const copy = libraryMessages[defaultLocale];
export type LibraryActionKind = "follow" | "save";

export function LibraryAction({
  kind,
  publicId,
  selected,
  signInHref,
  prominent,
  onSelectedChange,
}: {
  kind: LibraryActionKind;
  publicId: string;
  selected: boolean;
  signInHref: string;
  prominent: boolean;
  onSelectedChange?: (selected: boolean) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const collection = kind === "follow" ? "follows" : "saved-tracks";
  const label =
    kind === "follow"
      ? selected
        ? copy.unfollowArtist
        : copy.followArtist
      : selected
        ? copy.removeTrack
        : copy.saveTrack;

  function change() {
    setError("");
    startTransition(async () => {
      try {
        const response = await fetch(
          `/api/engagement/${collection}/${encodeURIComponent(publicId)}`,
          { method: selected ? "DELETE" : "PUT" },
        );
        if (response.status === 401) {
          window.location.assign(signInHref);
        } else if (!response.ok) {
          setError(
            response.status === 404 ? copy.targetUnavailable : copy.actionFailed,
          );
        } else if (onSelectedChange) {
          onSelectedChange(!selected);
        } else {
          router.refresh();
        }
      } catch {
        setError(copy.actionFailed);
      }
    });
  }

  return (
    <>
      <ServiceButton
        disabled={pending}
        onClick={change}
        tone={prominent && !selected ? "primary" : "secondary"}
      >
        {label}
      </ServiceButton>
      {error && (
        <ServiceNotice className="mt-2" tone="error">
          {error}
        </ServiceNotice>
      )}
    </>
  );
}
