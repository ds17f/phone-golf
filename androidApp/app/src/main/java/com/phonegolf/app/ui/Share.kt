package com.phonegolf.app.ui

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.phonegolf.app.Api
import com.phonegolf.app.ApiException
import com.phonegolf.app.Course
import com.phonegolf.app.Group
import com.phonegolf.app.Invite
import com.phonegolf.app.LocalBackend
import com.phonegolf.app.Prefs
import com.phonegolf.app.featuredIn
import com.phonegolf.app.goOnline
import com.phonegolf.app.inviteCodeIn
import com.phonegolf.app.inviteQrUrl
import com.phonegolf.app.inviteUrl
import com.phonegolf.app.joinRound
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

private fun errorText(e: Throwable) = if (e is ApiException) e.message else "Could not reach the server: ${e.message}"

/**
 * Invite friends: the link, its QR code, Share and Copy. A solo round goes to
 * the server first. The player types the name that the friends see.
 */
@Composable
fun InviteScreen(prefs: Prefs, nav: Nav, onChanged: () -> Unit) {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var round by remember { mutableStateOf<Pair<Group, Course>?>(null) }
    var loading by remember { mutableStateOf(!prefs.isLocal) }

    LaunchedEffect(Unit) {
        if (prefs.isLocal) {
            name = runCatching { LocalBackend(prefs.localFile).me().name }.getOrNull()?.takeIf { it != "Me" }.orEmpty()
        } else {
            try {
                round = featuredIn(prefs.backend().groups()) ?: run { error = "You have no round. Tee off first."; null }
            } catch (e: Exception) { error = errorText(e) }
            loading = false
        }
    }

    AppScaffold("Invite friends", nav) {
        val r = round
        when {
            r != null -> item { ShareCard(prefs, r.first, r.second) }
            loading -> item { Loading() }
            prefs.isLocal -> item {
                SectionCard {
                    Text("Your round goes to the Phone Golf server, so that friends can join it. Your course, your first day, your handicap and your counts stay the same. Your solo card stays on this phone.")
                    OutlinedTextField(name, { name = it }, label = { Text("Your name (your friends see it)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Button(
                        enabled = !busy && name.isNotBlank(),
                        modifier = Modifier.fillMaxWidth(),
                        onClick = {
                            busy = true; error = null
                            scope.launch {
                                try {
                                    prefs.goOnline(name.trim())
                                    round = featuredIn(prefs.backend().groups())
                                } catch (e: Exception) { error = errorText(e) } finally { busy = false }
                            }
                        },
                    ) { if (busy) CircularProgressIndicator(Modifier.size(18.dp)) else Text("Get the invite link") }
                }
            }
        }
        item { ErrorText(error) }
        if (r != null) item {
            SectionCard("In this round") {
                r.first.members.forEach { m -> Text("${m.name} · handicap ${m.handicap}") }
            }
        }
        if (r != null) item {
            // The round is on the server now. "Done" shows it.
            Button(onClick = onChanged, modifier = Modifier.fillMaxWidth()) { Text("Done") }
        }
    }
}

@Composable
private fun ShareCard(prefs: Prefs, group: Group, course: Course) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val url = inviteUrl(prefs.serverUrl, group.inviteCode)
    var qr by remember { mutableStateOf<Bitmap?>(null) }
    var copied by remember { mutableStateOf(false) }
    LaunchedEffect(url) {
        qr = withContext(Dispatchers.IO) {
            runCatching {
                val c = URL(inviteQrUrl(prefs.serverUrl, group.inviteCode)).openConnection() as HttpURLConnection
                try { c.inputStream.use(BitmapFactory::decodeStream) } finally { c.disconnect() }
            }.getOrNull()
        }
    }
    SectionCard {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(course.name, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 22.sp)
            Text(
                "Send this link, or let a friend scan the code with the camera of the phone. Your friends join this round, and the leaderboard shows all of you.",
                textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium,
            )
            Box(Modifier.size(220.dp), contentAlignment = Alignment.Center) {
                val b = qr
                if (b != null) Image(b.asImageBitmap(), "QR code of the invite link", Modifier.size(220.dp), filterQuality = FilterQuality.None)
                else CircularProgressIndicator()
            }
            Text(url, fontFamily = FontFamily.Monospace, fontSize = 13.sp)
            Button(onClick = {
                val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, "Phone Golf")
                    .putExtra(Intent.EXTRA_TEXT, "Play a round of Phone Golf with me at ${course.name}. Each day is a hole. Fewest phone pickups wins. $url")
                context.startActivity(Intent.createChooser(send, "Share the invite link"))
            }, modifier = Modifier.fillMaxWidth()) { Text("Share the link") }
            OutlinedButton(onClick = { clipboard.setText(AnnotatedString(url)); copied = true }, modifier = Modifier.fillMaxWidth()) {
                Text(if (copied) "Copied" else "Copy the link")
            }
        }
    }
}

/**
 * Join a friend's round: from a link (the app opens with the code) or with a
 * pasted link or code. The friend types a name and a normal day.
 */
@Composable
fun JoinScreen(prefs: Prefs, nav: Nav, startCode: String?, onDone: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf(startCode.orEmpty()) }
    var name by remember { mutableStateOf("") }
    var handicap by remember { mutableStateOf("60") }
    var invite by remember { mutableStateOf<Invite?>(null) }
    var alreadyIn by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val code = inviteCodeIn(text)

    LaunchedEffect(Unit) {
        if (prefs.hasSolo) runCatching {
            val b = LocalBackend(prefs.localFile)
            name = b.me().name.takeIf { it != "Me" }.orEmpty()
            handicap = b.handicap(LocalBackend.GROUP_ID).current.toString()
        }
        if (prefs.token != null) runCatching { name = Api(prefs.serverUrl, prefs.token).me().name }
    }
    // Show the round of the code: the host, the course and the players.
    LaunchedEffect(code) {
        invite = null
        if (code == null) return@LaunchedEffect
        try { invite = Api(prefs.serverUrl, null).invite(code); error = null } catch (e: Exception) { error = errorText(e) }
        alreadyIn = prefs.token != null && runCatching { Api(prefs.serverUrl, prefs.token).groups().any { it.inviteCode == code } }.getOrDefault(false)
    }

    AppScaffold("Join a friend's round", nav) {
        item {
            SectionCard {
                if (invite == null) {
                    Button(onClick = {
                        // The camera of Google Play services. It needs no camera permission.
                        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
                        GmsBarcodeScanning.getClient(context, options).startScan()
                            .addOnSuccessListener { b ->
                                val raw = b.rawValue.orEmpty()
                                if (inviteCodeIn(raw) != null) text = raw else error = "That QR code is not a Phone Golf invite."
                            }
                            .addOnFailureListener { error = "Could not start the scanner: ${it.message}" }
                    }, modifier = Modifier.fillMaxWidth()) {
                        Icon(Icons.Filled.QrCodeScanner, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text("  Scan the QR code")
                    }
                    Text("Your friend taps Invite on the round and shows you the code. Or paste the link here:", style = MaterialTheme.typography.bodySmall)
                }
                OutlinedTextField(text, { text = it }, label = { Text("Invite link or code") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                invite?.let { inv ->
                    Text("${inv.host ?: "A friend"}'s round", fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                    val where = when (inv.status) {
                        "active" -> "Hole ${inv.currentHole} of 18"
                        "upcoming" -> "Starts ${inv.startDate}"
                        "finished" -> "This round is finished"
                        else -> ""
                    }
                    Text(listOfNotNull(inv.courseName, where.ifEmpty { null }).joinToString(" · "))
                    Text("Players: ${inv.players.joinToString(", ")}", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (alreadyIn) item {
            SectionCard {
                Text("You are in this round.")
                Button(onClick = { prefs.mode = "server"; onDone() }, modifier = Modifier.fillMaxWidth()) { Text("Go to the round") }
            }
        } else item {
            SectionCard {
                OutlinedTextField(name, { name = it }, label = { Text("Your name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(
                    handicap, { handicap = it.filter(Char::isDigit).take(4) }, label = { Text("Your handicap: your normal day (unlocks)") },
                    singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "A player plays one round at a time. When you join, you leave your other rounds that are not finished. Your solo card stays on this phone.",
                    style = MaterialTheme.typography.bodySmall,
                )
                Button(
                    enabled = !busy && code != null && invite != null && name.isNotBlank() && handicap.isNotBlank(),
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        busy = true; error = null
                        scope.launch {
                            try {
                                prefs.joinRound(code!!, name.trim(), handicap.toInt())
                                onDone()
                            } catch (e: Exception) { error = errorText(e) } finally { busy = false }
                        }
                    },
                ) { if (busy) CircularProgressIndicator(Modifier.size(18.dp)) else Text("Join the round") }
            }
        }
        item { ErrorText(error) }
        item { TextButton(onClick = { nav.pop() }, modifier = Modifier.fillMaxWidth()) { Text("Cancel") } }
    }
}
