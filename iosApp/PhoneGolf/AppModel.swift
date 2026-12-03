import Combine
import FamilyControls
import Foundation
import UserNotifications

@MainActor
final class AppModel: ObservableObject {
    enum AppSheet: Identifiable {
        case invite
        case join(String?)
        case computer

        var id: String {
            switch self {
            case .invite: return "invite"
            case .join(let c): return "join-\(c ?? "")"
            case .computer: return "computer"
            }
        }
    }

    @Published var token: String? {
        didSet { UserDefaults.standard.set(token, forKey: "token") }
    }
    /// "server" (play with a group) or "local" (solo, no server).
    @Published var mode: String {
        didSet { UserDefaults.standard.set(mode, forKey: "mode") }
    }
    /// The sheet over the whole app: invite friends, join a round, use on a computer.
    /// It is here, not on a screen, because a change of mode makes the round screen again.
    @Published var sheet: AppSheet?
    @Published var screenTimeStatus: AuthorizationStatus = AuthorizationCenter.shared.authorizationStatus
    @Published var reminderOn: Bool {
        didSet { UserDefaults.standard.set(reminderOn, forKey: "reminderOn"); Task { await updateReminder() } }
    }
    @Published var reminderHour: Int {
        didSet { UserDefaults.standard.set(reminderHour, forKey: "reminderHour"); Task { await updateReminder() } }
    }

    init() {
        let d = UserDefaults.standard
        token = d.string(forKey: "token")
        // Solo is the default. A player from an older version who has a key stays in group mode.
        mode = d.string(forKey: "mode") ?? (d.string(forKey: "token") != nil ? "server" : "local")
        // An older version kept a server address that the player typed. The
        // build sets the server now (Debug: dev.phonegolf.com, Release: phonegolf.com).
        d.removeObject(forKey: "serverURL")
        reminderOn = d.object(forKey: "reminderOn") as? Bool ?? true
        reminderHour = d.object(forKey: "reminderHour") as? Int ?? 9

        // iOS does not always know the status when the app starts. It reports the
        // status a moment later, so the model follows each change.
        statusWatch = AuthorizationCenter.shared.$authorizationStatus
            .receive(on: DispatchQueue.main)
            .sink { [weak self] status in
                self?.screenTimeStatus = status
                if status == .approved { UserDefaults.standard.set(true, forKey: "screenTimeAllowed") }
            }
        // The player gave access before. Ask iOS again: it answers with no prompt.
        if d.bool(forKey: "screenTimeAllowed"), screenTimeStatus != .approved {
            Task { await requestScreenTime() }
        }
    }

    private var statusWatch: AnyCancellable?

    /// The Phone Golf server of this build. Config/Debug.xcconfig and Config/Release.xcconfig set it.
    let serverURL: URL = {
        let s = Bundle.main.object(forInfoDictionaryKey: "PGApiBaseURL") as? String
        return s.flatMap(URL.init(string:)) ?? URL(string: "https://phonegolf.com")!
    }()

    /// The host of the invite links. Universal Links open the app for this host.
    let linkHost: String = Bundle.main.object(forInfoDictionaryKey: "PGLinkHost") as? String ?? "phonegolf.com"

    var api: Api { Api(baseURL: serverURL, token: token) }

    /// The link that a friend taps to join the round of this group.
    /// The invite link: the round on the server of this build. The server
    /// gives the web page of the link, and its QR code.
    func inviteURL(_ group: GolfGroup) -> URL {
        serverURL.appendingPathComponent("r/\(group.inviteCode)")
    }

    /// The QR code of the invite link, as a PNG from the server.
    func inviteQR(_ group: GolfGroup) -> URL {
        serverURL.appendingPathComponent("r/\(group.inviteCode)/qr.png")
    }

    /// The invite code in a link (https://phonegolf.com/r/ABC234, phonegolf://r/ABC234) or in typed text.
    /// The link can be inside other text, for example a message from a friend.
    static func inviteCode(in text: String) -> String? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let r = t.range(of: #"(?:^|/|phonegolf:/*)r/([A-Za-z0-9]{4,12})\b"#, options: .regularExpression) {
            let link = t[r]
            return link[link.index(link.lastIndex(of: "/")!, offsetBy: 1)...].uppercased()
        }
        let code = t.uppercased().filter { $0.isLetter || $0.isNumber }
        return code.count >= 4 && code.count <= 12 ? code : nil
    }

    /// An invite link opened the app.
    func open(_ url: URL) {
        if let code = Self.inviteCode(in: url.absoluteString) { sheet = .join(code) }
    }

    var isLocal: Bool { mode == "local" }

    var isSignedIn: Bool { isLocal ? LocalBackend.exists : token != nil }

    /// The server in group mode, or this phone in solo mode.
    var backend: any Backend { isLocal ? LocalBackend.shared : api }

    /// True when this phone has a solo card.
    var hasSolo: Bool { LocalBackend.exists }

    /// Quick start: a solo player and a round on this course that starts today. No server.
    func startSolo(name: String = "Me", handicap: Int, layout: Layout) async throws {
        try LocalBackend.create(name: name, handicap: handicap)
        _ = try await LocalBackend.shared.createCourse(groupId: LocalBackend.groupId, layout: layout, startDate: Fmt.day(Date()))
        mode = "local"
    }

    /// Changes to the shared round with this player key. The solo card stays on the phone.
    func playWithGroup(token: String) {
        self.token = token
        mode = "server"
    }

    /// The player key on the server. Makes a player when there is none.
    private func ensurePlayer(name: String) async throws -> String {
        if let token {
            do {
                _ = try await Api(baseURL: serverURL, token: token).me()
                return token
            } catch let e as ApiError where e.status == 401 {
                // The server does not know this key (for example, a different server). Make a new player.
            }
        }
        let (_, t) = try await Api(baseURL: serverURL, token: nil).createPlayer(name: name)
        // Keep the key now. If the next step fails, a second try uses the same player.
        token = t
        return t
    }

    /// Puts the solo round on the server, so that friends can join it and the
    /// website can show it. The holes, the start day and the handicap stay. The
    /// counts that the player typed go too. Pickups that only Screen Time has
    /// show in grey until the player signs for them. The solo card stays on the phone.
    ///
    /// If the player has a round on the server that is not finished, the app
    /// uses it: the link that friends have stays good. Each step can run again:
    /// after an error, a second try uses the same player and the same round, and
    /// sends the counts that are not on the server yet.
    func goOnline(name: String) async throws {
        guard let round = try await LocalBackend.shared.export() else {
            throw ApiError(status: 400, message: "Tee off first. Then you can invite friends.")
        }
        let key = try await ensurePlayer(name: name)
        let server = Api(baseURL: serverURL, token: key)
        let me = try await server.me()
        if me.name != name { _ = try? await server.rename(name) }
        let courseId: String
        if let open = Featured.pick(try await server.groups()), open.course.status != "finished" {
            courseId = open.course.id
        } else {
            // The server makes the round and leaves the other open rounds (one round at a time).
            courseId = try await server.startRound(layout: round.layout.id, startDate: round.startDate, handicap: round.handicap,
                                                   difficulty: round.difficulty).1.id
        }
        // The typed counts of the days of the round that the server does not have.
        let board = try await server.leaderboard(courseId: courseId)
        let card = board.leaderboard.first { $0.playerId == me.id }
        let missing = Set((card?.holes ?? []).filter { $0.gross == nil }.map(\.date))
        for s in round.scores where missing.contains(s.date) {
            try await server.putScore(date: s.date, count: s.count)
        }
        playWithGroup(token: key)
    }

    /// Joins the round of an invite. A player plays one round at a time, thus the
    /// player leaves each other round that is not finished.
    func join(code: String, name: String, handicap: Int) async throws {
        let key = try await ensurePlayer(name: name)
        let server = Api(baseURL: serverURL, token: key)
        // The server leaves the other open rounds (one round at a time).
        _ = try await server.joinGroup(code: code, handicap: handicap)
        playWithGroup(token: key)
    }

    /// Goes back to the solo card. Does not sign out of the server.
    func playSolo() {
        mode = "local"
    }

    /// Group mode: forgets the player key. Goes back to the solo card if there is one.
    func signOut() {
        token = nil
        mode = "local"
    }

    /// Deletes the solo card and forgets the player key. The app shows the first screen again.
    func startOver() {
        LocalBackend.delete()
        token = nil
        mode = "local"
    }

    // MARK: Screen Time

    /// Asks for Screen Time access for this person (not a child). Needed to show the pickups report.
    func requestScreenTime() async {
        do {
            try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
        } catch {
            // The user said no, or the device does not support it. Manual entry still works.
        }
        screenTimeStatus = AuthorizationCenter.shared.authorizationStatus
        if screenTimeStatus == .approved { UserDefaults.standard.set(true, forKey: "screenTimeAllowed") }
    }

    // MARK: Daily reminder

    static let reminderId = "daily-score-reminder"

    func updateReminder() async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [Self.reminderId])
        guard reminderOn, isSignedIn else { return }
        let granted = (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
        guard granted else { return }
        let content = UNMutableNotificationContent()
        content.title = "Phone Golf"
        content.body = "Time to post yesterday's score. Open the app and type your pickups."
        var when = DateComponents()
        when.hour = reminderHour
        when.minute = 0
        let request = UNNotificationRequest(
            identifier: Self.reminderId,
            content: content,
            trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: true)
        )
        try? await center.add(request)
    }
}
