import FamilyControls
import SwiftUI

/// All that is not the scorecard: handicap, this round and its players, the
/// computer, name, reminder, past rounds.
struct SettingsView: View {
    @EnvironmentObject var model: AppModel
    @State private var name = ""
    @State private var message: String?
    @State private var groups: [GolfGroup] = []
    @State private var current: (group: GolfGroup, course: Course)?
    @State private var hcp: HandicapInfo?
    @State private var showHandicap = false
    @State private var handicapText = ""
    @State private var showWhy = false
    @State private var showHowTo = false
    @State private var confirmLeave = false
    @State private var confirmOut = false
    @State private var confirmDelete = false
    @State private var meId: String?
    @State private var difficulty = "normal"

    private var finished: [Course] {
        groups.flatMap(\.courses)
            .filter { $0.status == "finished" && $0.id != current?.course.id }
            .sorted { $0.startDate > $1.startDate }
    }

    var body: some View {
        Form {
            Section {
                Button("How to play") { showHowTo = true }
                // The pages are on the server of the build (web/privacy.html, web/terms.html).
                Link("Privacy policy", destination: model.serverURL.appending(path: "privacy"))
                Link("Terms of use", destination: model.serverURL.appending(path: "terms"))
            }

            if let h = hcp {
                Section {
                    if let s = h.suggestion {
                        Text("Suggested: **\(s.value)**. \(s.explanation)")
                        if s.value != h.current {
                            Button("Use \(s.value)") { Task { await setHandicap(s.value, source: "suggestion") } }
                        }
                    } else {
                        Text("Score \(h.suggestionNeedsDays) more day(s) to get a suggested handicap.")
                            .foregroundStyle(.secondary)
                    }
                    Button("Set a different number") {
                        handicapText = "\(h.current)"
                        showHandicap = true
                    }
                } header: {
                    Text("Your handicap: \(h.current)")
                } footer: {
                    Text("Your handicap is your normal day. Lower it to make the game harder. A change starts tomorrow.")
                }
            }

            roundSection

            Section {
                Button("Use on your computer") { model.sheet = .computer }
            } footer: {
                Text("See your hole, your target and the leaderboard on \(model.serverURL.host ?? "phonegolf.com"), with no pickup of your phone.")
            }

            Section("Name") {
                TextField("Name", text: $name)
                Button("Save name") {
                    Task {
                        do {
                            _ = try await model.backend.rename(name.trimmingCharacters(in: .whitespaces))
                            message = "Saved."
                        } catch { message = error.localizedDescription }
                    }
                }
                .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
            }

            Section {
                Toggle("Daily reminder", isOn: $model.reminderOn)
                if model.reminderOn {
                    Picker("Time", selection: $model.reminderHour) {
                        ForEach(5..<13) { h in Text("\(h):00").tag(h) }
                    }
                }
            } header: {
                Text("Reminder")
            } footer: {
                Text("A notification each morning to mark your card for yesterday.")
            }

            Section("Screen Time") {
                LabeledContent("Access", value: model.screenTimeStatus == .approved ? "Allowed" : "Not allowed")
                if model.screenTimeStatus != .approved {
                    Button("Allow Screen Time") { Task { await model.requestScreenTime() } }
                }
                Button("Why do I type my score?") { showWhy = true }
            }

            if !finished.isEmpty {
                Section("Past rounds") {
                    ForEach(finished) { c in
                        NavigationLink(value: Route.course(c.id)) {
                            VStack(alignment: .leading) {
                                Text(c.name)
                                Text("\(Fmt.pretty(c.startDate)) – \(Fmt.pretty(c.endDate))")
                                    .font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }

            if let message { Section { Text(message) } }

            if !model.isLocal {
                Section {
                    Button("Copy player key") {
                        UIPasteboard.general.string = model.token
                        message = "Player key copied."
                    }
                } header: {
                    Text("Advanced")
                } footer: {
                    Text("The key is your login. To play as the same person on a different phone, paste the key there. Keep it private.")
                }
            }

            #if DEBUG
            Section("Debug") {
                LabeledContent("Server", value: model.serverURL.absoluteString)
                LabeledContent("Invite links", value: model.serverURL.host ?? "")
            }
            #endif

            Section {
                Button(model.isLocal ? "Start over" : "Sign out", role: .destructive) { confirmOut = true }
                if !model.isLocal {
                    Button("Delete my player", role: .destructive) { confirmDelete = true }
                }
            }
        }
        .navigationTitle("Settings")
        .task { await load() }
        .onChange(of: model.sheet == nil) { closed in if closed { Task { await load() } } }
        .sheet(isPresented: $showWhy) { WhyTypeSheet() }
        .sheet(isPresented: $showHowTo) { HowToPlaySheet() }
        .alert("Set handicap", isPresented: $showHandicap) {
            TextField("Handicap", text: $handicapText).keyboardType(.numberPad)
            Button("Save") { if let v = Int(handicapText) { Task { await setHandicap(v, source: "manual") } } }
            Button("Cancel", role: .cancel) {}
        }
        .confirmationDialog("Leave \(current?.course.name ?? "this round")?", isPresented: $confirmLeave, titleVisibility: .visible) {
            Button("Leave", role: .destructive) { Task { await leave() } }
        } message: {
            Text("Your scores stay, but you leave the leaderboard. You can join again with the invite link.")
        }
        .confirmationDialog(model.isLocal ? "Start over?" : "Sign out?", isPresented: $confirmOut, titleVisibility: .visible) {
            if model.isLocal {
                Button("Delete and start over", role: .destructive) { model.startOver() }
            } else {
                Button("Sign out", role: .destructive) { model.signOut() }
            }
        } message: {
            Text(model.isLocal
                 ? "This deletes your scores, handicap and rounds from this phone."
                 : "Copy your player key first (Advanced). Without it, you cannot get this player back.")
        }
        .confirmationDialog("Delete my player?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await deletePlayer() } }
        } message: {
            Text("This deletes your player, your scores and your handicaps from the server. You leave all your rounds. You cannot get this player back."
                 + (model.hasSolo ? " Your solo card stays on this phone." : ""))
        }
    }

    /// The round on the home screen: the players, the invite, and how to leave it.
    @ViewBuilder private var roundSection: some View {
        if let c = current {
            Section {
                if c.course.status != "finished", model.isLocal || c.course.createdBy == meId {
                    Picker("Difficulty", selection: $difficulty) {
                        ForEach(Scoring.difficulties, id: \.self) { d in
                            Text(Difficulty.label(d)).tag(d)
                        }
                    }
                    .onChange(of: difficulty) { d in
                        guard d != (c.course.difficulty ?? "normal") else { return }
                        Task { await setDifficulty(d, course: c.course) }
                    }
                } else {
                    LabeledContent("Difficulty", value: (c.course.difficulty ?? "normal").capitalized)
                }
                if !model.isLocal {
                    ForEach(c.group.members) { m in
                        LabeledContent(m.name, value: "handicap \(m.handicap)")
                    }
                }
                if c.course.status != "finished" {
                    Button(model.isLocal ? "Invite friends" : "Invite more friends") { model.sheet = .invite }
                }
                if !model.isLocal {
                    Button("Leave this round", role: .destructive) { confirmLeave = true }
                }
            } header: {
                Text("This round: \(c.course.name)")
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    Text("\(Difficulty.text(c.course.difficulty)) A change starts tomorrow\(model.isLocal ? "" : ", for all players").")
                    if model.isLocal {
                        Text("You play solo. All your scores stay on this phone. To invite friends, your round goes to the Phone Golf server.")
                    }
                }
            }
        }
        if model.isLocal, model.token != nil {
            Section {
                Button("Back to your shared round") { if let t = model.token { model.playWithGroup(token: t) } }
            }
        } else if !model.isLocal, model.hasSolo {
            Section {
                Button("Back to your solo card") { model.playSolo() }
            } footer: {
                Text("Your solo card is on this phone. Your shared round stays on the server.")
            }
        }
    }

    private func load() async {
        let backend = model.backend
        if let me = try? await backend.me() { name = me.name; meId = me.id }
        groups = (try? await backend.groups()) ?? []
        current = Featured.pick(groups)
        difficulty = current?.course.difficulty ?? "normal"
        if let g = current?.group ?? groups.first { hcp = try? await backend.handicap(groupId: g.id) } else { hcp = nil }
    }

    private func setDifficulty(_ value: String, course: Course) async {
        do {
            try await model.backend.setDifficulty(courseId: course.id, difficulty: value)
            await load()
        } catch {
            message = error.localizedDescription
            difficulty = course.difficulty ?? "normal"
        }
    }

    private func setHandicap(_ value: Int, source: String) async {
        guard let g = current?.group ?? groups.first else { return }
        do {
            try await model.backend.setHandicap(groupId: g.id, value: value, source: source)
            await load()
        } catch {
            message = error.localizedDescription
        }
    }

    private func leave() async {
        guard let g = current?.group else { return }
        do {
            try await model.backend.leaveGroup(g.id)
            if model.hasSolo { model.playSolo() } else { await load() }
        } catch {
            message = error.localizedDescription
        }
    }

    private func deletePlayer() async {
        do {
            try await model.api.deletePlayer()
            model.signOut()
        } catch {
            message = "Could not delete the player: \(error.localizedDescription)"
        }
    }
}
