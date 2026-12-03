package com.phonegolf.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.phonegolf.app.Layout
import com.phonegolf.app.Scoring

/** The list of courses. A tap on a course picks it and closes the list. */
@Composable
fun CoursePickerDialog(layouts: List<Layout>, selected: Layout?, onPick: (Layout) -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Pick a course") },
        text = {
            LazyColumn(Modifier.heightIn(max = 480.dp)) {
                items(layouts, key = { it.id }) { l ->
                    Row(
                        Modifier.fillMaxWidth().clickable { onPick(l) }.padding(vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        RadioButton(selected = l.id == selected?.id, onClick = { onPick(l) })
                        Column(Modifier.weight(1f)) {
                            Text(l.name, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                            Text(l.detail, style = MaterialTheme.typography.bodySmall)
                        }
                        Text("par ${l.par}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

/** The course on the first screen: a cream plaque on the board. A tap opens the list. */
@Composable
fun CoursePlaque(layout: Layout, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("COURSE", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.5.sp)
        Row(
            Modifier.fillMaxWidth().padding(top = 4.dp).background(Golf.Plaque, RoundedCornerShape(6.dp))
                .clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(layout.name, color = Golf.PlaqueInk, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                Text("${layout.detail} · par ${layout.par}", color = Golf.PaperMuted, fontSize = 12.sp)
            }
            Text("›", color = Golf.PaperMuted, fontSize = 24.sp)
        }
    }
}

fun difficultyLabel(d: String) = d.replaceFirstChar { it.uppercase() }

/** The text that tells the rule of a difficulty. The same text as on iOS and the web. */
fun difficultyText(d: String) =
    "${difficultyLabel(d)}: a par 5 is your handicap, a par 4 is ${Scoring.targetPercent(4, d)}% of it and a par 3 is ${Scoring.targetPercent(3, d)}%."
