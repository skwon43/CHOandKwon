import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";
import { localSnapshot } from "../src/db/local-snapshot";

it("opens a local snapshot with the existing gzip loader and preserves the captured revision", async () => {
  const source = new PGlite();
  let restored: PGlite | undefined;
  try {
    await source.exec(
      "create table checkpoint_sample(id integer primary key); insert into checkpoint_sample values (37)",
    );
    const bytes = await localSnapshot(source);
    expect(Array.from(bytes.subarray(0, 2))).toEqual([31, 139]);
    await source.exec("insert into checkpoint_sample values (38)");
    await source.close();
    restored = new PGlite({ loadDataDir: new Blob([new Uint8Array(bytes)]) });
    expect((await restored.query("select id from checkpoint_sample")).rows).toEqual([
      { id: 37 },
    ]);
  } finally {
    if (!source.closed) await source.close();
    await restored?.close();
  }
}, 90_000);
