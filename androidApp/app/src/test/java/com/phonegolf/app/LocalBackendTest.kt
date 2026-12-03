package com.phonegolf.app

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDate

class LocalBackendTest {
    private val today = LocalDate.parse("2026-11-14") // Saturday

    private fun backend(handicap: Int = 30): LocalBackend {
        val f = File.createTempFile("solo", ".json").apply { deleteOnExit() }
        LocalBackend.create(f, "Damian", handicap)
        return LocalBackend(f) { today }
    }

    @Test
    fun suggestMatchesServer() {
        assertNull(Scoring.suggest(listOf(10.0, 20.0)))
        assertEquals(20 to 3, Scoring.suggest(listOf(50.0, 10.0, 40.0, 20.0, 30.0)))
    }

    @Test
    fun targetsMatchServer() {
        assertEquals(listOf(64, 72, 80), listOf(3, 4, 5).map { Scoring.target(80, it) })
        assertEquals(listOf(8, 9, 10), listOf(3, 4, 5).map { Scoring.target(10, it) })
        assertEquals(listOf(72, 76, 80), listOf(3, 4, 5).map { Scoring.target(80, it, "easy") })
        assertEquals(listOf(48, 64, 80), listOf(3, 4, 5).map { Scoring.target(80, it, "hard") })
        assertEquals(68, Scoring.target(75, 4))
        assertEquals(80, Scoring.target(80, 0))
        assertEquals(80.0, Scoring.normalDay(64, 3), 0.0001)
        assertEquals(listOf(-2, -2, -1, -1, 0, 1, 1, 2, 2), listOf(5, 6, 7, 8, 9, 10, 11, 12, 13).map { Scoring.holeScore(it, 9) })
        assertEquals(listOf(-2, -1, -1, 0, 1, 1, 2), listOf(54, 55, 71, 72, 73, 89, 90).map { Scoring.holeScore(it, 72) })
    }

    @Test
    fun playsASoloRound() = runBlocking {
        val b = backend(30)
        val c = b.createCourse(LocalBackend.GROUP_ID, "Solo Open", LocalDate.parse("2026-11-13"), 10, 5)
        assertEquals("active", c.status)
        assertEquals(2, c.currentHole)

        // Par 5 and more: the target is the handicap.
        b.putScore(LocalDate.parse("2026-11-13"), 45, "unlocks", "auto") // 50% over 30: +2
        b.putScore(LocalDate.parse("2026-11-14"), 27, "unlocks", "auto") // under 30: -1
        val card = b.leaderboard(c.id).cards.single()
        assertEquals(2, card.thru)
        assertEquals(1, card.totalToPar)
        assertEquals(2, card.holes[0].toPar)
        assertEquals(30, card.holes[0].target)
        assertEquals(5, card.holes[1].par) // Saturday uses the weekend par
    }

    @Test
    fun playsARoundOnACourseOfTheCatalog() = runBlocking {
        // The tests run in androidApp/app. The app has the same file in its assets.
        val layouts = Catalog.parse(File("../../courses/catalog.json").readText())
        assertTrue(layouts.all { it.pars.size == 18 })
        val sawgrass = layouts.first { it.id == "sawgrass" }
        assertEquals(72, sawgrass.par)

        val b = backend(80)
        // Started yesterday (2026-11-13): hole 2 is today. Holes 1-3 are par 4, 5, 3.
        val c = b.createRound(LocalBackend.GROUP_ID, sawgrass, today.minusDays(1))
        assertEquals("Sawdust Stadium", c.name)
        assertEquals("sawgrass", c.layout)
        assertEquals("normal", c.difficulty)
        var holes = b.leaderboard(c.id).cards.single().holes
        assertEquals(listOf(72, 80, 64), holes.take(3).map { it.target })

        // Hard from tomorrow: today (hole 2) keeps "normal", hole 3 (par 3) is 60% of 80.
        b.setDifficulty(c.id, "hard")
        holes = b.leaderboard(c.id).cards.single().holes
        assertEquals("normal", holes[1].difficulty)
        assertEquals(48, holes[2].target)
        // The next round keeps the difficulty.
        val next = b.createRound(LocalBackend.GROUP_ID, layouts.first { it.id == "augusta" }, today.plusDays(20))
        assertEquals("hard", next.difficulty)

        // On the last hole, no hole is after today: the change is refused.
        val last = b.createRound(LocalBackend.GROUP_ID, sawgrass, today.minusDays(17))
        val e = runCatching { b.setDifficulty(last.id, "easy") }.exceptionOrNull()
        assertEquals(409, (e as ApiException).status)
    }

    @Test
    fun manualScoreWinsOverAuto() = runBlocking {
        val b = backend()
        val d = LocalDate.parse("2026-11-13")
        b.putScore(d, 20, "unlocks", "manual")
        b.putScore(d, 50, "unlocks", "auto")
        assertEquals(20, b.scores().single().count)
    }

    @Test
    fun handicapChangeStartsTomorrow() = runBlocking {
        val b = backend(50)
        for ((d, n) in listOf("2026-11-10" to 30, "2026-11-11" to 40, "2026-11-12" to 20, "2026-11-13" to 60)) {
            b.putScore(LocalDate.parse(d), n, "unlocks", "auto")
        }
        val h = b.handicap(LocalBackend.GROUP_ID)
        assertEquals(25, h.suggestion?.value)
        b.setHandicap(LocalBackend.GROUP_ID, 25, "suggestion")
        assertEquals(25, b.handicap(LocalBackend.GROUP_ID).current)

        val c = b.createCourse(LocalBackend.GROUP_ID, "C", today, 0, 0)
        val holes = b.leaderboard(c.id).cards.single().holes
        assertEquals(50, holes[0].handicap) // today: old value
        assertEquals(25, holes[1].handicap) // tomorrow: new value
    }

    @Test
    fun movesAnUpcomingRoundToToday() = runBlocking {
        val b = backend()
        val c = b.createCourse(LocalBackend.GROUP_ID, "The Solo Open", today.plusDays(1), 0, 0)
        assertEquals("upcoming", c.status)
        b.moveCourse(c.id, today)
        val moved = b.group(LocalBackend.GROUP_ID).courses.single()
        assertEquals("active", moved.status)
        assertEquals(1, moved.currentHole)
    }

    @Test
    fun groupsNeedAServer() = runBlocking {
        val b = backend()
        assertEquals(listOf("solo"), b.groups().map { it.id })
        val e = runCatching { b.createGroup("X", 1) }.exceptionOrNull()
        assertTrue(e is ApiException)
    }

    @Test
    fun secondRoundIsFeaturedWhenFirstIsFinished() = runBlocking {
        val b = backend()
        b.createCourse(LocalBackend.GROUP_ID, nextRoundName(0), today.minusDays(30), 0, 0)
        var courses = b.groups().single().courses
        assertEquals("finished", courses.single().status)
        b.createCourse(LocalBackend.GROUP_ID, nextRoundName(courses.size), today, 0, 0)
        courses = b.groups().single().courses
        assertEquals(listOf("Round 1", "Round 2"), courses.map { it.name }.sorted())
        assertEquals("Round 2", pickFeatured(courses)?.name)
    }
}
