import type { MigrationInterface, QueryRunner } from 'typeorm';

// Indexes for per-user record lookups and cascade/FK checks that otherwise
// scan whole tables (user deletion during guest cleanup, attempt deletion).
export class AddLeagueLookupIndexes1795996800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_poke_lounge_league_record_user"
      ON "poke_lounge_league_record" ("user_id", "season_id" DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_poke_lounge_league_record_attempt"
      ON "poke_lounge_league_record" ("attempt_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_poke_lounge_league_badge_battle_user"
      ON "poke_lounge_league_badge_battle" ("user_id")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_poke_lounge_league_badge_battle_user"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_poke_lounge_league_record_attempt"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_poke_lounge_league_record_user"`,
    );
  }
}
