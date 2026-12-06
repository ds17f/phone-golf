package com.phonegolf.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RoundLogicTest {
    private fun c(id: String, status: String, start: String, hole: Int? = null) =
        Course(id, id, start, start, status, hole)

    @Test
    fun picksActiveThenUpcomingThenFinished() {
        val fin = c("fin", "finished", "2026-01-01")
        val fin2 = c("fin2", "finished", "2026-03-01")
        val up1 = c("up1", "upcoming", "2026-12-10")
        val up2 = c("up2", "upcoming", "2026-12-01")
        val act = c("act", "active", "2026-11-10", 3)
        assertEquals("act", pickFeatured(listOf(fin, up1, act))?.id)
        assertEquals("up2", pickFeatured(listOf(fin, up1, up2))?.id)
        assertEquals("fin2", pickFeatured(listOf(fin, fin2))?.id)
        assertNull(pickFeatured(emptyList()))
    }

    @Test
    fun featuredFindsItsGroup() {
        val g1 = Group("g1", "A", "X", "o", emptyList(), listOf(c("old", "finished", "2026-01-01")))
        val g2 = Group("g2", "B", "Y", "o", emptyList(), listOf(c("now", "active", "2026-11-10", 2)))
        assertEquals("g2", featuredIn(listOf(g1, g2))?.first?.id)
        assertNull(featuredIn(listOf(Group("g3", "C", "Z", "o", emptyList(), emptyList()))))
    }

    @Test
    fun namesRounds() {
        assertEquals("Round 1", nextRoundName(0))
        assertEquals("Round 3", nextRoundName(2))
    }

    @Test
    fun plaqueValues() {
        assertEquals("4" to "of 18", holePlaque(c("a", "active", "2026-11-10", 4)))
        assertEquals("F" to "final", holePlaque(c("a", "finished", "2026-01-01")))
        val up = holePlaque(c("a", "upcoming", "2026-12-01"))
        assertEquals("–", up.first)
        assertTrue(up.second.startsWith("starts "))

        val h = HoleResult(1, "2026-11-14", 4, 30, 20, -1, target = 27)
        assertEquals(27, target(h))
        assertEquals(-1, toParOf(22, h)) // under 27, less than 25%
        assertEquals(-2, toParOf(20, h)) // 7 under 27: 25% or more
        val card = PlayerCard("p", "Me", 30, 0, 0, listOf(h))
        assertEquals("–" to "thru 0", roundPlaque(card, c("a", "active", "2026-11-10", 4), "2026-11-14"))
        assertEquals("–" to "thru 0 · now -2", roundPlaque(card, c("a", "active", "2026-11-10", 4), "2026-11-14", 20))
        val played = card.copy(thru = 2, totalToPar = -3)
        assertEquals("-3" to "final", roundPlaque(played, c("a", "finished", "2026-01-01"), "2026-11-14"))
        assertEquals(h, todayHole(card, "2026-11-14"))
    }

    @Test
    fun roundPlaqueLeavesOutToday() {
        val active = c("a", "active", "2026-11-12", 3)
        val h1 = HoleResult(1, "2026-11-12", 4, 30, 30, 1, target = 27)
        val h2 = HoleResult(2, "2026-11-13", 4, 30, 20, -2, target = 27)
        val h3 = HoleResult(3, "2026-11-14", 4, 30, 40, 2, target = 27) // today, not over
        val card = PlayerCard("p", "Me", 30, 3, 1, listOf(h1, h2, h3))
        // The big value is the finished days only (+1 - 2 = -1), not the total with today (+1).
        assertEquals("-1" to "thru 2", roundPlaque(card, active, "2026-11-14"))
        // The live count of today: 22 is -1, so -2 if the day ends now.
        assertEquals("-1" to "thru 2 · now -2", roundPlaque(card, active, "2026-11-14", 22))
        assertEquals(-1, recordedToPar(card, "2026-11-14"))
        assertNull(recordedToPar(card, "2026-11-12"))
    }
}
