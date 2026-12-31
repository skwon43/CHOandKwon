import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { checkOpening } from "../scripts/check-opening.mjs";

it("flags uncovered shifts and cleanup gaps without logging private content", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table showcase_operators(granted_at timestamptz, expires_at timestamptz);
      create table showcase_content_operators(granted_at timestamptz, expires_at timestamptz);
      create table world_venue_reports(status text,details text);
      create table world_chat_messages(sent_at timestamptz, body text);
      create table venue_retention_status(trigger_kind text, completed_at timestamptz,batch_limit_reached boolean);
      insert into showcase_operators values(now()+interval '3 hours',null);
      insert into showcase_content_operators values(now()+interval '1 minute',null),(now()-interval '2 days',now()-interval '1 day');
      insert into world_venue_reports values('received','private'),('reviewing','private'),('resolved','private');
      insert into world_chat_messages values(now()-interval '49 hours','private');
      insert into venue_retention_status values('manual',now(),false),('scheduled',now()-interval '27 hours',false);
    `);
    async function check() {
      const errors = [];
      const output = [];
      const pass = (label, detail) => output.push([label, detail]);
      await db.transaction(async (transaction) => {
        await transaction.exec("SET TRANSACTION READ ONLY");
        await checkOpening(transaction, pass, (label, detail) => {
          errors.push(label);
          pass(label, detail);
        });
      });
      expect(JSON.stringify(output)).not.toContain("private");
      expect(output.find(([label]) => label === "report access")[1]).toContain(
        "1 waiting, 1 under review",
      );
      return errors;
    }
    expect(await check()).toEqual([
      "stage access",
      "report access",
      "scheduled cleanup",
      "public chat",
    ]);
    await db.exec(`
      insert into showcase_operators values(now(),null);
      insert into showcase_content_operators values(now(),now()+interval '20 minutes');
      update venue_retention_status set completed_at=now(),batch_limit_reached=true where trigger_kind='scheduled';
      update world_chat_messages set sent_at=now()-interval '25 hours';
    `);
    expect(await check()).toEqual(["report access", "scheduled cleanup"]);
    await db.exec(`
      insert into showcase_content_operators values(now(),null);
      update venue_retention_status set batch_limit_reached=false;
    `);
    expect(await check()).toEqual([]);
  } finally {
    await db.close();
  }
});
