"use client";

import Link from "next/link";
import { authClient } from "../auth/client";
import { authMessages } from "../i18n/auth-messages";
import { libraryMessages } from "../i18n/library-messages";
import { defaultLocale } from "../i18n/messages";

const copy = authMessages[defaultLocale];

export default function AccountNav() {
  const { data, isPending } = authClient.useSession();
  return (
    <div className="header-actions flex-wrap">
      {data?.user && (
        <>
          <Link className="account-link" href="/tracks">
            Tracks
          </Link>
          <Link className="account-link" href="/library" prefetch={false}>
            {libraryMessages[defaultLocale].title}
          </Link>
        </>
      )}
      <Link
        className="account-link"
        href={data?.user ? "/profile" : "/auth?mode=signin"}
      >
        {isPending ? copy.account : data?.user ? copy.profile : copy.signIn}
      </Link>
    </div>
  );
}
