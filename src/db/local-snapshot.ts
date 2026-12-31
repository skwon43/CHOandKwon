import { promisify } from "node:util";
import { constants, gzip } from "node:zlib";
import type { PGlite } from "@electric-sql/pglite";

const compress = promisify(gzip);

// dumpDataDir holds PGlite's query lock. Release it as soon as the consistent
// archive is captured. Only the gzipped copy is passed to the disk writer.
export async function localSnapshot(pglite: Pick<PGlite, "dumpDataDir">) {
  const archive = await pglite.dumpDataDir("none");
  return compress(Buffer.from(await archive.arrayBuffer()), {
    level: constants.Z_BEST_SPEED,
  });
}
