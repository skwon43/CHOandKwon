import { defaultLocale } from "../../i18n/messages";
import { serviceMessages } from "../../i18n/service-messages";
import { ServiceNotice } from "../service-ui";

export default function DiscoveryLoading() {
  return (
    <ServiceNotice tone="loading">
      {serviceMessages[defaultLocale].loading}
    </ServiceNotice>
  );
}
