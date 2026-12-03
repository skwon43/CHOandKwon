import { defaultLocale } from "../../i18n/messages";
import { publicShowcaseMessages } from "../../i18n/public-showcase-messages";
import DiscoveryShell from "../discover/discovery-shell";
import { ServiceLink, ServiceNotice } from "../service-ui";
import styles from "./public-schedule.module.css";
import sectionStyles from "./schedule.module.css";

const copy = publicShowcaseMessages[defaultLocale];

export default function ShowcaseNotFound() {
  return (
    <DiscoveryShell>
      <div className={styles.stack}>
        <div className={sectionStyles.heading}>
          <h1>{copy.title}</h1>
        </div>
        <ServiceNotice>{copy.eventNotFound}</ServiceNotice>
        <div className={sectionStyles.controls}>
          <ServiceLink href="/showcases">{copy.backToSchedule}</ServiceLink>
        </div>
      </div>
    </DiscoveryShell>
  );
}
