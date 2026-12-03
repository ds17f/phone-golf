import SwiftUI

/// How to play. The same text as "How it works" on the homepage (web/app.js).
/// Settings and the first screen open it.
struct HowToPlaySheet: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    section("Our goal") {
                        Text("Most of us pick up our phones too often. A normal day can have 80 pickups or more. Many of them are a habit, not a need.")
                        Text("A promise to yourself is easy to break. A game is easier to keep. Phone Golf gives each day a target and a scorecard. If you want, it also gives you friends on a leaderboard.")
                        Text("**The goal is not zero.** The goal is fewer pickups than your normal day, one hole at a time.")
                    }

                    section("How it works") {
                        step(1, "Pick a course.", "A round is 18 days on a golf course, for example Rock Beach or St Stephens. Each day is one hole, with the par of the real hole.")
                        step(2, "Type your normal day.", "This is the number of pickups on a normal day for you. It is your handicap.")
                        step(3, "Play the hole.", "A par 5 is your normal day. A shorter hole asks for less: a par 4 is 90% of it, and a par 3 is 80%. Each day asks you to do a bit better than normal.")
                        step(4, "Score the hole.", "The scorecard shows the real count of each day. Each hole scores from −2 to +2 against your target. The lowest total wins.")
                    }

                    section("Scoring") {
                        VStack(alignment: .leading, spacing: 10) {
                            score("6", circle: true, double: true, "Eagle, −2", "25% or more under the target")
                            score("8", circle: true, double: false, "Birdie, −1", "Under the target")
                            score("9", circle: nil, double: false, "Par, 0", "On the target")
                            score("10", circle: false, double: false, "Bogey, +1", "Over the target")
                            score("12", circle: false, double: true, "Double bogey, +2", "25% or more over the target")
                            Text("The example has a target of 9. Red means under par, as in golf.")
                                .font(.caption).foregroundStyle(Golf.paperMuted)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Golf.paper, in: RoundedRectangle(cornerRadius: 6))
                        .overlay(RoundedRectangle(cornerRadius: 6).stroke(Golf.paperLine, lineWidth: 1))
                    }

                    section("Difficulty") {
                        Text("Each round has a difficulty. The player who starts the round can change it in Settings. A change starts tomorrow, for all players.")
                        ForEach(Difficulty.all, id: \.self) { d in
                            Text("**\(Difficulty.label(d)).** A par 3 is \(Difficulty.percent(par: 3, difficulty: d))% of your handicap, a par 4 is \(Difficulty.percent(par: 4, difficulty: d))%, and a par 5 is 100%.")
                        }
                        Text("To make the game harder for you only, lower your handicap in Settings.")
                    }

                    section("Play with friends") {
                        Text("Tap **Invite** on the round and send the link. Your friends join your round, also after hole 1. A player with 10 pickups a day and a player with 80 play on equal terms, because each hole scores against your own target.")
                        Text("Golf uses the honor system, and Phone Golf does too. Each player keeps a true card.")
                    }

                    section("On iPhone") {
                        Text("iPhone counts pickups, not unlocks. iOS shows your pickups on the card. Apple does not let an app read Screen Time data. Thus, in a round with friends, you type each count to sign your card.")
                        Text("On a computer, open **Use on your computer** in Settings. You see the hole and the target of today, and you do not pick up your phone to look.")
                    }
                }
                .padding()
            }
            .navigationTitle("How to play")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.system(size: 22, weight: .bold, design: .serif))
            content()
        }
    }

    private func step(_ n: Int, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text("\(n)")
                .font(.system(size: 16, weight: .bold, design: .serif))
                .foregroundStyle(Golf.gold)
                .frame(width: 30, height: 30)
                .background(Golf.green, in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 17, weight: .bold, design: .serif))
                Text(text)
            }
        }
    }

    private func score(_ n: String, circle: Bool?, double: Bool, _ name: String, _ rule: String) -> some View {
        HStack(spacing: 12) {
            ScoreMarkView(text: n, color: circle == true ? Golf.red : Golf.paperInk, circle: circle, double: double)
                .frame(width: 30)
            VStack(alignment: .leading, spacing: 0) {
                Text(name).font(.subheadline.bold())
                Text(rule).font(.caption).foregroundStyle(Golf.paperMuted)
            }
            .foregroundStyle(Golf.paperInk)
        }
    }
}
