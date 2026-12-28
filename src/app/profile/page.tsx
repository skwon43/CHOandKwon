import type { Metadata } from "next";
import { authMessages } from "../../i18n/auth-messages";
import { defaultLocale, messages } from "../../i18n/messages";
import styles from "../auth/auth.module.css";
import SiteNavigation from "../site-navigation";
import ProfileManager from "./profile-manager";

const copy = authMessages[defaultLocale];
const brand = messages[defaultLocale];

export const metadata: Metadata = {
  title: `${copy.profile} · ${brand.productName}`,
};

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ setup?: string }>;
}) {
  const { setup } = await searchParams;
  return (
    <div className="service-site">
      <SiteNavigation showSignOut={false} />
      <main id="main-content" tabIndex={-1} className={styles.shell}>
        <h1>{copy.profile}</h1>
        <p className={styles.intro}>{copy.authDescription}</p>
        {setup === "incomplete" && <p role="alert">{copy.profileFailed}</p>}
        <ProfileManager />
      </main>
    </div>
  );
}
