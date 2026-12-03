import Foundation

/// Solo mode: one player, one built-in group ("Solo"), and all data in one JSON
/// file on this phone. No network. Rules are the same as on the server.
actor LocalBackend: Backend {
    static let groupId = "solo"
    static let shared = LocalBackend(url: defaultURL)

    static var defaultURL: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return dir.appendingPathComponent("solo.json")
    }

    static var exists: Bool { FileManager.default.fileExists(atPath: defaultURL.path) }

    struct StoredScore: Codable { var count: Int; var metric: String; var source: String }
    struct StoredCourse: Codable {
        var id: String
        var name: String
        var startDate: String
        var pars: [Int]
        /// The catalog id. Nil for a round from before the catalog (par 0 on each hole).
        var layout: String?
        /// The difficulty of each hole (a change starts tomorrow). Nil: "normal" on each hole.
        var difficulties: [String]? = nil

        func difficulty(_ i: Int) -> String {
            guard let d = difficulties, d.indices.contains(i) else { return "normal" }
            return d[i]
        }
    }
    struct SoloData: Codable {
        var player: Player
        var scores: [String: StoredScore]
        var handicaps: [Scoring.HandicapEntry]
        var courses: [StoredCourse]
        /// The version of the rules. Nil: before version 1, when the handicap was
        /// the normal day minus the average par.
        var rulesVersion: Int? = nil
    }

    private let url: URL
    private let today: () -> String

    init(url: URL, today: @escaping () -> String = { Fmt.day(Date()) }) {
        self.url = url
        self.today = today
    }

    nonisolated var isLocal: Bool { true }

    /// Makes a new solo player. Replaces any old solo data.
    static func create(name: String, handicap: Int, url: URL = defaultURL) throws {
        let data = SoloData(
            player: Player(id: UUID().uuidString, name: name, platform: "ios"),
            scores: [:],
            handicaps: [.init(effectiveDate: "0000-01-01", value: handicap, source: "start")],
            courses: [],
            rulesVersion: 1
        )
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(data).write(to: url, options: .atomic)
    }

    static func delete(url: URL = defaultURL) {
        try? FileManager.default.removeItem(at: url)
    }

    private func load() throws -> SoloData {
        var d = try JSONDecoder().decode(SoloData.self, from: Data(contentsOf: url))
        if (d.rulesVersion ?? 0) < 1 {
            // Version 1: the handicap is the normal day. Add the average par of
            // the last round to each old handicap, as the server does.
            let pars = d.courses.max { $0.startDate < $1.startDate }?.pars ?? []
            let avg = pars.isEmpty ? 0 : Int((Double(pars.reduce(0, +)) / Double(pars.count)).rounded())
            d.handicaps = d.handicaps.map { .init(effectiveDate: $0.effectiveDate, value: $0.value + avg, source: $0.source) }
            d.rulesVersion = 1
            try save(d)
        }
        return d
    }

    private func save(_ d: SoloData) throws {
        try JSONEncoder().encode(d).write(to: url, options: .atomic)
    }

    private func history(_ d: SoloData) -> [Scoring.HandicapEntry] {
        d.handicaps.sorted { $0.effectiveDate < $1.effectiveDate }
    }

    private func current(_ d: SoloData) -> Int { history(d).last?.value ?? 0 }

    private func info(_ c: StoredCourse) -> Course {
        var course = Scoring.courseInfo(id: c.id, name: c.name, start: c.startDate, today: today(), layout: c.layout)
        course.difficulty = c.difficulty(Scoring.holes - 1)
        return course
    }

    private func solo(_ d: SoloData) -> GolfGroup {
        GolfGroup(
            id: Self.groupId, name: "Solo", inviteCode: "", ownerId: d.player.id,
            members: [Member(id: d.player.id, name: d.player.name, platform: "ios", handicap: current(d))],
            courses: d.courses.map(info).sorted { $0.startDate > $1.startDate }
        )
    }

    private func requireSolo(_ id: String) throws {
        guard id == Self.groupId else { throw ApiError(status: 404, message: "Group not found") }
    }

    private static let needServer = ApiError(status: 400, message: "Groups need a server. You play solo on this phone.")

    // MARK: Backend

    func me() async throws -> Player { try load().player }

    func rename(_ name: String) async throws -> Player {
        var d = try load()
        d.player = Player(id: d.player.id, name: name, platform: "ios")
        try save(d)
        return d.player
    }

    func putScore(date: String, count: Int) async throws {
        var d = try load()
        d.scores[date] = StoredScore(count: count, metric: "pickups", source: "manual")
        try save(d)
    }

    func scores() async throws -> [DayScore] {
        let d = try load()
        let from = Scoring.addDays(today(), -30)
        return d.scores.filter { $0.key >= from }
            .map { DayScore(date: $0.key, count: $0.value.count, metric: $0.value.metric, source: $0.value.source) }
            .sorted { $0.date > $1.date }
    }

    func groups() async throws -> [GolfGroup] { [solo(try load())] }

    func group(_ id: String) async throws -> GolfGroup {
        try requireSolo(id)
        return solo(try load())
    }

    func joinGroup(code: String, handicap: Int) async throws -> GolfGroup { throw Self.needServer }
    func leaveGroup(_ id: String) async throws { throw Self.needServer }

    func handicap(groupId: String) async throws -> HandicapInfo {
        try requireSolo(groupId)
        let d = try load()
        let t = today()
        let from = Scoring.addDays(t, -Scoring.suggestionWindowDays)
        let to = Scoring.addDays(t, -1)
        // Same rule as the server: each day scaled back from the target of that day.
        var holeOn: [String: (par: Int, difficulty: String)] = [:]
        for c in d.courses.sorted(by: { $0.startDate < $1.startDate }) {
            for (i, par) in c.pars.enumerated() { holeOn[Scoring.addDays(c.startDate, i)] = (par, c.difficulty(i)) }
        }
        let days = d.scores.filter { $0.key >= from && $0.key <= to }.map { s -> Double in
            let h = holeOn[s.key] ?? (0, "normal")
            return Scoring.normalDay(count: s.value.count, par: h.par, difficulty: h.difficulty)
        }
        let s = Scoring.suggest(days)
        return HandicapInfo(
            current: current(d),
            suggestion: s.map { Suggestion(value: $0.value, explanation: "Average of your best \($0.used) of the last \(days.count) days you scored, scaled by the target of each day.") },
            suggestionNeedsDays: s == nil ? Scoring.suggestionMinDays - days.count : 0
        )
    }

    func setHandicap(groupId: String, value: Int, source: String) async throws {
        try requireSolo(groupId)
        var d = try load()
        // Same rule as the server: a change starts tomorrow.
        let effective = Scoring.addDays(today(), 1)
        d.handicaps.removeAll { $0.effectiveDate == effective }
        d.handicaps.append(.init(effectiveDate: effective, value: value, source: source))
        try save(d)
    }

    func createCourse(groupId: String, layout: Layout, startDate: String) async throws -> Course {
        try requireSolo(groupId)
        var d = try load()
        // The next round keeps the difficulty of the last round.
        let level = d.courses.max { $0.startDate < $1.startDate }?.difficulty(Scoring.holes - 1) ?? "normal"
        let c = StoredCourse(id: UUID().uuidString, name: layout.name, startDate: startDate, pars: layout.pars,
                             layout: layout.id, difficulties: Array(repeating: level, count: layout.pars.count))
        d.courses.append(c)
        try save(d)
        return info(c)
    }

    /// Same rule as the server: the holes after today get the new difficulty.
    func setDifficulty(courseId: String, difficulty: String) async throws {
        var d = try load()
        guard let i = d.courses.firstIndex(where: { $0.id == courseId }) else {
            throw ApiError(status: 404, message: "Course not found")
        }
        let c = d.courses[i]
        let t = today()
        // Same rule as the server: with no hole after today, nothing can change.
        guard Scoring.addDays(c.startDate, c.pars.count - 1) > t else {
            throw ApiError(status: 409, message: "The round has no more holes after today. Change the difficulty of the next round.")
        }
        d.courses[i].difficulties = c.pars.indices.map { h in
            Scoring.addDays(c.startDate, h) > t ? difficulty : c.difficulty(h)
        }
        try save(d)
    }

    /// Solo only: changes the first day of a course. Each par stays with its hole number.
    func moveCourse(_ courseId: String, startDate: String) throws {
        var d = try load()
        guard let i = d.courses.firstIndex(where: { $0.id == courseId }) else {
            throw ApiError(status: 404, message: "Course not found")
        }
        d.courses[i].startDate = startDate
        try save(d)
    }

    /// The solo round that goes to the server when the player invites friends:
    /// the active round, else the next one. Nil when there is none.
    struct Export {
        let layout: Layout
        let startDate: String
        let handicap: Int
        let difficulty: String
        /// The counts that the player typed on this phone, in the days of the round.
        let scores: [(date: String, count: Int)]
    }

    func export() throws -> Export? {
        let d = try load()
        let t = today()
        let open = d.courses.map { (c: $0, i: info($0)) }.filter { $0.i.status != "finished" }
        guard let pick = open.first(where: { $0.i.status == "active" }) ?? open.min(by: { $0.i.startDate < $1.i.startDate })
        else { return nil }
        let c = pick.c
        let end = Scoring.addDays(c.startDate, Scoring.holes - 1)
        let scores = d.scores
            .filter { $0.key >= c.startDate && $0.key <= min(end, t) && $0.value.source == "manual" }
            .map { (date: $0.key, count: $0.value.count) }
        return Export(layout: Catalog.layout(c.layout) ?? Catalog.practice, startDate: c.startDate,
                      handicap: current(d), difficulty: c.difficulty(Scoring.holes - 1), scores: scores)
    }

    func leaderboard(courseId: String) async throws -> Leaderboard {
        let d = try load()
        guard let c = d.courses.first(where: { $0.id == courseId }) else {
            throw ApiError(status: 404, message: "Course not found")
        }
        let holes = c.pars.enumerated().map { i, par in
            Scoring.HoleDef(hole: i + 1, date: Scoring.addDays(c.startDate, i), par: par, difficulty: c.difficulty(i))
        }
        let scores = Dictionary(uniqueKeysWithValues: holes.compactMap { h in d.scores[h.date].map { (h.date, $0.count) } })
        let i = info(c)
        return Leaderboard(
            course: LeaderboardCourse(id: i.id, name: i.name, startDate: i.startDate, endDate: i.endDate,
                                      status: i.status, currentHole: i.currentHole, groupId: Self.groupId, layout: c.layout,
                                      difficulty: i.difficulty),
            leaderboard: [Scoring.buildCard(playerId: d.player.id, name: d.player.name, holes: holes,
                                            history: history(d), scores: scores)]
        )
    }
}
