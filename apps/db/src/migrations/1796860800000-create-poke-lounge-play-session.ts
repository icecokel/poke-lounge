import type { MigrationInterface, QueryRunner } from 'typeorm';

/** One row per browser tab session: play time, screens visited, last screen and device. */
export class CreatePokeLoungePlaySession1796860800000 implements MigrationInterface {
  name = 'CreatePokeLoungePlaySession1796860800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE TABLE "poke_lounge_play_session" (
  "id" uuid NOT NULL,
  "visitor_hash" char(64) NOT NULL,
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "last_seen_at" timestamptz NOT NULL DEFAULT now(),
  "active_ms" integer NOT NULL,
  "entry_screen" varchar(48) NOT NULL,
  "last_screen" varchar(48) NOT NULL,
  "screens" jsonb NOT NULL,
  "browser" varchar(16) NOT NULL,
  "os" varchar(16) NOT NULL,
  "device" varchar(8) NOT NULL,
  "locale" varchar(8),
  CONSTRAINT "PK_poke_lounge_play_session" PRIMARY KEY ("id"),
  CONSTRAINT "CHK_poke_lounge_play_session_hash" CHECK ("visitor_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "CHK_poke_lounge_play_session_active" CHECK ("active_ms" >= 0)
);
CREATE INDEX "IDX_poke_lounge_play_session_started" ON "poke_lounge_play_session" ("started_at");
CREATE INDEX "IDX_poke_lounge_play_session_visitor" ON "poke_lounge_play_session" ("visitor_hash", "started_at");
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "poke_lounge_play_session"`);
  }
}
