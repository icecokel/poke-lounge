use super::{
    dex::SPECIES_TOTAL,
    error::{LeagueError, Result},
};
use serde_json::{Value, json};
use uuid::Uuid;

pub fn integer(value: &Value) -> Result<i64> {
    value.as_i64().ok_or_else(LeagueError::corrupt)
}
pub fn text(value: &Value) -> Result<&str> {
    value.as_str().ok_or_else(LeagueError::corrupt)
}
pub fn uuid(value: &Value) -> Result<Uuid> {
    Uuid::parse_str(text(value)?).map_err(|_| LeagueError::corrupt())
}
pub fn array(value: &Value) -> Result<&Vec<Value>> {
    value.as_array().ok_or_else(LeagueError::corrupt)
}
pub fn hash(value: &Value, len: usize) -> bool {
    value.as_str().is_some_and(|s| {
        s.len() == len
            && s.bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    })
}
pub fn season(s: &Value) -> Result<Value> {
    let id = integer(&s["id"])?;
    let open_ended = s["open_ended"].as_bool().ok_or_else(LeagueError::corrupt)?;
    let now = integer(&s["now_ms"])?;
    let starts = integer(&s["starts_ms"])?;
    let phase = if !s["settled_at"].is_null() {
        "settled"
    } else if now < starts {
        "scheduled"
    } else if open_ended || now < integer(&s["closes_ms"])? {
        "open"
    } else {
        "closing"
    };
    let display_name = if open_ended {
        json!({"ko-KR":"프리리그","en-US":"Pre-league","ja-JP":"プレリーグ"})
    } else {
        json!({"ko-KR":format!("시즌 {id}"),"en-US":format!("Season {id}"),"ja-JP":format!("シーズン {id}")})
    };
    Ok(
        json!({"id":id,"displayName":display_name,"openEnded":open_ended,"phase":phase,"startsAtMs":starts,"closesAtMs":s["closes_ms"],"settleDeadlineMs":s["deadline_ms"],"starterSpeciesIds":s["starter_species_ids"],"starterLevel":s["starter_level"]}),
    )
}
pub fn deadline_passed(s: &Value) -> Result<bool> {
    Ok(s["open_ended"] != true && integer(&s["now_ms"])? > integer(&s["deadline_ms"])?)
}
pub fn run(r: &Value) -> Value {
    json!({"id":r["id"],"status":r["status"],"starterSpeciesId":r["starter_species_id"],"badges":r["badges"],"createdAtMs":r["created_ms"]})
}
pub fn summary(a: &Value) -> Value {
    json!({"id":a["id"],"status":a["status"],"currentMatch":a["current_match"],"enteredAtMs":a["entered_ms"],"updatedAtMs":a["updated_ms"],"score":a["score"],"failReason":a["fail_reason"]})
}
pub fn current(a: &Value) -> Result<Value> {
    let index = integer(&a["current_match"])? as usize;
    let seed = array(&a["match_seeds"])?
        .get(index)
        .ok_or_else(LeagueError::corrupt)?;
    if array(seed)?.len() != 4
        || !array(seed)?
            .iter()
            .all(|n| n.as_u64().is_some_and(|n| n <= 65535))
        || !hash(&a["carry_hash"], 16)
        || !a["carry_party"].is_object()
    {
        return Err(LeagueError::corrupt());
    }
    Ok(json!({"index":index,"seed":seed,"carryParty":a["carry_party"],"carryHash":a["carry_hash"]}))
}
pub fn public_party(composition: &Value) -> Result<Value> {
    let mut members = array(&composition["members"])?.clone();
    if members.len() != 6 {
        return Err(LeagueError::corrupt());
    }
    for member in &members {
        integer(&member["slotIndex"])?;
    }
    members.sort_by_key(|m| m["slotIndex"].as_i64());
    let party = members.iter().map(|m| -> Result<Value> { Ok(json!({"speciesId":integer(&m["speciesId"])?,"level":integer(&m["level"])?.min(50),"moveIds":array(&m["moves"])?.iter().map(|v| integer(&v["moveId"])).collect::<Result<Vec<_>>>()?})) }).collect::<Result<Vec<_>>>()?;
    Ok(json!(party))
}

/// The claim checks shared by league entry and badge battles; `None` rejects the claim.
/// Without `strict_mon_id`, any `monId` that `Uuid::parse_str` reads is accepted.
pub fn check_claim(
    claim: &Value,
    sizes: std::ops::RangeInclusive<usize>,
    strict_mon_id: bool,
) -> Option<()> {
    if !keys(claim, &["version", "leadSlot", "members"]) || claim["version"] != 1 {
        return None;
    }
    let members = claim["members"].as_array()?;
    if !sizes.contains(&members.len()) {
        return None;
    }
    let mut slots = std::collections::HashSet::new();
    let mut mons = std::collections::HashSet::new();
    for member in members {
        if !keys(
            member,
            &[
                "slotIndex",
                "monId",
                "speciesId",
                "level",
                "experience",
                "effortValues",
                "happiness",
                "moveIds",
            ],
        ) {
            return None;
        }
        let slot = member["slotIndex"].as_u64().filter(|n| *n < 6)?;
        let mon_id = member["monId"].as_str()?;
        let mon = Uuid::parse_str(mon_id).ok()?;
        // Match the judge's z.uuid(), including its nil and lowercase max exceptions.
        if strict_mon_id
            && (mon_id.len() != 36
                || (!mon.is_nil()
                    && mon_id != "ffffffff-ffff-ffff-ffff-ffffffffffff"
                    && (!(1..=8).contains(&mon.get_version_num())
                        || mon.get_variant() != uuid::Variant::RFC4122)))
        {
            return None;
        }
        if !slots.insert(slot) || !mons.insert(mon) {
            return None;
        }
        for (key, min, max) in [
            ("speciesId", 1, SPECIES_TOTAL as u64),
            ("level", 1, 100),
            ("happiness", 0, 255),
            ("experience", 0, 9_007_199_254_740_991),
        ] {
            member[key].as_u64().filter(|n| (min..=max).contains(n))?;
        }
        let evs = &member["effortValues"];
        if !keys(
            evs,
            &[
                "hp",
                "attack",
                "defense",
                "specialAttack",
                "specialDefense",
                "speed",
            ],
        ) {
            return None;
        }
        let mut total = 0;
        for key in [
            "hp",
            "attack",
            "defense",
            "specialAttack",
            "specialDefense",
            "speed",
        ] {
            total += evs[key].as_u64().filter(|n| *n <= 255)?;
        }
        if total > 510 {
            return None;
        }
        let moves = member["moveIds"].as_array()?;
        if !(1..=4).contains(&moves.len()) {
            return None;
        }
        let mut ids = std::collections::HashSet::new();
        for id in moves {
            if !ids.insert(id.as_u64().filter(|n| (1..=467).contains(n))?) {
                return None;
            }
        }
    }
    if !slots.contains(&claim["leadSlot"].as_u64()?) {
        return None;
    }
    Some(())
}
pub fn validate_claim(claim: &Value) -> Result<()> {
    check_claim(claim, 6..=6, true).ok_or_else(|| {
        LeagueError::new(422, "LEAGUE_PARTY_INVALID")
            .detail(json!({"reasons":["Invalid six-member party claim"]}))
    })
}

pub fn validate_submission(s: &Value) -> Result<()> {
    let valid = || -> Option<()> {
        if !keys(
            s,
            &[
                "contractVersion",
                "engineVersion",
                "leadSlot",
                "startHash",
                "inputs",
                "client",
            ],
        ) || !keys(&s["client"], &["winner", "turns", "endHash"])
            || s["contractVersion"] != 1
        {
            return None;
        }
        s["engineVersion"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 96)?;
        s["leadSlot"].as_u64().filter(|n| *n < 6)?;
        if !hash(&s["startHash"], 16) || !hash(&s["client"]["endHash"], 16) {
            return None;
        }
        s["client"]["turns"]
            .as_u64()
            .filter(|n| *n <= 9_007_199_254_740_991)?;
        if !s["client"]["winner"].is_null()
            && s["client"]["winner"] != 0
            && s["client"]["winner"] != 1
        {
            return None;
        }
        let inputs = s["inputs"].as_array()?;
        if inputs.len() > 1000 {
            return None;
        }
        for input in inputs {
            let pair = input.as_array()?;
            if pair.len() != 2 {
                return None;
            }
            let n = pair[1].as_u64()?;
            match pair[0].as_str()? {
                "m" if (1..=467).contains(&n) => (),
                "s" if n < 6 => (),
                _ => return None,
            }
        }
        Some(())
    };
    valid().ok_or_else(|| {
        LeagueError::new(422, "LEAGUE_INPUT_REJECTED")
            .detail(json!({"kind":"ILLEGAL_INPUT","at":0}))
    })
}

fn keys(value: &Value, expected: &[&str]) -> bool {
    value.as_object().is_some_and(|o| {
        o.len() == expected.len() && expected.iter().all(|key| o.contains_key(*key))
    })
}
