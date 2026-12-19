import Link from "next/link";
import type {
  ComponentProps,
  ComponentPropsWithRef,
  HTMLAttributes,
  ReactNode,
} from "react";
import { defaultLocale } from "../i18n/messages";
import type { ShowcasePerformanceView } from "../showcase/types";
import ArtworkImage from "./artwork-image";

type ButtonTone = "primary" | "secondary" | "quiet";

type ButtonAppearance = { tone?: ButtonTone };

export function ServiceLink({
  tone = "secondary",
  className,
  prefetch = false,
  ...props
}: ButtonAppearance & ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      prefetch={prefetch}
      className={className ? `service-button ${className}` : "service-button"}
      data-tone={tone}
    />
  );
}

export function ServiceButton({
  tone = "secondary",
  className,
  type = "button",
  ...props
}: ButtonAppearance & ComponentPropsWithRef<"button">) {
  return (
    <button
      {...props}
      type={type}
      className={className ? `service-button ${className}` : "service-button"}
      data-tone={tone}
    />
  );
}

export function ServiceCard({
  as: Element = "section",
  className,
  ...props
}: HTMLAttributes<HTMLElement> & { as?: "section" | "article" | "div" }) {
  return (
    <Element
      {...props}
      className={className ? `service-card ${className}` : "service-card"}
    />
  );
}

export function ServiceArtwork({
  name,
  kind = "artist",
  className,
  src,
  loading = "lazy",
  onImageStatus,
}: {
  name: string;
  kind?: "artist" | "track" | "banner";
  className?: string;
  src?: string | null;
  loading?: "lazy" | "eager";
  onImageStatus?: (loaded: boolean) => void;
}) {
  const palette = Array.from(name).reduce(
    (value, char) => (value * 31 + char.charCodeAt(0)) % 5,
    0,
  );
  const initials = name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map(([letter]) => letter)
    .join("")
    .toLocaleUpperCase(defaultLocale);

  return (
    <div
      aria-hidden="true"
      className={className ? `service-artwork ${className}` : "service-artwork"}
      data-kind={kind}
      data-palette={palette}
    >
      {kind !== "banner" && <span>{initials}</span>}
      {src && (
        <ArtworkImage key={src} src={src} loading={loading} onStatus={onImageStatus} />
      )}
    </div>
  );
}

export function PerformanceArtwork({
  performance,
  className,
}: {
  performance: ShowcasePerformanceView;
  className?: string;
}) {
  return (
    <ServiceArtwork
      name={performance.coverUrl ? performance.title : performance.artistName}
      kind={performance.coverUrl ? "track" : "artist"}
      src={performance.coverUrl ?? performance.artistAvatarUrl}
      className={className}
    />
  );
}

export function ServiceStatus({
  tone = "neutral",
  className,
  children,
}: {
  tone?: "live" | "scheduled" | "neutral";
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={className ? `service-status ${className}` : "service-status"}
      data-tone={tone}
    >
      {children}
    </span>
  );
}

export function ServiceNotice({
  tone = "empty",
  className,
  children,
}: {
  tone?: "empty" | "error" | "loading" | "success";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={className ? `service-notice ${className}` : "service-notice"}
      data-tone={tone}
      role={
        tone === "error"
          ? "alert"
          : tone === "loading" || tone === "success"
            ? "status"
            : undefined
      }
    >
      {children}
    </div>
  );
}
