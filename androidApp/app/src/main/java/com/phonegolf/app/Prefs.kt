package com.phonegolf.app

import android.content.Context
import java.io.File
import java.time.LocalDate

/** Small local settings. The player key is the only login; it is never shown to other players. */
class Prefs(context: Context) {
    private val app = context.applicationContext
    private val sp = app.getSharedPreferences("phonegolf", Context.MODE_PRIVATE)

    /**
     * "local" (solo, no server; the default) or "server" (play with a group).
     * Old installs have no stored mode: they count as "server" when a token exists.
     */
    var mode: String
        get() = sp.getString("mode", null) ?: if (token != null) "server" else "local" // old installs stored no mode
        set(v) = sp.edit().putString("mode", v).apply()

    val isLocal get() = mode == "local"

    var token: String?
        get() = sp.getString("token", null)
        set(v) = sp.edit().putString("token", v).apply()

    /** The server is set by the build (Debug: dev or this computer, Release: phonegolf.com), not by the player. */
    val serverUrl: String get() = BuildConfig.API_BASE_URL.trimEnd('/')

    var lastSyncMillis: Long
        get() = sp.getLong("lastSync", 0L)
        set(v) = sp.edit().putLong("lastSync", v).apply()

    var lastSyncError: String?
        get() = sp.getString("lastSyncError", null)
        set(v) = sp.edit().putString("lastSyncError", v).apply()

    val localFile: File get() = File(app.filesDir, "solo.json")

    /** Solo data can exist at the same time as a server login. Changing mode never deletes it. */
    val hasSolo: Boolean get() = localFile.exists()

    val isSignedIn: Boolean
        get() = if (isLocal) hasSolo else token != null

    fun backend(): Backend = if (isLocal) LocalBackend(localFile) else Api(serverUrl, token)

    /** Starts solo mode with a new local player. */
    fun startLocal(name: String, handicap: Int) {
        LocalBackend.create(localFile, name, handicap)
        mode = "local"
    }

    /** Starts a new 18-day solo round today, on a course of the catalog. */
    suspend fun startSoloRound(layout: Layout): Course =
        LocalBackend(localFile).createRound(LocalBackend.GROUP_ID, layout, LocalDate.now())

    /** The player is in a group now. Keeps the solo data. */
    fun signInToServer(newToken: String) {
        token = newToken
        mode = "server"
        resetSync()
    }

    /** Leaves the server. Goes to solo mode when solo data exists; else the Welcome screen shows. */
    fun signOut() {
        token = null
        mode = "local"
        resetSync()
    }

    /** Deletes the solo data and the server login. The Welcome screen shows. */
    fun startOver() {
        localFile.delete()
        signOut()
    }

    private fun resetSync() {
        lastSyncMillis = 0L
        lastSyncError = null
    }
}
