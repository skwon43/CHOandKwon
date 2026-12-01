"use client";

import Link from "next/link";
import { authClient } from "../auth/client";
import { authMessages } from "../i18n/auth-messages";
import { defaultLocale } from "../i18n/messages";

const copy = authMessages[defaultLocale];

export default function AccountNav() {
  const { data, isPending } = authClient.useSession();
  return (
    <div className="header-actions">
      {data?.user && (
        <Link className="account-link" href="/tracks">
          Tracks
        </Link>
      )}
      <Link className="account-link" href={data?.user ? "/profile" : "/auth"}>
        {isPending ? copy.account : data?.user ? copy.profile : copy.signIn}
      </Link>
    </div>
  );
}
