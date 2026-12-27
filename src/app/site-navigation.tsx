"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, Suspense, useState } from "react";
import { authClient } from "../auth/client";
import { DEFAULT_AUTH_RETURN_TO, getAuthReturnTo } from "../auth/return-to";
import { authMessages } from "../i18n/auth-messages";
import { libraryMessages } from "../i18n/library-messages";
import { defaultLocale, messages } from "../i18n/messages";
import { publicShowcaseMessages } from "../i18n/public-showcase-messages";
import { serviceMessages } from "../i18n/service-messages";
import { usePlaybackAccess } from "./playback/showcase-player";
import { ServiceNotice } from "./service-ui";

import StageRibbon from "./stage-ribbon";

const copy = serviceMessages[defaultLocale];
const authCopy = authMessages[defaultLocale];
const brand = messages[defaultLocale];
const primaryRoutes = [
  { href: "/", label: copy.home },
  { href: "/discover", label: copy.discover },
  { href: "/venue", label: copy.live },
  { href: "/showcases", label: publicShowcaseMessages[defaultLocale].title },
];
const accountRoutes = [
  { href: "/library", label: libraryMessages[defaultLocale].title },
  { href: "/tracks", label: copy.studio },
  { href: "/profile", label: authCopy.profile },
];

function SignInLink({ location }: { location: string }) {
  const returnTo = getAuthReturnTo(location);
  const signInHref =
    returnTo === DEFAULT_AUTH_RETURN_TO
      ? "/auth?mode=signin"
      : `/auth?${new URLSearchParams({ returnTo })}`;
  return (
    <Link className="service-nav-link" href={signInHref} prefetch={false}>
      {authCopy.signIn}
    </Link>
  );
}

function GuestSignInLink({ pathname }: { pathname: string }) {
  const query = useSearchParams().toString();
  return <SignInLink location={query ? `${pathname}?${query}` : pathname} />;
}

export default function SiteNavigation({
  showSignOut = true,
  children,
}: {
  showSignOut?: boolean;
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const session = authClient.useSession();
  const { resetForAuth } = usePlaybackAccess();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);

  async function signOut() {
    setSigningOut(true);
    setSignOutFailed(false);
    resetForAuth();
    try {
      const result = await authClient.signOut();
      if (!result.error) {
        window.location.assign("/");
        return;
      }
    } catch {
      // Show the same retry state for network and server errors.
    }
    setSignOutFailed(true);
    setSigningOut(false);
  }

  function navLink({ href, label }: { href: string; label: string }) {
    const current =
      pathname === href
        ? "page"
        : pathname.startsWith(`${href}/`)
          ? "location"
          : undefined;
    return (
      <Link
        key={href}
        className="service-nav-link"
        data-destination={href === "/venue" ? "venue" : undefined}
        href={href}
        aria-current={current}
        prefetch={false}
      >
        {label}
      </Link>
    );
  }

  return (
    <header className="service-header">
      {pathname !== "/" && pathname !== "/venue" && <StageRibbon />}
      <a className="service-skip-link" href="#main-content">
        {copy.skipToContent}
      </a>
      <div className="service-header-inner">
        <Link className="service-brand" href="/">
          <span className="wordmark-mark" aria-hidden="true" />
          {brand.productName}
        </Link>
        <nav className="service-nav" aria-label={copy.primaryNavigation}>
          <div className="service-nav-group service-nav-primary">
            {primaryRoutes.map(navLink)}
          </div>
          <div className="service-nav-group service-nav-account">
            {session.data?.user ? (
              <>
                {accountRoutes.map(navLink)}
                {showSignOut && (
                  <button
                    className="service-nav-link"
                    type="button"
                    disabled={signingOut}
                    onClick={signOut}
                  >
                    {authCopy.signOut}
                  </button>
                )}
              </>
            ) : session.isPending ? (
              <span className="sr-only" role="status">
                {copy.loading}
              </span>
            ) : (
              <Suspense fallback={<SignInLink location={pathname} />}>
                <GuestSignInLink pathname={pathname} />
              </Suspense>
            )}
            {children}
          </div>
        </nav>
        {signOutFailed && (
          <ServiceNotice className="service-header-error" tone="error">
            {copy.signOutFailed}
          </ServiceNotice>
        )}
      </div>
    </header>
  );
}
