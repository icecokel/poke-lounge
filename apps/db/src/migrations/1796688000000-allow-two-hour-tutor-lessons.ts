import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A lesson is now numbered by its two-hour window instead of by badge (1-8). */
export class AllowTwoHourTutorLessons1796688000000 implements MigrationInterface {
  name = 'AllowTwoHourTutorLessons1796688000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
ALTER TABLE "poke_lounge_league_tutor_offer"
  DROP CONSTRAINT "CHK_poke_lounge_league_tutor_offer_number",
  ALTER COLUMN "lesson_number" TYPE integer,
  ADD CONSTRAINT "CHK_poke_lounge_league_tutor_offer_number" CHECK ("lesson_number" >= 1);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DELETE FROM "poke_lounge_league_tutor_offer" WHERE "lesson_number" > 8;
ALTER TABLE "poke_lounge_league_tutor_offer"
  DROP CONSTRAINT "CHK_poke_lounge_league_tutor_offer_number",
  ALTER COLUMN "lesson_number" TYPE smallint,
  ADD CONSTRAINT "CHK_poke_lounge_league_tutor_offer_number" CHECK ("lesson_number" BETWEEN 1 AND 8);
    `);
  }
}
