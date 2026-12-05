import { configDefaults, defineConfig } from "vitest/config";

const pgliteTests = [
  "tests/discovery.test.ts",
  "tests/engagement.test.ts",
  "tests/media-migration.test.mjs",
  "tests/migrations.test.mjs",
  "tests/performance-history-migration.test.mjs",
  "tests/performance-history.test.ts",
  "tests/performance-reservation-migration.test.mjs",
  "tests/showcase-operator-cli.test.mjs",
  "tests/showcase-operations.test.ts",
  "tests/showcase-reservations.test.ts",
  "tests/showcase-schedule-and-history.test.ts",
  "tests/showcase-schedule.test.ts",
  "tests/world-chat.test.ts",
  "tests/world-moderation.test.ts",
  "tests/world-social.test.ts",
];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["tests/**/*.test.{ts,mjs}"],
          exclude: [...configDefaults.exclude, ...pgliteTests],
        },
      },
      {
        test: {
          name: "pglite",
          include: pgliteTests,
          // Cold WASM databases compete for CPU when their workers initialize together.
          sequence: { groupOrder: 1 },
          fileParallelism: false,
        },
      },
    ],
  },
});
