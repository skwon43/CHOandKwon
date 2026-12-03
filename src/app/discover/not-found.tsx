import Link from "next/link";
import { ServiceNotice } from "../service-ui";
import { copy } from "./components";
import styles from "./discovery.module.css";

export default function DiscoveryNotFound() {
  return (
    <>
      <h1 className={styles.heading}>{copy.artistProfile}</h1>
      <ServiceNotice>{copy.artistNotFound}</ServiceNotice>
      <p>
        <Link href="/discover/artists" className={styles.textLink} prefetch={false}>
          {copy.browseArtists}
        </Link>
      </p>
    </>
  );
}
