package com.phonegolf.app

import org.json.JSONObject
import java.time.LocalDate

/** What an invite link shows before the friend joins: the host, the round and the players. */
data class Invite(
    val code: String,
    val host: String?,
    val players: List<String>,
    val courseName: String?,
    val layout: String?,
    val status: String?,
    val currentHole: Int?,
    val startDate: String?,
)

fun parseInvite(o: JSONObject): Invite {
    val c = o.optJSONObject("course")
    val p = o.optJSONArray("players")
    return Invite(
        code = o.getString("code"),
        host = o.optString("host").ifEmpty { null },
        players = if (p == null) emptyList() else (0 until p.length()).map(p::getString),
        courseName = c?.optString("name")?.ifEmpty { null },
        layout = c?.optString("layout")?.ifEmpty { null },
        status = c?.optString("status")?.ifEmpty { null },
        currentHole = c?.takeIf { it.has("currentHole") && !it.isNull("currentHole") }?.getInt("currentHole"),
        startDate = c?.optString("startDate")?.ifEmpty { null },
    )
}

/**
 * The invite code in a link (https://phonegolf.com/r/ABC234, phonegolf://r/ABC234)
 * or in typed text. The link can be inside other text, for example a message.
 */
fun inviteCodeIn(text: String): String? {
    val t = text.trim()
    Regex("""(?:^|/|phonegolf:/*)r/([A-Za-z0-9]{4,12})\b""").find(t)?.let { return it.groupValues[1].uppercase() }
    return t.takeIf { Regex("""^[A-Za-z0-9]{4,12}$""").matches(it) }?.uppercase()
}

/** The link that a friend opens to join, and its QR code (a PNG from the server). */
fun inviteUrl(serverUrl: String, code: String) = "${serverUrl.trimEnd('/')}/r/$code"
fun inviteQrUrl(serverUrl: String, code: String) = "${inviteUrl(serverUrl, code)}/qr.png"

/** The player key on the server. Makes a player when there is none, and keeps the key at once. */
private suspend fun Prefs.ensurePlayer(name: String): String {
    token?.let { t ->
        try {
            Api(serverUrl, t).me()
            return t
        } catch (e: ApiException) {
            if (e.status != 401) throw e // 401: the server does not know this key. Make a new player.
        }
    }
    val (_, t) = Api(serverUrl, null).createPlayer(name)
    token = t // a second try uses the same player
    return t
}

/**
 * Puts the solo round on the server, so that friends can join it. The course,
 * the first day, the handicap, the difficulty and the counts go with it. The
 * solo card stays on this phone.
 *
 * If the player has a round on the server that is not finished, the app uses
 * it: the link that friends have stays good. Each step can run again: after an
 * error, a second try uses the same player and the same round, and sends the
 * counts that are not on the server yet.
 */
suspend fun Prefs.goOnline(name: String) {
    val local = LocalBackend(localFile)
    val solo = local.groups().first()
    val round = pickFeatured(solo.courses)?.takeIf { it.status != "finished" }
        ?: throw ApiException(400, "Tee off first. Then you can invite friends.")
    // An old solo round has no course: it has par 0 on each hole, as the Practice Course.
    val layout = round.layout ?: "practice"
    val handicap = local.handicap(LocalBackend.GROUP_ID).current
    val key = ensurePlayer(name)
    val api = Api(serverUrl, key)
    val me = api.me()
    if (me.name != name) api.rename(name)
    val open = featuredIn(api.groups())?.second?.takeIf { it.status != "finished" }
    // The server makes the round and leaves the other open rounds (one round at a time).
    val courseId = open?.id ?: api.startRound(layout, LocalDate.parse(round.startDate), handicap, round.difficulty).second.id
    // The counts of the days of the round that the server does not have.
    val card = api.leaderboard(courseId).cards.firstOrNull { it.playerId == me.id }
    val missing = card?.holes.orEmpty().filter { it.gross == null }.map { it.date }.toSet()
    val today = LocalDate.now().toString()
    for (s in local.scores().filter { it.date in missing && it.date <= today }) {
        api.putScore(LocalDate.parse(s.date), s.count, s.metric, s.source)
    }
    signInToServer(key)
}

/** Joins the round of an invite. Leaves each other round that is not finished. */
suspend fun Prefs.joinRound(code: String, name: String, handicap: Int) {
    val key = ensurePlayer(name)
    val api = Api(serverUrl, key)
    if (api.me().name != name && name.isNotBlank()) api.rename(name)
    // The server leaves the other open rounds (one round at a time).
    api.joinGroup(code, handicap)
    signInToServer(key)
}
