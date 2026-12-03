package com.phonegolf.app

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/**
 * The scoring rules, for solo mode. These must stay the same as api/src/scoring.ts.
 *
 *   handicap = the normal day of the player
 *   target   = handicap * percent / 100, rounded (see targetPercent)
 *   toPar    = the score of the hole, -2 to +2 (see holeScore)
 *
 * A par 5 is the handicap. A shorter hole asks for less: on "normal", a par 4
 * is 90% and a par 3 is 80%. A hole with par 0 is the handicap.
 */
object Scoring {
    const val HOLES = 18
    const val SUGGESTION_WINDOW_DAYS = 14L
    const val SUGGESTION_MIN_DAYS = 3

    data class HandicapEntry(val effectiveDate: String, val value: Int)
    data class HoleDef(val hole: Int, val date: String, val par: Int, val difficulty: String = "normal")

    val DIFFICULTIES = listOf("easy", "normal", "hard")

    /** The percent of the handicap that each stroke under par 5 takes away. */
    private fun step(difficulty: String) = when (difficulty) {
        "easy" -> 5
        "hard" -> 20
        else -> 10
    }

    /** The percent of the handicap that is the target of a hole. Par 5 (or more) and par 0 are 100. */
    fun targetPercent(par: Int, difficulty: String = "normal"): Int =
        if (par <= 0 || par >= 5) 100 else maxOf(5, 100 - step(difficulty) * (5 - par))

    /** The count for even par on a hole. Integer math, the same as the server. */
    fun target(handicap: Int, par: Int, difficulty: String = "normal"): Int =
        Math.floorDiv(handicap * targetPercent(par, difficulty) + 50, 100)

    /**
     * The score of a hole: -2 when the count is 25% or more under the target,
     * -1 under, 0 on the target, +1 over, +2 when 25% or more over.
     */
    fun holeScore(gross: Int, target: Int): Int {
        if (gross == target) return 0
        val big = Math.abs(gross - target) * 4 >= target
        return if (gross < target) (if (big) -2 else -1) else (if (big) 2 else 1)
    }

    /** The normal day that a count on a hole shows: the opposite of target(...). */
    fun normalDay(count: Int, par: Int, difficulty: String = "normal"): Double =
        count * 100.0 / targetPercent(par, difficulty)

    /** History must be sorted by effectiveDate. */
    fun handicapOn(history: List<HandicapEntry>, date: String): Int {
        var value = 0
        for (h in history) {
            if (h.effectiveDate <= date) value = h.value else break
        }
        return value
    }

    fun buildCard(
        playerId: String,
        name: String,
        holes: List<HoleDef>,
        history: List<HandicapEntry>,
        scores: Map<String, Int>,
    ): PlayerCard {
        val results = holes.map { h ->
            val handicap = handicapOn(history, h.date)
            val t = target(handicap, h.par, h.difficulty)
            val gross = scores[h.date]
            HoleResult(h.hole, h.date, h.par, handicap, gross, gross?.let { holeScore(it, t) }, t, h.difficulty)
        }
        val played = results.filter { it.gross != null }
        return PlayerCard(playerId, name, history.lastOrNull()?.value ?: 0, played.size, played.sumOf { it.toPar ?: 0 }, results)
    }

    /**
     * Average of the best (lowest) half of the days. Each value is the normal
     * day that the count of a day shows (normalDay). Never below 0. Null with
     * fewer than 3 days.
     */
    fun suggest(days: List<Double>): Pair<Int, Int>? {
        if (days.size < SUGGESTION_MIN_DAYS) return null
        val used = (days.size + 1) / 2
        val best = days.sorted().take(used)
        return maxOf(0, Math.round(best.sum() / used).toInt()) to used
    }

    fun isWeekend(date: LocalDate) = date.dayOfWeek == DayOfWeek.SATURDAY || date.dayOfWeek == DayOfWeek.SUNDAY

    fun holes(start: LocalDate, weekdayPar: Int, weekendPar: Int): List<HoleDef> =
        (0 until HOLES).map { i ->
            val d = start.plusDays(i.toLong())
            HoleDef(i + 1, d.toString(), if (isWeekend(d)) weekendPar else weekdayPar)
        }

    fun courseInfo(id: String, name: String, start: LocalDate, today: LocalDate): Course {
        val end = start.plusDays((HOLES - 1).toLong())
        val status = when {
            today < start -> "upcoming"
            today > end -> "finished"
            else -> "active"
        }
        val hole = if (status == "active") ChronoUnit.DAYS.between(start, today).toInt() + 1 else null
        return Course(id, name, start.toString(), end.toString(), status, hole)
    }
}
