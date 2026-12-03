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

export default function ProfilePage() {
  return (
    <div className="service-site">
      <SiteNavigation showSignOut={false} />
      <main id="main-content" tabIndex={-1} className={styles.shell}>
        <h1>{copy.profile}</h1>
        <p className={styles.intro}>{copy.authDescription}</p>
        <ProfileManager />
      </main>
    </div>
  );
}
