import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * League 도감: species each account has seen and caught. Cumulative per account and independent
 * of seasons, so it references only the user and survives the pre-season league TRUNCATE.
 * The backfill reads what the league tables already hold and is safe to run again.
 */
export class CreatePokeLoungeLeagueDex1797033600000 implements MigrationInterface {
  name = 'CreatePokeLoungeLeagueDex1797033600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE TABLE "poke_lounge_league_dex" (
  "user_id" uuid NOT NULL,
  "species_id" smallint NOT NULL,
  "seen_at" timestamptz NOT NULL,
  "caught_at" timestamptz NULL,
  "seen_source" varchar(16) NOT NULL,
  "caught_source" varchar(16) NULL,
  CONSTRAINT "PK_poke_lounge_league_dex" PRIMARY KEY ("user_id", "species_id"),
  CONSTRAINT "FK_poke_lounge_league_dex_user" FOREIGN KEY ("user_id") REFERENCES "poke_lounge_user" ("id") ON DELETE CASCADE,
  CONSTRAINT "CHK_poke_lounge_league_dex_species" CHECK ("species_id" BETWEEN 1 AND 493),
  CONSTRAINT "CHK_poke_lounge_league_dex_seen_source" CHECK ("seen_source" IN ('wild', 'badge', 'attempt', 'starter', 'capture', 'party', 'backfill')),
  CONSTRAINT "CHK_poke_lounge_league_dex_caught" CHECK (
    ("caught_at" IS NULL AND "caught_source" IS NULL)
    OR ("caught_at" IS NOT NULL AND "caught_at" >= "seen_at" AND "caught_source" IS NOT NULL
      AND "caught_source" IN ('wild', 'badge', 'attempt', 'starter', 'capture', 'party', 'backfill'))
  )
)
    `);
    await queryRunner.query(`
WITH "src" ("user_id", "species", "at", "caught") AS (
  SELECT r."user_id", to_jsonb(m."species_id"), m."minted_at", true
  FROM "poke_lounge_league_mon" m JOIN "poke_lounge_league_run" r ON r."id" = m."run_id"
  UNION ALL
  SELECT r."user_id", to_jsonb(r."starter_species_id"), r."created_at", true
  FROM "poke_lounge_league_run" r
  UNION ALL
  SELECT r."user_id", e.value -> 'speciesId',
    CASE WHEN jsonb_typeof(e.value -> 'atMs') = 'number' AND (e.value ->> 'atMs')::numeric BETWEEN 0 AND 32503680000000
      THEN to_timestamp((e.value ->> 'atMs')::numeric / 1000) ELSE r."updated_at" END, true
  FROM "poke_lounge_league_run" r
  CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(r."checkpoint" -> 'mons') = 'object' THEN r."checkpoint" -> 'mons' ELSE '{}'::jsonb END) e
  UNION ALL
  SELECT b."user_id", e.value -> 'speciesId', b."created_at", true
  FROM "poke_lounge_league_badge_battle" b
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b."claim" -> 'members') = 'array' THEN b."claim" -> 'members' ELSE '[]'::jsonb END) e
  UNION ALL
  SELECT b."user_id", e.value -> 'speciesId', b."created_at", false
  FROM "poke_lounge_league_badge_battle" b
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b."npc_party" -> 'members') = 'array' THEN b."npc_party" -> 'members' ELSE '[]'::jsonb END) e
  UNION ALL
  SELECT a."user_id", e.value -> 'speciesId', a."entered_at", true
  FROM "poke_lounge_league_attempt" a
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(a."composition" -> 'members') = 'array' THEN a."composition" -> 'members' ELSE '[]'::jsonb END) e
  UNION ALL
  -- Opponent N was shown once match N started: the first at entry, later ones after a win.
  SELECT a."user_id", e.value -> 'speciesId', COALESCE(prev."judged_at", a."entered_at"), false
  FROM "poke_lounge_league_attempt" a
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(a."opponents") = 'array' THEN a."opponents" ELSE '[]'::jsonb END) WITH ORDINALITY o(opponent, n)
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.opponent -> 'party' -> 'members') = 'array' THEN o.opponent -> 'party' -> 'members' ELSE '[]'::jsonb END) e
  LEFT JOIN "poke_lounge_league_match" prev ON prev."attempt_id" = a."id" AND prev."match_index" = o.n - 2
  WHERE o.n - 1 <= LEAST(a."current_match", 4)
), "valid" AS (
  SELECT "user_id", ("species" #>> '{}')::smallint AS "species_id", "at", "caught"
  FROM "src"
  WHERE jsonb_typeof("species") = 'number' AND ("species" #>> '{}') ~ '^[0-9]{1,3}$'
    AND ("species" #>> '{}')::int BETWEEN 1 AND 493
)
INSERT INTO "poke_lounge_league_dex" AS d ("user_id", "species_id", "seen_at", "seen_source", "caught_at", "caught_source")
SELECT "user_id", "species_id", min("at"), 'backfill',
  min("at") FILTER (WHERE "caught"), CASE WHEN bool_or("caught") THEN 'backfill' END
FROM "valid"
GROUP BY "user_id", "species_id"
ON CONFLICT ("user_id", "species_id") DO UPDATE SET
  "seen_at" = LEAST(d."seen_at", EXCLUDED."seen_at"),
  "caught_at" = CASE
    WHEN d."caught_at" IS NULL THEN EXCLUDED."caught_at"
    WHEN EXCLUDED."caught_at" IS NULL THEN d."caught_at"
    ELSE LEAST(d."caught_at", EXCLUDED."caught_at") END,
  "caught_source" = COALESCE(d."caught_source", EXCLUDED."caught_source")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "poke_lounge_league_dex"`);
  }
}
