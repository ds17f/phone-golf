package com.phonegolf.app

import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** Pure logic for the Round screen. */

/** Name of the next solo round, when [existing] rounds exist. */
fun nextRoundName(existing: Int) = "Round ${existing + 1}"

/**
 * The one course that the Round screen shows: the first active course; else the
 * earliest upcoming; else the most recent finished.
 */
fun pickFeatured(courses: List<Course>): Course? =
    courses.firstOrNull { it.status == "active" }
        ?: courses.filter { it.status == "upcoming" }.minByOrNull { it.startDate }
        ?: courses.filter { it.status == "finished" }.maxByOrNull { it.startDate }

/** The featured course over all groups, with the group that owns it. */
fun featuredIn(groups: List<Group>): Pair<Group, Course>? {
    val pairs = groups.flatMap { g -> g.courses.map { g to it } }
    val c = pickFeatured(pairs.map { it.second }) ?: return null
    return pairs.first { it.second.id == c.id }
}

private val shortDate = DateTimeFormatter.ofPattern("MMM d")

/** Big value and small line for the HOLE plaque. */
fun holePlaque(c: Course): Pair<String, String> = when (c.status) {
    "active" -> "${c.currentHole ?: "–"}" to "of 18"
    "upcoming" -> "–" to "starts ${LocalDate.parse(c.startDate).format(shortDate)}"
    else -> "F" to "final"
}

fun todayHole(card: PlayerCard?, today: String): HoleResult? = card?.holes?.firstOrNull { it.date == today }

/** The count for even par. A count under this is under par. */
fun target(h: HoleResult) = h.target

/** The score (-2 to +2) for a live count on a hole. */
fun toParOf(count: Int, h: HoleResult) = Scoring.holeScore(count, h.target)

/** The holes before [today] that have a score. Today is not over, so its score can still change. */
fun finishedHoles(card: PlayerCard, today: String): List<HoleResult> =
    card.holes.filter { it.date < today && it.toPar != null }

/** The round score to par without today. Null when no hole before today has a score. */
fun recordedToPar(card: PlayerCard?, today: String): Int? =
    card?.let { finishedHoles(it, today) }?.takeIf { it.isNotEmpty() }?.sumOf { it.toPar ?: 0 }

/**
 * Big value and small line for the ROUND plaque. The big value is the score of
 * the finished days only. While today is not over, the small line also shows
 * the round score if the day ends now ([todayCount] on the hole of today).
 */
fun roundPlaque(card: PlayerCard?, c: Course, today: String, todayCount: Int? = null): Pair<String, String> {
    if (c.status == "finished") {
        val value = if (card == null || card.thru == 0) "–" else formatToPar(card.totalToPar)
        return value to "final"
    }
    val done = card?.let { finishedHoles(it, today) }.orEmpty()
    val value = if (done.isEmpty()) "–" else formatToPar(done.sumOf { it.toPar ?: 0 })
    val hole = todayHole(card, today)
    val sub = if (hole != null && todayCount != null) {
        "thru ${done.size} · now ${formatToPar(done.sumOf { it.toPar ?: 0 } + toParOf(todayCount, hole))}"
    } else {
        "thru ${done.size}"
    }
    return value to sub
}
