package com.phonegolf.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class InviteTest {
    @Test
    fun readsTheCodeOfALink() {
        assertEquals("ABC234", inviteCodeIn("https://phonegolf.com/r/ABC234"))
        assertEquals("ABC234", inviteCodeIn("http://192.168.2.151:3100/r/abc234"))
        assertEquals("ABC234", inviteCodeIn("phonegolf://r/ABC234"))
        assertEquals("ABC234", inviteCodeIn("Play with me! https://phonegolf.com/r/ABC234 see you"))
        assertEquals("ABC234", inviteCodeIn(" abc234 "))
        assertEquals("ABC234", inviteCodeIn("/r/ABC234"))
        assertNull(inviteCodeIn("hello there"))
        assertNull(inviteCodeIn(""))
    }

    @Test
    fun makesTheLinkAndTheQrCodeOfTheServer() {
        assertEquals("https://phonegolf.com/r/ABC234", inviteUrl("https://phonegolf.com/", "ABC234"))
        assertEquals("https://phonegolf.com/r/ABC234/qr.png", inviteQrUrl("https://phonegolf.com", "ABC234"))
    }
}
