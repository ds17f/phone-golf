import DeviceActivity
import FamilyControls
import SwiftUI

enum Route: Hashable {
    case course(String)
    case settings
}

/// The round that the app shows. A player plays one round at a time.
enum Featured {
    /// The active course. If there is none, the next course. If there is none, the last course.
    static func pick(_ groups: [GolfGroup]) -> (group: GolfGroup, course: Course)? {
        let all = groups.flatMap { g in g.courses.map { (group: g, course: $0) } }
        if let c = all.filter({ $0.course.status == "active" }).max(by: { $0.course.startDate < $1.course.startDate }) { return c }
        if let c = all.filter({ $0.course.status == "upcoming" }).min(by: { $0.course.startDate < $1.course.startDate }) { return c }
        return all.filter { $0.course.status == "finished" }.max { $0.course.startDate < $1.course.startDate }
    }

    /// Finished holes that the player did not sign for. The latest hole is first.
    static func unsigned(_ holes: [HoleResult], today: String, except: Set<String> = []) -> [HoleResult] {
        holes
            .filter { $0.date < today && $0.gross == nil && !except.contains($0.date) }
            .sorted { $0.date > $1.date }
    }
}

/// The home screen: the scoreboard strip and the scorecard of the current round.
///
/// With Screen Time access, iOS draws the round (the report extension): the
/// card shows the pickups of each day, and the player types nothing to see
/// them. The app cannot read those numbers. For a group, the player signs the
/// card: the player types each count, and then the server has it.
struct RoundView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var loaded = false
    @State private var group: GolfGroup?
    @State private var board: Leaderboard?
    @State private var meId: String?
    @State private var error: String?
    @State private var sign: SignTarget?
    @State private var pickCourse = false
    @State private var busy = false
    /// Changes when the round data changes. iOS then draws the report again.
    @State private var specVersion = 0
    /// Changes with specVersion. It changes the filter of the report a little,
    /// because iOS draws a report again only for a new filter.
    @State private var reportRefresh = 0
    /// The time of the last load from the server, for the Refresh line.
    @State private var updated: Date?
    @State private var refreshing = false

    private var today: String { Fmt.day(Date()) }
    private var myCard: PlayerCard? { board?.leaderboard.first { $0.playerId == meId } }
    private var unsigned: [HoleResult] { Featured.unsigned(myCard?.holes ?? [], today: today) }

    /// The round that iOS draws, or nil when the app draws the round.
    private var liveBoard: Leaderboard? {
        guard model.screenTimeStatus == .approved, let b = board, b.course.status != "upcoming" else { return nil }
        return b
    }

    var body: some View {
        Group {
            if let b = liveBoard {
                let days = PickupsFilter.days(from: b.course.startDate, to: min(today, b.course.endDate), refresh: reportRefresh)
                VStack(spacing: 0) {
                    DeviceActivityReport(.strip, filter: days)
                        .frame(height: 116)
                        .id(specVersion)
                    signArea(b)
                        .padding(.horizontal)
                        .padding(.bottom, 12)
                    DeviceActivityReport(.scorecard, filter: days)
                        .id(specVersion)
                    // The bottom of the screen is from the app, not from the report,
                    // so that the swipe up that closes the app works.
                    bottomBar(b)
                }
            } else {
                scroll
            }
        }
        .background(Color(.systemGroupedBackground))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text("Phone Golf").font(.system(size: 19, weight: .bold, design: .serif))
            }
            ToolbarItem(placement: .navigationBarLeading) {
                // Friends join with a link. A solo round goes online first.
                if let b = board, b.course.status != "finished" {
                    Button { model.sheet = .invite } label: {
                        Label("Invite", systemImage: "person.badge.plus").labelStyle(.titleAndIcon)
                            .font(.subheadline.bold())
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Golf.green)
                }
            }
            ToolbarItem(placement: .navigationBarTrailing) {
                NavigationLink(value: Route.settings) { Image(systemName: "gearshape") }
                    .accessibilityLabel("Settings")
            }
        }
        .navigationDestination(for: Route.self) { route in
            switch route {
            case .course(let id): CourseView(courseId: id)
            case .settings: SettingsView()
            }
        }
        .sheet(item: $sign) { target in
            SignCardSheet(holes: (myCard?.holes ?? []).filter { target.dates.contains($0.date) }) { await load() }
                .environmentObject(model)
        }
        .sheet(isPresented: $pickCourse) {
            CoursePickerSheet(
                title: "Next round",
                footer: model.isLocal ? "One hole is one day. Hole 1 is today."
                    : "One hole is one day. Hole 1 is today. The players of your last round are in it.",
                onPick: newRound)
        }
        // An invite or a new round from a sheet: show the round now.
        .onChange(of: model.sheet == nil) { closed in if closed { Task { await load() } } }
        .task { await load() }
        .onChange(of: scenePhase) { phase in
            if phase == .active { Task { await load() } }
        }
    }

    // MARK: Parts

    /// The holes that the sign table shows: each finished hole with no
    /// signature, and the hole of today. They are in hole order.
    private var toSign: [HoleResult] {
        let open = Set(unsigned.map(\.date))
        return (myCard?.holes ?? []).filter { open.contains($0.date) || $0.date == today }
    }

    /// Between the strip and the card: the button to sign the card.
    @ViewBuilder private func signArea(_ b: Leaderboard) -> some View {
        let todayHole = myCard?.holes.first { $0.date == today }
        if !unsigned.isEmpty {
            signButton
        } else if let t = todayHole, t.gross == nil {
            Button("Sign for today") { sign = SignTarget(dates: [t.date]) }
                .buttonStyle(GolfButtonStyle())
        } else if let t = todayHole {
            // Today has a signature, but the count can be higher now.
            Button("Sign for today again") { sign = SignTarget(dates: [t.date]) }
                .font(.subheadline)
        }
    }

    /// Below the report: the next round, and one line that explains the grey scores.
    @ViewBuilder private func bottomBar(_ b: Leaderboard) -> some View {
        VStack(spacing: 8) {
            if let error { Text(error).font(.footnote).foregroundStyle(.red) }
            if b.course.status == "finished" {
                newRoundButton
            } else {
                Text("Grey scores are from Screen Time. Sign for them to make them official.")
                    .font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
            }
            // The report is not in a scroll area, so a pull down cannot refresh it.
            if !model.isLocal {
                HStack(spacing: 8) {
                    if let updated {
                        Text("Updated \(updated.formatted(date: .omitted, time: .shortened))")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Button {
                        Task {
                            refreshing = true
                            await load()
                            refreshing = false
                        }
                    } label: {
                        if refreshing { ProgressView().controlSize(.small) } else { Label("Refresh", systemImage: "arrow.clockwise") }
                    }
                    .font(.caption.bold())
                    .disabled(refreshing)
                }
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
        .background(Color(.systemGroupedBackground))
    }

    /// The player makes the scores official: the player types each count.
    private var signButton: some View {
        Button(unsigned.count == 1 ? "Sign your card · 1 hole" : "Sign your card · \(unsigned.count) holes") {
            sign = SignTarget(dates: toSign.map(\.date))
        }
        .buttonStyle(GolfButtonStyle())
    }

    private var newRoundButton: some View {
        Button("Play the next round") { pickCourse = true }
            .buttonStyle(GolfButtonStyle())
            .disabled(busy)
    }

    /// The round as the app draws it: only the scores that the player typed.
    private var scroll: some View {
        ScrollView {
            VStack(spacing: 16) {
                if let error { Text(error).font(.footnote).foregroundStyle(.red) }
                if let b = board {
                    ScoreStrip(course: b.course, card: myCard, today: today)
                    action(b)
                    PaperScorecard(board: b, meId: meId, today: today) { sign = SignTarget(dates: [$0.date]) }
                    if b.leaderboard.count > 1 {
                        TournamentBoard(board: b, meId: meId, today: today)
                    }
                } else if loaded {
                    noRound
                } else if error == nil {
                    ProgressView().padding(40)
                }
            }
            .padding()
        }
        .refreshable { await load() }
    }

    /// The one button below the strip. It depends on the state of the round.
    @ViewBuilder private func action(_ b: Leaderboard) -> some View {
        switch b.course.status {
        case "active":
            if !unsigned.isEmpty {
                signButton
            } else if myCard != nil {
                Button("See today so far") { sign = SignTarget(dates: [today]) }
                    .font(.subheadline)
            }
        case "finished":
            if !unsigned.isEmpty { signButton }
            newRoundButton
        default:
            // A solo round can start today. The player does not wait for the first day.
            if model.isLocal {
                Button("Tee off today") {
                    Task {
                        try? await LocalBackend.shared.moveCourse(b.course.id, startDate: today)
                        await load()
                    }
                }
                .buttonStyle(GolfButtonStyle())
            }
        }
    }

    @ViewBuilder private var noRound: some View {
        VStack(spacing: 12) {
            Image(systemName: "flag.fill").font(.system(size: 40)).foregroundStyle(Golf.green)
            Text("No round is on.").foregroundStyle(.secondary)
            if !model.isLocal && group == nil && model.hasSolo {
                Button("Back to your solo card") { model.playSolo() }.buttonStyle(GolfButtonStyle())
            } else {
                Button("Tee off") { pickCourse = true }
                    .buttonStyle(GolfButtonStyle())
                    .disabled(busy)
            }
            Button("Join a friend's round") { model.sheet = .join(nil) }
        }
        .padding(.top, 60)
    }

    // MARK: Data

    private func load() async {
        do {
            let backend = model.backend
            let groups = try await backend.groups()
            meId = try await backend.me().id
            let pick = Featured.pick(groups)
            group = pick?.group ?? groups.first
            board = try await pick.asyncMap { try await backend.leaderboard(courseId: $0.course.id) }
            error = nil
            loaded = true
            updated = Date()
            shareRound()
        } catch {
            self.error = model.isLocal ? error.localizedDescription : "Could not reach the server: \(error.localizedDescription)"
        }
    }

    /// Gives the round to the report extension. The extension adds the pickups.
    private func shareRound() {
        guard let board else { return }
        let spec = CardSpec(board: board, meId: meId, today: today, solo: model.isLocal)
        spec.save()
        // Draw the report again only when the round is different.
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let v = (try? encoder.encode(spec))?.hashValue ?? 0
        if v != specVersion {
            specVersion = v
            reportRefresh = (reportRefresh + 1) % 30
        }
    }

    /// The next round on this course, from today. A shared round keeps its players.
    private func newRound(_ layout: Layout) async throws {
        busy = true
        defer { busy = false }
        if let groupId = model.isLocal ? LocalBackend.groupId : group?.id {
            _ = try await model.backend.createCourse(groupId: groupId, layout: layout, startDate: today)
        } else {
            // On the server with no round: a new round. The handicap is for a normal
            // day of 80. The player can change it in Settings.
            _ = try await model.api.startRound(layout: layout.id, startDate: today, handicap: layout.handicap(normalDay: 80))
        }
        await load()
    }
}

private extension Optional {
    func asyncMap<T>(_ f: (Wrapped) async throws -> T) async rethrows -> T? {
        guard let v = self else { return nil }
        return try await f(v)
    }
}
