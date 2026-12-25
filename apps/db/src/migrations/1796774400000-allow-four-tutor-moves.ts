import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The tutor offers four machine or tutor moves a window instead of two. */
export class AllowFourTutorMoves1796774400000 implements MigrationInterface {
  name = 'AllowFourTutorMoves1796774400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
ALTER TABLE "poke_lounge_league_tutor_offer"
  DROP CONSTRAINT "CHK_poke_lounge_league_tutor_offer_general",
  ADD CONSTRAINT "CHK_poke_lounge_league_tutor_offer_general" CHECK (cardinality("general_move_ids") <= 4);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DELETE FROM "poke_lounge_league_tutor_offer" WHERE cardinality("general_move_ids") > 2;
ALTER TABLE "poke_lounge_league_tutor_offer"
  DROP CONSTRAINT "CHK_poke_lounge_league_tutor_offer_general",
  ADD CONSTRAINT "CHK_poke_lounge_league_tutor_offer_general" CHECK (cardinality("general_move_ids") <= 2);
    `);
  }
}
