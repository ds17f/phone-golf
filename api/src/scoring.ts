// Pure scoring rules. No database access here, so this file is easy to test.
//
//   handicap = the player's normal day (the count on a normal day)
//   target   = handicap * percent / 100, rounded (percent: see TARGET_PERCENT)
//   toPar    = the score of the hole, from -2 to +2 (see holeScore)
//   net      = par + toPar
//
// toPar does not depend on the size of the numbers. Thus a player with 10
// pickups a day and a player with 40 can play on one leaderboard.
//
// A par 5 is the handicap. A shorter hole asks for less: on "normal", a par 4
// is 90% and a par 3 is 80%. Thus each hole pushes the player under the
// normal day. A hole with par 0 (the Practice Course) is the handicap.
//
// Lower is better. A day with no score is not counted ("thru" shows how many
// holes a player has played).

export interface HoleDef {
  hole: number;
  date: string;
  par: number;
  /** The difficulty of the round on this day. The default is "normal". */
  difficulty?: Difficulty;
}

export type Difficulty = "easy" | "normal" | "hard";
export const DIFFICULTIES: Difficulty[] = ["easy", "normal", "hard"];

/** The percent of the handicap that each stroke under par 5 takes away. */
const STEP: Record<Difficulty, number> = { easy: 5, normal: 10, hard: 20 };

export interface HandicapRow {
  effectiveDate: string;
  value: number;
}

export interface ScoreRow {
  date: string;
  count: number;
  metric: string;
  source: string;
}

export interface HoleResult {
  hole: number;
  date: string;
  par: number;
  handicap: number;
  /** The count for even par on this hole. */
  target: number;
  gross: number | null;
  net: number | null;
  toPar: number | null;
  metric: string | null;
  source: string | null;
}

export interface PlayerCard {
  playerId: string;
  name: string;
  handicap: number; // current (latest) handicap
  thru: number;
  totalGross: number;
  totalNet: number;
  totalToPar: number;
  holes: HoleResult[];
}

/** Handicap that applies on `date`. History must be sorted by effectiveDate ascending. */
export function handicapOn(history: HandicapRow[], date: string): number {
  let value = 0;
  for (const h of history) {
    if (h.effectiveDate <= date) value = h.value;
    else break;
  }
  return value;
}

/**
 * The percent of the handicap that is the target of a hole. Par 5 (or more)
 * and par 0 are 100. Each stroke under par 5 takes away the step of the
 * difficulty: on "normal", par 4 is 90 and par 3 is 80.
 */
export function targetPercent(par: number, difficulty: Difficulty = "normal"): number {
  if (par <= 0 || par >= 5) return 100;
  return Math.max(5, 100 - (STEP[difficulty] ?? STEP.normal) * (5 - par));
}

/** The count for even par on a hole. Integer math, the same on each platform. */
export function targetFor(handicap: number, par: number, difficulty: Difficulty = "normal"): number {
  return Math.floor((handicap * targetPercent(par, difficulty) + 50) / 100);
}

/**
 * The score of a hole: -2 (eagle) when the count is 25% or more under the
 * target, -1 (birdie) under, 0 (par) on the target, +1 (bogey) over, +2
 * (double bogey) 25% or more over. Integer math, the same on each platform.
 */
export function holeScore(gross: number, target: number): number {
  if (gross === target) return 0;
  const big = Math.abs(gross - target) * 4 >= target;
  return gross < target ? (big ? -2 : -1) : big ? 2 : 1;
}

/**
 * The normal day that a count on a hole shows: the opposite of targetFor.
 * The handicap suggestion uses it, so that the days of a round compare.
 */
export function normalDayOf(count: number, par: number, difficulty: Difficulty = "normal"): number {
  return (count * 100) / targetPercent(par, difficulty);
}

export function buildCard(
  player: { id: string; name: string },
  holes: HoleDef[],
  handicapHistory: HandicapRow[],
  scoresByDate: Map<string, ScoreRow>,
): PlayerCard {
  const results: HoleResult[] = holes.map((h) => {
    const handicap = handicapOn(handicapHistory, h.date);
    const target = targetFor(handicap, h.par, h.difficulty);
    const s = scoresByDate.get(h.date);
    if (!s) {
      return { ...h, handicap, target, gross: null, net: null, toPar: null, metric: null, source: null };
    }
    const toPar = holeScore(s.count, target);
    return {
      ...h,
      handicap,
      target,
      gross: s.count,
      net: toPar + h.par,
      toPar,
      metric: s.metric,
      source: s.source,
    };
  });
  const played = results.filter((r) => r.gross !== null);
  return {
    playerId: player.id,
    name: player.name,
    handicap: handicapHistory.length ? handicapHistory[handicapHistory.length - 1].value : 0,
    thru: played.length,
    totalGross: played.reduce((a, r) => a + (r.gross ?? 0), 0),
    totalNet: played.reduce((a, r) => a + (r.net ?? 0), 0),
    totalToPar: played.reduce((a, r) => a + (r.toPar ?? 0), 0),
    holes: results,
  };
}

/** Best (lowest) to-par first. Players who have not played sort last. */
export function rankCards(cards: PlayerCard[]): PlayerCard[] {
  return [...cards].sort((a, b) => {
    if ((a.thru === 0) !== (b.thru === 0)) return a.thru === 0 ? 1 : -1;
    if (a.totalToPar !== b.totalToPar) return a.totalToPar - b.totalToPar;
    if (a.thru !== b.thru) return b.thru - a.thru;
    return a.name.localeCompare(b.name);
  });
}

export const SUGGESTION_WINDOW_DAYS = 14;
export const SUGGESTION_MIN_DAYS = 3;

/**
 * Suggested handicap: the average of the player's best (lowest) half of the
 * days in the window, rounded. Like a golf handicap index, it reflects what
 * the player does on a good day, not an average day.
 *
 * Each value is the normal day that the count of a day shows (normalDayOf):
 * the count scaled back from the target percent of that day. A day that is not on a
 * course counts as it is. Thus, with handicap = suggestion, a good day is about
 * even par on any hole. The result is never below 0.
 */
export function suggestHandicap(diffs: number[]): { suggested: number; used: number } | null {
  if (diffs.length < SUGGESTION_MIN_DAYS) return null;
  const sorted = [...diffs].sort((a, b) => a - b);
  const used = Math.ceil(sorted.length / 2);
  const best = sorted.slice(0, used);
  return { suggested: Math.max(0, Math.round(best.reduce((a, b) => a + b, 0) / used)), used };
}
