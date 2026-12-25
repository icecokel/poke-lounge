import { DEFAULT_TOURNAMENT_SCORE_BY_RANK } from "@poke-lounge/battle/tournament-scoring";
import type { GameState } from "../state/game-state-store";

/**
 * Match results aren't tournament completion. Use the completed bracket/session, not a win message.
 * Only the round's champion celebrates.
 */
export function getTournamentCelebrationKey(state: GameState): string | null {
  const projection = state.tournament.serverProjection;
  const roomId = state.session.roomId ?? projection?.roomCode ?? "local";
  const bracket = projection?.tournament.bracket;
  const ownPlayerId = projection?.ownPlayerId ?? state.currentPlayerId;
  if (bracket?.status === "completed")
    return bracket.championPlayerId === ownPlayerId ? `${roomId}:${bracket.gameRoundIndex}` : null;
  if (projection) {
    // The server atomically settles a bracket and starts the next exploration.
    // Its next snapshot has no completed bracket. The store retains the score
    // delta only when it has actually observed that completed-round transition.
    // Use that evidence, not cumulative points (which are also sent on joining).
    const completedRound = projection.roundIndex - 1;
    if (
      (projection.roomStatus === "round-started" || projection.roomStatus === "tournament") &&
      state.round.roundIndex === projection.roundIndex &&
      Number.isSafeInteger(completedRound) &&
      completedRound >= 1 &&
      completedRound < state.round.totalRounds &&
      hasBestRoundScore(state, ownPlayerId)
    )
      return `${roomId}:${completedRound}`;
    return null;
  }
  const session = state.tournament.session;
  if (session?.status === "completed")
    return session.tournament.championPlayerId === ownPlayerId
      ? `${roomId}:${session.roundIndex}`
      : null;
  // Legacy completion events clear both the session and the server projection.
  if (
    (state.round.phase === "round-result" || state.round.phase === "game-result") &&
    hasBestRoundScore(state, ownPlayerId)
  )
    return `${roomId}:${state.round.roundIndex}`;
  return null;
}

/** The score rows do not name the champion, but only the champion gets the first-place score. */
function hasBestRoundScore(state: GameState, playerId: string): boolean {
  return state.tournament.lastRoundScores.some(
    row => row.playerId === playerId && row.score === DEFAULT_TOURNAMENT_SCORE_BY_RANK[1],
  );
}
