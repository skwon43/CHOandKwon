import Link from "next/link";
import type {
  ButtonHTMLAttributes,
  ComponentProps,
  HTMLAttributes,
  ReactNode,
} from "react";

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
}: ButtonAppearance & ButtonHTMLAttributes<HTMLButtonElement>) {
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
  tone?: "empty" | "error" | "loading";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={className ? `service-notice ${className}` : "service-notice"}
      data-tone={tone}
      role={tone === "error" ? "alert" : tone === "loading" ? "status" : undefined}
    >
      {children}
    </div>
  );
}
