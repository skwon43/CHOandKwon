import Link from "next/link";
import { copy } from "./components";
import styles from "./discovery.module.css";

export default function DiscoveryNotFound() {
  return (
    <>
      <h1 className={styles.heading}>{copy.artistProfile}</h1>
      <p className={styles.description}>{copy.artistNotFound}</p>
      <p>
        <Link href="/discover/artists" className={styles.textLink} prefetch={false}>
          {copy.browseArtists}
        </Link>
      </p>
    </>
  );
}
