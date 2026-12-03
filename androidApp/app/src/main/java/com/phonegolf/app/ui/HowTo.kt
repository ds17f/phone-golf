package com.phonegolf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.phonegolf.app.Scoring

/** How to play. The same text as "How it works" on the homepage (web/app.js). Settings opens it. */
@Composable
fun HowToScreen(nav: Nav) {
    AppScaffold("How to play", nav) {
        item {
            HowSection("Our goal") {
                Text("Most of us pick up our phones too often. A normal day can have 80 unlocks or more. Many of them are a habit, not a need.")
                Text("A promise to yourself is easy to break. A game is easier to keep. Phone Golf gives each day a target and a scorecard. If you want, it also gives you friends on a leaderboard.")
                Text("The goal is not zero. The goal is fewer unlocks than your normal day, one hole at a time.", fontWeight = FontWeight.SemiBold)
            }
        }
        item {
            HowSection("How it works") {
                Step(1, "Pick a course.", "A round is 18 days on a golf course, for example Rock Beach or St Stephens. Each day is one hole, with the par of the real hole.")
                Step(2, "Type your normal day.", "This is the number of unlocks on a normal day for you. It is your handicap. The app counts your unlocks, so it can suggest the number.")
                Step(3, "Play the hole.", "A par 5 is your normal day. A shorter hole asks for less: a par 4 is 90% of it, and a par 3 is 80%. Each day asks you to do a bit better than normal.")
                Step(4, "Score the hole.", "The scorecard shows the real count of each day. Each hole scores from −2 to +2 against your target. The lowest total wins.")
            }
        }
        item {
            HowSection("Scoring") {
                Column(
                    Modifier.fillMaxWidth()
                        .background(Golf.Paper, RoundedCornerShape(6.dp))
                        .border(1.dp, Golf.PaperLine, RoundedCornerShape(6.dp))
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    val pill = RoundedCornerShape(50)
                    ScoreRow({ Mark("6", Golf.Red, pill, true) }, "Eagle, −2", "25% or more under the target")
                    ScoreRow({ Mark("8", Golf.Red, pill, false) }, "Birdie, −1", "Under the target")
                    ScoreRow({ Mark("9", Golf.PaperInk, null, false) }, "Par, 0", "On the target")
                    ScoreRow({ Mark("10", Golf.PaperInk, RectangleShape, false) }, "Bogey, +1", "Over the target")
                    ScoreRow({ Mark("12", Golf.PaperInk, RectangleShape, true) }, "Double bogey, +2", "25% or more over the target")
                    Text("The example has a target of 9. Red means under par, as in golf.", color = Golf.PaperMuted, fontSize = 12.sp)
                }
            }
        }
        item {
            HowSection("Difficulty") {
                Text("Each round has a difficulty. The player who starts the round can change it in Settings. A change starts tomorrow, for all players.")
                Scoring.DIFFICULTIES.forEach { d ->
                    Text("${difficultyLabel(d)}: a par 3 is ${Scoring.targetPercent(3, d)}% of your handicap, a par 4 is ${Scoring.targetPercent(4, d)}%, and a par 5 is 100%.")
                }
            }
        }
        item {
            HowSection("Play with friends") {
                Text("Send the invite link of your round. Your friends join your round, also after hole 1. A player with 10 unlocks a day and a player with 80 play on equal terms, because each hole scores against your own target.")
                Text("Golf uses the honor system, and Phone Golf does too. Each player keeps a true card.")
            }
        }
        item {
            HowSection("On Android") {
                Text("The app counts your unlocks. You type nothing. It needs the \"Usage access\" permission.")
                Text("To make the game harder, lower your handicap in Settings. A change starts tomorrow.")
            }
        }
    }
}

@Composable
private fun HowSection(title: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(title, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 22.sp,
            color = MaterialTheme.colorScheme.onSurface)
        content()
    }
}

@Composable
private fun Step(n: Int, title: String, text: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(30.dp).background(Golf.Green, CircleShape), contentAlignment = Alignment.Center) {
            Text("$n", color = Golf.Gold, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 16.sp)
        }
        Column {
            Text(title, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(text)
        }
    }
}

@Composable
private fun ScoreRow(mark: @Composable () -> Unit, name: String, rule: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.width(30.dp), contentAlignment = Alignment.Center) { mark() }
        Column {
            Text(name, color = Golf.PaperInk, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            Text(rule, color = Golf.PaperMuted, fontSize = 12.sp)
        }
    }
}
