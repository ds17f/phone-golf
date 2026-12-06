package com.phonegolf.app.ui

import android.content.Intent
import android.text.format.DateUtils
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.ButtonDefaults
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.phonegolf.app.Api
import com.phonegolf.app.Course
import com.phonegolf.app.DayScore
import com.phonegolf.app.Group
import com.phonegolf.app.HandicapInfo
import com.phonegolf.app.Leaderboard
import com.phonegolf.app.Prefs
import com.phonegolf.app.Layout
import com.phonegolf.app.Catalog
import com.phonegolf.app.Sync
import com.phonegolf.app.UnlockCounter
import com.phonegolf.app.formatToPar
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalDate
import java.time.format.DateTimeFormatter

import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Scaffold
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.size
import com.phonegolf.app.ApiException
import com.phonegolf.app.LocalBackend
import com.phonegolf.app.Scoring
import com.phonegolf.app.featuredIn
import com.phonegolf.app.holePlaque
import com.phonegolf.app.roundPlaque
import com.phonegolf.app.target
import com.phonegolf.app.recordedToPar
import com.phonegolf.app.todayHole
import com.phonegolf.app.toParOf
private val dayFmt = DateTimeFormatter.ofPattern("EEE MMM d")
private fun fmt(date: String) = LocalDate.parse(date).format(dayFmt)
private val num = KeyboardOptions(keyboardType = KeyboardType.Number)

private fun lastSaveText(prefs: Prefs): String {
    val last = prefs.lastSyncMillis
    val sent = if (prefs.isLocal) "Saved" else "Sent to leaderboard"
    return prefs.lastSyncError?.let { "Last send failed: $it" }
        ?: when {
            last == 0L -> if (prefs.isLocal) "Not saved yet" else "Not sent yet"
            System.currentTimeMillis() - last < 60_000 -> "$sent just now"
            else -> "$sent " + DateUtils.getRelativeTimeSpanString(last)
        }
}

@Composable
private fun UsageAccessCard(context: android.content.Context) {
    SectionCard("Allow usage access") {
        Text(
            "Phone Golf counts how many times you unlock your phone. Android needs your permission first. " +
                "In the list, choose Phone Golf and turn on \"Permit usage access\".",
        )
        Text(
            "The app reads only the unlock count. It does not read which apps you use or what you do in them.",
            style = MaterialTheme.typography.bodySmall,
        )
        Button(onClick = { context.startActivity(UnlockCounter.usageAccessSettingsIntent()) }) { Text("Allow usage access") }
    }
}

// ---- welcome -----------------------------------------------------------------

@Composable
fun WelcomeScreen(prefs: Prefs, onGroup: () -> Unit, onHowTo: () -> Unit, onDone: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var hasAccess by remember { mutableStateOf(UnlockCounter.hasUsageAccess(context)) }
    var refreshKey by remember { mutableIntStateOf(0) }
    var handicap by remember { mutableStateOf("60") }
    var edited by remember { mutableStateOf(false) }
    var suggestedDays by remember { mutableStateOf<Int?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val layouts = remember { Catalog.all(context) }
    var layout by remember { mutableStateOf(layouts.first()) }
    var showCourses by remember { mutableStateOf(false) }

    if (showCourses) {
        CoursePickerDialog(layouts, layout, onPick = { layout = it; showCourses = false }, onDismiss = { showCourses = false })
    }

    LifecycleResumeEffect(Unit) {
        hasAccess = UnlockCounter.hasUsageAccess(context)
        refreshKey++
        onPauseOrDispose { }
    }
    // Suggest a handicap from the last 6 full days, when Android has the data.
    LaunchedEffect(refreshKey) {
        if (!hasAccess) return@LaunchedEffect
        val counts = withContext(Dispatchers.Default) {
            (1..6).mapNotNull { UnlockCounter.countUnlocks(context, LocalDate.now().minusDays(it.toLong())) }
        }
        val sug = if (counts.size >= 3) Scoring.suggest(counts.map { it.toDouble() }) else null
        if (sug != null && sug.first > 0 && !edited) { handicap = sug.first.toString(); suggestedDays = counts.size }
    }

    // The first screen is the green board, the same as on iPhone.
    val gold = ButtonDefaults.buttonColors(containerColor = Golf.Gold, contentColor = Golf.PlaqueInk)
    Scaffold(containerColor = Golf.Board, contentColor = Golf.BoardText) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("Phone Golf", fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 40.sp, color = Color.White)
            Text(
                "Each day is a hole. Your score is how many times you unlock your phone. Low score wins.",
                textAlign = TextAlign.Center,
            )
            if (!hasAccess) {
                Button(onClick = { context.startActivity(UnlockCounter.usageAccessSettingsIntent()) }, colors = gold, modifier = Modifier.fillMaxWidth()) {
                    Text("Allow usage access")
                }
                Text(
                    "Android needs your permission to count unlocks. In the list, choose Phone Golf and turn on \"Permit usage access\". " +
                        "The app reads only the unlock count. It does not read which apps you use.",
                    style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center,
                )
            }
            Spacer(Modifier.height(8.dp))
            CoursePlaque(layout) { showCourses = true }
            Text("HANDICAP", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.5.sp)
            BasicTextField(
                handicap, { handicap = it.filter(Char::isDigit).take(4); edited = true }, singleLine = true, keyboardOptions = num,
                textStyle = TextStyle(color = Golf.PlaqueInk, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 40.sp, textAlign = TextAlign.Center),
                modifier = Modifier.width(160.dp).background(Golf.Plaque, RoundedCornerShape(6.dp)).padding(vertical = 8.dp),
            )
            Text(
                "Your normal day, in unlocks. You can change it later." + (suggestedDays?.let { " Suggested from your last $it days." } ?: ""),
                style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center,
            )
            if (error != null) Text(error!!, color = Golf.Gold)
            Button(
                enabled = !busy && handicap.isNotBlank(),
                colors = gold,
                modifier = Modifier.fillMaxWidth(),
                onClick = {
                    busy = true
                    scope.launch {
                        try {
                            prefs.startLocal("Me", handicap.toInt())
                            prefs.startSoloRound(layout)
                            onDone()
                        } catch (e: Exception) { error = e.message } finally { busy = false }
                    }
                },
            ) { Text("Tee off", fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 18.sp) }
            // Two second buttons: a white outline on the board, under the gold button.
            val outline = BorderStroke(1.5.dp, Color.White.copy(alpha = 0.7f))
            OutlinedButton(onClick = onGroup, border = outline, modifier = Modifier.fillMaxWidth()) {
                Text("Join a friend's round", color = Color.White, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }
            OutlinedButton(onClick = onHowTo, border = outline, modifier = Modifier.fillMaxWidth()) {
                Text("How to play", color = Color.White, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }
        }
    }
}

// ---- round (home) -----------------------------------------------------------------

@Composable
fun RoundScreen(prefs: Prefs, nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var hasAccess by remember { mutableStateOf(UnlockCounter.hasUsageAccess(context)) }
    var live by remember { mutableStateOf<Int?>(null) }
    var groups by remember { mutableStateOf<List<Group>?>(null) }
    var board by remember { mutableStateOf<Leaderboard?>(null) }
    var meId by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshKey by remember { mutableIntStateOf(0) }
    var refreshing by remember { mutableStateOf(false) }
    val local = prefs.isLocal
    val todayStr = LocalDate.now().toString()
    // A new round: the player picks the course first. The value is what to do with the course.
    var pickFor by remember { mutableStateOf<(suspend (Layout) -> Unit)?>(null) }
    pickFor?.let { start ->
        CoursePickerDialog(Catalog.all(context), null, onDismiss = { pickFor = null }, onPick = { l ->
            pickFor = null
            scope.launch { runCatching { start(l) }.onFailure { error = it.message }; refreshKey++ }
        })
    }

    // Re-check permission and recount every time the app comes to the front.
    LifecycleResumeEffect(Unit) {
        hasAccess = UnlockCounter.hasUsageAccess(context)
        refreshKey++
        onPauseOrDispose { }
    }

    LaunchedEffect(refreshKey) {
        if (hasAccess) {
            live = withContext(Dispatchers.Default) { UnlockCounter.countUnlocks(context, LocalDate.now()) }
            runCatching { Sync.run(context) }
        }
        try {
            val be = prefs.backend()
            meId = runCatching { be.me().id }.getOrNull()
            val gs = be.groups()
            board = featuredIn(gs)?.let { be.leaderboard(it.second.id) }
            groups = gs
            error = null
        } catch (e: Exception) {
            error = if (local) e.message else "Could not reach the server: ${e.message}"
        }
        refreshing = false
    }

    val b = board
    val me = b?.cards?.let { cards -> if (local) cards.firstOrNull() else cards.firstOrNull { it.playerId == meId } }
    AppScaffold(
        b?.course?.name ?: "Phone Golf", nav, showSettings = true,
        // Pull down to see new scores of friends. The app also loads them when it opens.
        onRefresh = { refreshing = true; refreshKey++ }, refreshing = refreshing,
        // Friends join with a link. A solo round goes to the server first.
        leading = if (b != null && b.course.status != "finished") ({
            FilledTonalButton(
                onClick = { nav.push(Screen.Invite) },
                contentPadding = PaddingValues(horizontal = 12.dp),
                modifier = Modifier.padding(start = 8.dp),
            ) {
                Icon(Icons.Filled.PersonAdd, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Invite")
            }
        }) else null,
    ) {
        item { ErrorText(error) }
        if (groups == null && error == null) { item { Loading() }; return@AppScaffold }

        if (b != null) {
            val hole = holePlaque(b.course)
            val hh = todayHole(me, todayStr)
            val count = if (hasAccess) (live ?: hh?.gross) else null
            val todayToPar = if (count != null && hh != null) toParOf(count, hh) else null
            // ROUND counts the finished days only. Today is not over: the small line shows the score if the day ends now.
            val round = roundPlaque(me, b.course, todayStr, count ?: hh?.gross)
            val roundToPar = if (b.course.status == "finished") me?.takeIf { it.thru > 0 }?.totalToPar else recordedToPar(me, todayStr)
            item {
                ScoreStrip(
                    listOf(
                        Plaque("HOLE", hole.first, Golf.PlaqueInk, hole.second),
                        Plaque("TODAY", if (count != null && hh != null) "$count" else "–", toParInk(todayToPar), hh?.let { "target ${target(it)}" } ?: ""),
                        Plaque("ROUND", round.first, if (roundToPar != null && roundToPar < 0) Golf.Red else Golf.PlaqueInk, round.second),
                    ),
                )
            }
            if (local && b.course.status == "upcoming") {
                // A solo round can start today. The player does not wait for the first day.
                item {
                    CenterButton("Tee off today") {
                        scope.launch {
                            runCatching { LocalBackend(prefs.localFile).moveCourse(b.course.id, LocalDate.now()) }.onFailure { error = it.message }
                            refreshKey++
                        }
                    }
                }
            }
            if (local && b.course.status == "finished") {
                item { CenterButton("Play another round") { pickFor = { prefs.startSoloRound(it) } } }
            }
            item {
                if (!hasAccess) UsageAccessCard(context)
                else Text(
                    "Counted automatically. ${lastSaveText(prefs)}",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            item { PaperScorecard(b, meId ?: me?.playerId, todayStr) }
            if (!local && b.cards.size >= 2) item { TournamentBoard(b, meId, todayStr) }
        } else if (groups != null) {
            if (!hasAccess) item { UsageAccessCard(context) }
            val gs = groups.orEmpty()
            if (local) {
                item { CenterButton("Tee off") { pickFor = { prefs.startSoloRound(it) } } }
            } else if (gs.isNotEmpty()) {
                item {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("No round is on.")
                        Button(onClick = {
                            pickFor = { prefs.backend().createRound(gs.first().id, it, LocalDate.now()) }
                        }) { Text("Start a round") }
                    }
                }
            } else {
                item {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("You are not in a round.")
                        Button(onClick = { nav.push(Screen.Join(null)) }) { Text("Join a friend's round") }
                    }
                }
            }
        }
    }
}

@Composable
private fun CenterButton(text: String, onClick: () -> Unit) {
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { Button(onClick = onClick) { Text(text) } }
}

// ---- group -----------------------------------------------------------------

@Composable
fun GroupScreen(prefs: Prefs, nav: Nav, groupId: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var group by remember { mutableStateOf<Group?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var showCourse by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        try { group = prefs.backend().group(groupId) } catch (e: Exception) { error = e.message }
    }

    val g = group
    AppScaffold(g?.name ?: "Group", nav) {
        item { ErrorText(error) }
        if (g == null) { item { Loading() }; return@AppScaffold }

        if (!prefs.isLocal) item {
            SectionCard("Invite code") {
                Text(g.inviteCode, fontFamily = FontFamily.Monospace, fontSize = 28.sp, fontWeight = FontWeight.Bold)
                OutlinedButton(onClick = {
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(
                        Intent.EXTRA_TEXT,
                        "Play Phone Golf with me. Fewest phone unlocks wins. Join \"${g.name}\" with code ${g.inviteCode}",
                    )
                    context.startActivity(Intent.createChooser(send, "Share invite"))
                }) { Text("Share invite") }
            }
        }

        if (!prefs.isLocal) item {
            SectionCard("Players") {
                g.members.forEach { m ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(m.name + if (m.id == g.ownerId) " (owner)" else "")
                        Text("handicap ${m.handicap} · ${m.platform}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }

        item {
            SectionCard("Courses") {
                if (g.courses.isEmpty()) Text("No courses yet. A course is 18 days in a row.")
                g.courses.forEach { c ->
                    Row(
                        Modifier.fillMaxWidth().clickable { nav.push(Screen.Course(c.id)) }.padding(vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column {
                            Text(c.name, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                            Text("${fmt(c.startDate)} – ${fmt(c.endDate)}", style = MaterialTheme.typography.bodySmall)
                        }
                        Text(if (c.status == "active") "hole ${c.currentHole}" else c.status, style = MaterialTheme.typography.labelMedium)
                    }
                }
                OutlinedButton(onClick = { showCourse = true }) { Text("New course") }
            }
        }

        if (!prefs.isLocal) item { TextButton(onClick = { confirmLeave = true }) { Text("Leave group") } }
    }

    if (showCourse) {
        NewCourseDialog(
            groupName = g?.name.orEmpty(),
            onDismiss = { showCourse = false },
            onSubmit = { name, start, weekday, weekend ->
                scope.launch {
                    try {
                        val c = prefs.backend().createCourse(groupId, name, start, weekday, weekend)
                        showCourse = false
                        nav.push(Screen.Course(c.id))
                    } catch (e: Exception) { error = e.message; showCourse = false }
                }
            },
        )
    }
    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("Leave ${g?.name}?") },
            text = { Text("Your scores stay, but you leave the leaderboard.") },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch {
                        runCatching { prefs.backend().leaveGroup(groupId) }
                        confirmLeave = false
                        nav.reset()
                    }
                }) { Text("Leave") }
            },
            dismissButton = { TextButton(onClick = { confirmLeave = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun NewCourseDialog(groupName: String, onDismiss: () -> Unit, onSubmit: (String, LocalDate, Int, Int) -> Unit) {
    var name by remember { mutableStateOf("The $groupName Open") }
    var start by remember { mutableStateOf(LocalDate.now().toString()) }
    var weekday by remember { mutableStateOf("0") }
    var weekend by remember { mutableStateOf("0") }
    val startDate = runCatching { LocalDate.parse(start) }.getOrNull()
    val num = KeyboardOptions(keyboardType = KeyboardType.Number)
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("New course") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("Name") }, singleLine = true)
                OutlinedTextField(
                    start, { start = it }, label = { Text("First day (YYYY-MM-DD)") }, singleLine = true,
                    isError = startDate == null,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(weekday, { weekday = it }, label = { Text("Weekday par") }, singleLine = true, keyboardOptions = num, modifier = Modifier.weight(1f))
                    OutlinedTextField(weekend, { weekend = it }, label = { Text("Weekend par") }, singleLine = true, keyboardOptions = num, modifier = Modifier.weight(1f))
                }
                Text(
                    "A course is 18 days in a row. Par is how many unlocks above your handicap count as even. Par 0 means: stay at your baseline.",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = name.isNotBlank() && startDate != null && weekday.toIntOrNull() != null && weekend.toIntOrNull() != null,
                onClick = { onSubmit(name.trim(), startDate!!, weekday.toInt(), weekend.toInt()) },
            ) { Text("Make course") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

// ---- course -----------------------------------------------------------------

@Composable
private fun ToPar(n: Int?, modifier: Modifier = Modifier) {
    val color = when {
        n == null || n == 0 -> MaterialTheme.colorScheme.onSurfaceVariant
        n < 0 -> UnderPar
        else -> OverPar
    }
    Text(formatToPar(n), color = color, fontWeight = FontWeight.Bold, textAlign = TextAlign.End, modifier = modifier)
}

@Composable
fun CourseScreen(prefs: Prefs, nav: Nav, courseId: String) {
    var board by remember { mutableStateOf<Leaderboard?>(null) }
    var meId by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(courseId) {
        try {
            val backend = prefs.backend()
            board = backend.leaderboard(courseId)
            meId = runCatching { backend.me().id }.getOrNull()
        } catch (e: Exception) { error = e.message }
    }
    val b = board
    val today = LocalDate.now().toString()
    AppScaffold(b?.course?.name ?: "Course", nav) {
        item { ErrorText(error) }
        if (b == null) { item { Loading() }; return@AppScaffold }
        item { TournamentBoard(b, meId, today) }
        item { PaperScorecard(b, meId, today) }
    }
}


// ---- settings -----------------------------------------------------------------

@Composable
fun SettingsScreen(prefs: Prefs, nav: Nav, onChanged: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    val uri = LocalUriHandler.current
    val local = prefs.isLocal
    var name by remember { mutableStateOf("") }
    var message by remember { mutableStateOf<String?>(null) }
    var confirmOut by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var groups by remember { mutableStateOf<List<Group>>(emptyList()) }
    var hcpGroup by remember { mutableStateOf<String?>(null) }
    var hcp by remember { mutableStateOf<HandicapInfo?>(null) }
    var showHcp by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }
    var meId by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { runCatching { prefs.backend().me().let { name = it.name; meId = it.id } } }
    LaunchedEffect(reload) {
        try {
            val be = prefs.backend()
            val gs = be.groups()
            groups = gs
            val gid = if (local) LocalBackend.GROUP_ID else featuredIn(gs)?.first?.id ?: gs.firstOrNull()?.id
            hcpGroup = gid
            hcp = gid?.let { be.handicap(it) }
        } catch (e: Exception) { message = e.message }
    }

    AppScaffold("Settings", nav) {
        item {
            SectionCard {
                TextButton(onClick = { nav.push(Screen.HowTo) }) { Text("How to play") }
                // The pages are on the server of the build (web/privacy.html, web/terms.html).
                TextButton(onClick = { uri.openUri("${prefs.serverUrl}/privacy") }) { Text("Privacy policy") }
                TextButton(onClick = { uri.openUri("${prefs.serverUrl}/terms") }) { Text("Terms of use") }
            }
        }
        val h = hcp
        val gid = hcpGroup
        if (h != null && gid != null) item {
            SectionCard("Your handicap: ${h.current}") {
                if (h.suggestion != null) {
                    Text("Suggested: ${h.suggestion.value}. ${h.suggestion.explanation}")
                    if (h.suggestion.value != h.current) {
                        Button(onClick = {
                            scope.launch {
                                runCatching { prefs.backend().setHandicap(gid, h.suggestion.value, "suggestion") }
                                    .onFailure { message = it.message }
                                reload++
                            }
                        }) { Text("Use ${h.suggestion.value}") }
                    }
                } else {
                    Text("Score ${h.needsDays} more day(s) to get a suggested handicap.")
                }
                TextButton(onClick = { showHcp = true }) { Text("Set a different number") }
                Text("Your handicap is your normal day. Lower it to make the game harder. A change starts tomorrow.", style = MaterialTheme.typography.bodySmall)
            }
        }
        // The difficulty of the round. Only the player who started it can change it.
        val round = featuredIn(groups)?.second
        if (round != null && round.status != "finished") item {
            SectionCard("This round: ${round.name}") {
                if (local || round.createdBy == meId) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Scoring.DIFFICULTIES.forEach { d ->
                            val on = d == round.difficulty
                            val pick = {
                                scope.launch {
                                    runCatching { prefs.backend().setDifficulty(round.id, d) }.onFailure { message = it.message }
                                    reload++
                                }
                                Unit
                            }
                            if (on) Button(onClick = pick) { Text(difficultyLabel(d)) }
                            else OutlinedButton(onClick = pick) { Text(difficultyLabel(d)) }
                        }
                    }
                    Text("${difficultyText(round.difficulty)} A change starts tomorrow${if (local) "" else ", for all players"}.",
                        style = MaterialTheme.typography.bodySmall)
                } else {
                    Text("${difficultyText(round.difficulty)} The player who started the round can change it.",
                        style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        item {
            SectionCard("Name") {
                OutlinedTextField(name, { name = it }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(enabled = name.isNotBlank(), onClick = {
                    scope.launch {
                        message = runCatching { prefs.backend().rename(name.trim()) }.fold({ "Saved." }, { it.message })
                    }
                }) { Text("Save") }
            }
        }
        item {
            SectionCard("Play with friends") {
                if (local) {
                    if (prefs.token != null) {
                        Button(onClick = { prefs.mode = "server"; onChanged() }) { Text("Back to group play") }
                    }
                    Button(onClick = { nav.push(Screen.Invite) }) { Text("Invite friends to this round") }
                    OutlinedButton(onClick = { nav.push(Screen.Join(null)) }) { Text("Join a friend's round") }
                    Text("Friends join with a link. Your solo card stays on this phone.", style = MaterialTheme.typography.bodySmall)
                    if (prefs.token == null) {
                        // Advanced: play as a player from another device.
                        var key by remember { mutableStateOf("") }
                        OutlinedTextField(key, { key = it }, label = { Text("I have a player key") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        if (key.isNotBlank()) OutlinedButton(onClick = {
                            scope.launch {
                                runCatching { Api(prefs.serverUrl, key.trim()).me() }
                                    .onSuccess { prefs.signInToServer(key.trim()); onChanged() }
                                    .onFailure { message = it.message }
                            }
                        }) { Text("Sign in with the key") }
                    }
                } else {
                    groups.forEach { g ->
                        TextButton(onClick = { nav.push(Screen.Group(g.id)) }) { Text("Group: ${g.name}") }
                    }
                    Button(onClick = { nav.push(Screen.Invite) }) { Text("Invite friends") }
                    OutlinedButton(onClick = { nav.push(Screen.Join(null)) }) { Text("Join a friend's round") }
                    OutlinedButton(onClick = {
                        clipboard.setText(AnnotatedString(prefs.token.orEmpty()))
                        message = "Player key copied."
                    }) { Text("Copy player key") }
                    Text("This key is your login. Paste it on another device to play as the same person. Keep it private.", style = MaterialTheme.typography.bodySmall)
                    Button(onClick = {
                        scope.launch {
                            runCatching {
                                if (prefs.hasSolo) prefs.mode = "local"
                                else {
                                    prefs.startLocal(name.trim().ifBlank { "Me" }, hcp?.current ?: 60)
                                    prefs.startSoloRound(Catalog.first(context))
                                }
                            }.onSuccess { onChanged() }.onFailure { message = it.message }
                        }
                    }) { Text("Play solo again") }
                }
            }
        }
        val past = groups.flatMap { it.courses }.filter { it.status == "finished" }.sortedByDescending { it.startDate }
        if (past.isNotEmpty()) item {
            SectionCard("Past rounds") {
                past.forEach { c ->
                    Column(Modifier.fillMaxWidth().clickable { nav.push(Screen.Course(c.id)) }.padding(vertical = 6.dp)) {
                        Text(c.name, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                        Text("${fmt(c.startDate)} – ${fmt(c.endDate)}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        item { message?.let { Text(it) } }
        item { TextButton(onClick = { confirmOut = true }) { Text(if (local) "Start over" else "Sign out") } }
        if (!local) item {
            TextButton(onClick = { confirmDelete = true }) { Text("Delete my player", color = MaterialTheme.colorScheme.error) }
        }
    }

    if (showHcp) {
        var value by remember { mutableStateOf(hcp?.current?.toString().orEmpty()) }
        AlertDialog(
            onDismissRequest = { showHcp = false },
            title = { Text("Set handicap") },
            text = {
                OutlinedTextField(value, { value = it.filter(Char::isDigit) }, label = { Text("Handicap") }, singleLine = true, keyboardOptions = num)
            },
            confirmButton = {
                TextButton(enabled = value.isNotBlank() && hcpGroup != null, onClick = {
                    scope.launch {
                        runCatching { prefs.backend().setHandicap(hcpGroup!!, value.toInt(), "manual") }.onFailure { message = it.message }
                        showHcp = false
                        reload++
                    }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showHcp = false }) { Text("Cancel") } },
        )
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Delete my player?") },
            text = {
                Text(
                    "This deletes your player, your scores and your handicaps from the server. You leave all your groups. " +
                        "You cannot get this player back." +
                        if (prefs.hasSolo) " Your solo card stays on this phone." else "",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    scope.launch {
                        runCatching { Api(prefs.serverUrl, prefs.token).deletePlayer() }
                            .onSuccess { prefs.signOut(); onChanged() }
                            .onFailure { message = "Could not delete the player: ${it.message}" }
                    }
                }) { Text("Delete", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancel") } },
        )
    }
    if (confirmOut) {
        AlertDialog(
            onDismissRequest = { confirmOut = false },
            title = { Text(if (local) "Start over?" else "Sign out?") },
            text = {
                Text(
                    if (local) "This deletes your solo scores, handicap and rounds from this phone. It also signs you out of any group."
                    else "Copy your player key first. Without it, you cannot get this player back.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    if (local) prefs.startOver() else prefs.signOut()
                    confirmOut = false
                    onChanged()
                }) { Text(if (local) "Delete and start over" else "Sign out") }
            },
            dismissButton = { TextButton(onClick = { confirmOut = false }) { Text("Cancel") } },
        )
    }
}
