use super::{active, badge_start_error, judge_random, mons, one, open, run, season};
use crate::league::{
    League,
    error::{LeagueError, Result},
    growth::TutorOfferClaim,
    test_mode, views,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio_postgres::{GenericClient, Transaction};
use uuid::Uuid;

async fn lock_tutor_run(tx: &Transaction<'_>, id: Uuid, user: Uuid, lock: &str) -> Result<Value> {
    let initial = run(tx, id, user, "").await?;
    let s = season(
        tx,
        views::integer(&initial["season_id"])? as i32,
        "FOR SHARE",
    )
    .await?;
    let r = run(tx, id, user, lock).await?;
    active(&r)?;
    open(&s)?;
    Ok(r)
}

/// The offered moves change, and one more lesson opens, at the same moment for everyone.
const WINDOW_MS: i64 = 2 * 60 * 60 * 1000;

/// The current window and the time left in it.
fn window(r: &Value) -> Result<(i32, i64)> {
    let now = views::integer(&r["now_ms"])?;
    let window = now / WINDOW_MS;
    Ok((window as i32, (window + 1) * WINDOW_MS - now))
}

async fn learned_in<C: GenericClient + Sync>(c: &C, id: Uuid, window: i32) -> Result<bool> {
    Ok(c.query_one(
        "SELECT EXISTS (SELECT 1 FROM poke_lounge_league_tutor_offer
          WHERE run_id=$1 AND lesson_number=$2 AND learned_move_id IS NOT NULL)",
        &[&id, &window],
    )
    .await?
    .try_get(0)?)
}

fn status(wait: i64, learned: bool) -> Value {
    json!({"nextChangeInMs":wait,"learned":learned})
}

pub(super) async fn tutor_status<C: GenericClient + Sync>(
    c: &C,
    r: &Value,
    id: Uuid,
) -> Result<Value> {
    let (window, wait) = window(r)?;
    Ok(status(wait, learned_in(c, id, window).await?))
}

fn no_lessons(wait: i64) -> LeagueError {
    LeagueError::new(409, "LEAGUE_TUTOR_NO_LESSONS").detail(json!({"tutor":status(wait, true)}))
}

fn offer_used() -> LeagueError {
    LeagueError::new(409, "LEAGUE_TUTOR_OFFER_USED")
}

async fn existing_offer<C: GenericClient + Sync>(
    c: &C,
    run_id: Uuid,
    mon_id: Uuid,
    number: i32,
) -> Result<Option<Value>> {
    one(
        c,
        "SELECT jsonb_build_object('offerId',id,'lessonNumber',lesson_number,
          'generalMoveIds',general_move_ids,'hmMoveId',hm_move_id) AS value
          FROM poke_lounge_league_tutor_offer WHERE run_id=$1 AND mon_id=$2 AND lesson_number=$3",
        &[&run_id, &mon_id, &number],
    )
    .await
}

pub(super) async fn learned_lessons<C: GenericClient + Sync>(c: &C, id: Uuid) -> Result<Value> {
    Ok(c.query_one(
        "SELECT COALESCE(jsonb_agg(jsonb_build_object('offerId',id,'monId',mon_id,
          'lessonNumber',lesson_number,'moveId',learned_move_id,'forgotMoveId',forgot_move_id)
          ORDER BY lesson_number), '[]'::jsonb) FROM poke_lounge_league_tutor_offer
          WHERE run_id=$1 AND learned_move_id IS NOT NULL",
        &[&id],
    )
    .await?
    .try_get(0)?)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TutorDraw {
    general_move_ids: Vec<i16>,
    hm_move_id: Option<i16>,
}

impl League {
    pub(in crate::league::growth) async fn growth_tutor_offer(
        &self,
        user: Uuid,
        id: Uuid,
        claim: &TutorOfferClaim,
    ) -> Result<Value> {
        let (number, mon) = {
            let mut slot = self.db.client().await?;
            let tx = slot
                .as_mut()
                .ok_or_else(LeagueError::unavailable)?
                .transaction()
                .await?;
            let r = lock_tutor_run(&tx, id, user, "FOR SHARE").await?;
            let (number, wait) = window(&r)?;
            if learned_in(&tx, id, number).await? {
                return Err(no_lessons(wait));
            }
            if let Some(mut offer) = existing_offer(&tx, id, claim.mon_id, number).await? {
                offer["tutor"] = status(wait, false);
                return Ok(offer);
            }
            let mon = mons(&tx, id, Some(&[claim.mon_id]))
                .await?
                .pop()
                .ok_or_else(|| LeagueError::new(404, "LEAGUE_NOT_FOUND"))?;
            tx.commit().await?;
            (number, mon)
        };

        let health = self.judge.health().await?;
        test_mode::check_engine(&self.config, &health.engine, "growth_tutor_offer")?;
        let random = judge_random();
        let draw = self
            .judge
            .call(
                &health.engine,
                json!({
                    "kind":"tutor-offer","runId":id,"monId":claim.mon_id,"lessonNumber":number,
                    "random":random,"mon":mon,"speciesId":claim.species_id,"level":claim.level,
                    "moveIds":claim.move_ids
                }),
            )
            .await
            .map_err(badge_start_error)?;
        let draw: TutorDraw = serde_json::from_value(draw).map_err(|_| LeagueError::corrupt())?;
        // Four machine or tutor moves a window (league/growth/tutor-moves.ts), plus one hidden machine.
        if draw.general_move_ids.len() > 4
            || draw
                .general_move_ids
                .iter()
                .copied()
                .chain(draw.hm_move_id)
                .any(|id| !(1..=467).contains(&id))
        {
            return Err(LeagueError::corrupt());
        }

        let mut slot = self.db.client().await?;
        let tx = slot
            .as_mut()
            .ok_or_else(LeagueError::unavailable)?
            .transaction()
            .await?;
        let r = lock_tutor_run(&tx, id, user, "FOR UPDATE").await?;
        let (current, wait) = window(&r)?;
        // The moves were drawn for a window that has since ended.
        if number != current {
            return Err(offer_used());
        }
        if learned_in(&tx, id, number).await? {
            return Err(no_lessons(wait));
        }
        tx.execute(
            "INSERT INTO poke_lounge_league_tutor_offer
              (id,run_id,mon_id,lesson_number,species_id,random,general_move_ids,hm_move_id)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (run_id,mon_id,lesson_number) DO NOTHING",
            &[&Uuid::new_v4(), &id, &claim.mon_id, &number, &claim.species_id, &random,
              &draw.general_move_ids, &draw.hm_move_id],
        ).await?;
        let mut offer = existing_offer(&tx, id, claim.mon_id, number)
            .await?
            .ok_or_else(LeagueError::corrupt)?;
        offer["tutor"] = status(wait, false);
        tx.commit().await?;
        Ok(offer)
    }

    pub(in crate::league::growth) async fn growth_tutor_learn(
        &self,
        user: Uuid,
        id: Uuid,
        move_id: i16,
        forget_move_id: Option<i16>,
    ) -> Result<Value> {
        let mut slot = self.db.client().await?;
        let tx = slot
            .as_mut()
            .ok_or_else(LeagueError::unavailable)?
            .transaction()
            .await?;
        let run_id: Uuid = tx
            .query_opt(
                "SELECT run_id FROM poke_lounge_league_tutor_offer WHERE id=$1",
                &[&id],
            )
            .await?
            .ok_or_else(|| LeagueError::new(404, "LEAGUE_NOT_FOUND"))?
            .try_get(0)?;
        let r = lock_tutor_run(&tx, run_id, user, "FOR UPDATE").await?;
        let offer = tx
            .query_opt(
                "SELECT lesson_number,general_move_ids,hm_move_id,learned_move_id
              FROM poke_lounge_league_tutor_offer WHERE id=$1",
                &[&id],
            )
            .await?
            .ok_or_else(|| LeagueError::new(404, "LEAGUE_NOT_FOUND"))?;
        let (current, wait) = window(&r)?;
        let learned_now = learned_in(&tx, run_id, current).await?;
        if let Some(learned) = offer.try_get::<_, Option<i16>>("learned_move_id")? {
            if learned != move_id {
                return Err(offer_used());
            }
            return Ok(json!({"tutor":status(wait, learned_now)}));
        }
        if offer.try_get::<_, i32>("lesson_number")? != current {
            return Err(offer_used());
        }
        if !offer
            .try_get::<_, Vec<i16>>("general_move_ids")?
            .contains(&move_id)
            && offer.try_get::<_, Option<i16>>("hm_move_id")? != Some(move_id)
        {
            return Err(LeagueError::new(422, "LEAGUE_TUTOR_MOVE_NOT_OFFERED"));
        }
        if learned_now {
            return Err(no_lessons(wait));
        }
        tx.execute("UPDATE poke_lounge_league_tutor_offer SET learned_move_id=$2,forgot_move_id=$3,learned_at=now() WHERE id=$1",
            &[&id, &move_id, &forget_move_id]).await?;
        tx.commit().await?;
        Ok(json!({"tutor":status(wait, true)}))
    }
}
