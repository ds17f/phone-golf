package com.phonegolf.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.mutableStateOf
import com.phonegolf.app.ui.PhoneGolfApp
import com.phonegolf.app.ui.PhoneGolfTheme

class MainActivity : ComponentActivity() {
    /** The invite code of a link that opened the app (<server>/r/<code>, phonegolf://r/<code>). */
    private val inviteCode = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        SyncWorker.schedule(this)
        if (savedInstanceState == null) read(intent)
        setContent {
            PhoneGolfTheme {
                PhoneGolfApp(inviteCode.value, onInviteShown = { inviteCode.value = null })
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        read(intent)
    }

    private fun read(intent: Intent?) {
        val data = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data ?: return
        // phonegolf://r/ABC234 has the host "r"; https://…/r/ABC234 has the path /r/ABC234.
        inviteCode.value = inviteCodeIn(if (data.scheme == "phonegolf") "r${data.path.orEmpty()}" else data.path.orEmpty())
    }
}
