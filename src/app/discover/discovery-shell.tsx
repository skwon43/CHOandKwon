import type { ReactNode } from "react";
import SiteNavigation from "../site-navigation";
import styles from "./discovery.module.css";

export default function DiscoveryShell({ children }: { children: ReactNode }) {
  return (
    <div className="service-site">
      <SiteNavigation />
      <main id="main-content" className={`content-width ${styles.main}`} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
