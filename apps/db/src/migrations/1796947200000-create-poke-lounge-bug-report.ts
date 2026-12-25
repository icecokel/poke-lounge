import type { MigrationInterface, QueryRunner } from 'typeorm';

/** What a player wrote from an error screen, with the state the browser was in. */
export class CreatePokeLoungeBugReport1796947200000 implements MigrationInterface {
  name = 'CreatePokeLoungeBugReport1796947200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE TABLE "poke_lounge_bug_report" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "message" varchar(1000) NOT NULL,
  "source" varchar(32) NOT NULL,
  "user_code" varchar(16),
  "error_text" varchar(300),
  "visitor_hash" char(64),
  "release" char(40),
  "browser" varchar(16) NOT NULL,
  "os" varchar(16) NOT NULL,
  "device" varchar(8) NOT NULL,
  "locale" varchar(8),
  "context" jsonb NOT NULL,
  CONSTRAINT "PK_poke_lounge_bug_report" PRIMARY KEY ("id"),
  CONSTRAINT "CHK_poke_lounge_bug_report_hash" CHECK ("visitor_hash" IS NULL OR "visitor_hash" ~ '^[0-9a-f]{64}$')
);
CREATE INDEX "IDX_poke_lounge_bug_report_created" ON "poke_lounge_bug_report" ("created_at");
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "poke_lounge_bug_report"`);
  }
}
