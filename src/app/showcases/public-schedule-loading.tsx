import { defaultLocale } from "../../i18n/messages";
import { serviceMessages } from "../../i18n/service-messages";
import DiscoveryShell from "../discover/discovery-shell";
import { ServiceNotice } from "../service-ui";

export default function PublicScheduleLoading() {
  return (
    <DiscoveryShell>
      <ServiceNotice tone="loading">
        {serviceMessages[defaultLocale].loading}
      </ServiceNotice>
    </DiscoveryShell>
  );
}
