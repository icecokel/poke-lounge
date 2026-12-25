import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePokeLoungeLeagueTutorOffer1796342400000 implements MigrationInterface {
  name = 'CreatePokeLoungeLeagueTutorOffer1796342400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE TABLE "poke_lounge_league_tutor_offer" (
  "id" uuid NOT NULL,
  "run_id" uuid NOT NULL,
  "mon_id" uuid NOT NULL,
  "lesson_number" smallint NOT NULL,
  "species_id" smallint NOT NULL,
  "random" char(64) NOT NULL,
  "general_move_ids" smallint[] NOT NULL,
  "hm_move_id" smallint NULL,
  "learned_move_id" smallint NULL,
  "forgot_move_id" smallint NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "learned_at" timestamptz NULL,
  CONSTRAINT "PK_poke_lounge_league_tutor_offer" PRIMARY KEY ("id"),
  CONSTRAINT "FK_poke_lounge_league_tutor_offer_run" FOREIGN KEY ("run_id") REFERENCES "poke_lounge_league_run" ("id") ON DELETE CASCADE,
  CONSTRAINT "FK_poke_lounge_league_tutor_offer_mon" FOREIGN KEY ("mon_id") REFERENCES "poke_lounge_league_mon" ("id") ON DELETE CASCADE,
  CONSTRAINT "UQ_poke_lounge_league_tutor_offer_draw" UNIQUE ("run_id", "mon_id", "lesson_number"),
  CONSTRAINT "CHK_poke_lounge_league_tutor_offer_number" CHECK ("lesson_number" BETWEEN 1 AND 8),
  CONSTRAINT "CHK_poke_lounge_league_tutor_offer_species" CHECK ("species_id" BETWEEN 1 AND 493),
  CONSTRAINT "CHK_poke_lounge_league_tutor_offer_random" CHECK ("random" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "CHK_poke_lounge_league_tutor_offer_general" CHECK (cardinality("general_move_ids") <= 2),
  CONSTRAINT "CHK_poke_lounge_league_tutor_offer_learned" CHECK (
    ("learned_move_id" IS NULL) = ("learned_at" IS NULL)
    AND ("learned_move_id" IS NOT NULL OR "forgot_move_id" IS NULL)
  )
);
CREATE UNIQUE INDEX "UQ_poke_lounge_league_tutor_offer_lesson"
  ON "poke_lounge_league_tutor_offer" ("run_id", "lesson_number") WHERE "learned_move_id" IS NOT NULL;
CREATE INDEX "IDX_poke_lounge_league_tutor_offer_mon" ON "poke_lounge_league_tutor_offer" ("mon_id");
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "poke_lounge_league_tutor_offer"');
  }
}
