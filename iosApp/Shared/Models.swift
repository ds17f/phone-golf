import Foundation

struct Player: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let platform: String
}

struct Member: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let platform: String
    let handicap: Int
}

struct Course: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let startDate: String
    let endDate: String
    let status: String // upcoming | active | finished
    let currentHole: Int?
    /// The id of the real course in courses/catalog.json, or nil.
    var layout: String? = nil
    /// easy, normal or hard: the setting of the round from tomorrow.
    var difficulty: String? = nil
    /// The player who started the round. Only this player can change the difficulty.
    var createdBy: String? = nil
}

struct GolfGroup: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let inviteCode: String
    let ownerId: String
    let members: [Member]
    let courses: [Course]
}

struct Suggestion: Codable, Hashable {
    let value: Int
    let explanation: String
}

struct HandicapInfo: Codable {
    let current: Int
    let suggestion: Suggestion?
    let suggestionNeedsDays: Int
}

struct HoleResult: Codable, Hashable {
    let hole: Int
    let date: String
    let par: Int
    let handicap: Int
    /// The count for even par. An old server does not send it.
    var target: Int? = nil
    var difficulty: String? = nil
    let gross: Int?
    let toPar: Int?
    /// True when the count is from Screen Time and the player did not sign for it.
    /// The server does not send this value.
    var pencil: Bool? = nil

    /// The count for even par on this hole.
    var goal: Int { target ?? handicap + par }
}

struct PlayerCard: Codable, Identifiable, Hashable {
    let playerId: String
    let name: String
    let handicap: Int
    let thru: Int
    let totalToPar: Int
    let holes: [HoleResult]
    var id: String { playerId }
}

struct LeaderboardCourse: Codable {
    let id: String
    let name: String
    let startDate: String
    let endDate: String
    let status: String
    let currentHole: Int?
    let groupId: String
    var layout: String? = nil
    var difficulty: String? = nil
}

struct Leaderboard: Codable {
    let course: LeaderboardCourse
    let leaderboard: [PlayerCard]
}

struct DayScore: Codable, Identifiable, Hashable {
    let date: String
    let count: Int
    let metric: String
    let source: String
    var id: String { date }
}

// MARK: - Difficulty

/// The difficulty of a round. The rules are in api/src/scoring.ts. The app and
/// the report extension both use this file.
enum Difficulty {
    static let all = ["easy", "normal", "hard"]

    /// The percent of the handicap that each stroke under par 5 takes away.
    static func step(_ difficulty: String) -> Int {
        switch difficulty {
        case "easy": return 5
        case "hard": return 20
        default: return 10
        }
    }

    /// The percent of the handicap that is the target of a hole. Par 5 (or more) and par 0 are 100.
    static func percent(par: Int, difficulty: String) -> Int {
        if par <= 0 || par >= 5 { return 100 }
        return max(5, 100 - step(difficulty) * (5 - par))
    }

    /// The score of a hole: -2 when the count is 25% or more under the target,
    /// -1 under, 0 on the target, +1 over, +2 when 25% or more over.
    static func holeScore(gross: Int, target: Int) -> Int {
        if gross == target { return 0 }
        let big = abs(gross - target) * 4 >= target
        return gross < target ? (big ? -2 : -1) : (big ? 2 : 1)
    }

    static func label(_ difficulty: String?) -> String { (difficulty ?? "normal").capitalized }

    /// The text that tells the rule of a difficulty.
    static func text(_ difficulty: String?) -> String {
        let d = difficulty ?? "normal"
        return "\(label(d)): a par 5 is your handicap, a par 4 is \(percent(par: 4, difficulty: d))% of it and a par 3 is \(percent(par: 3, difficulty: d))%."
    }
}

// MARK: - Formatting

enum Fmt {
    /// "E" for even, "-3" under par, "+2" over par.
    static func toPar(_ n: Int?) -> String {
        guard let n else { return "–" }
        if n == 0 { return "E" }
        return n > 0 ? "+\(n)" : "\(n)"
    }

    static let isoDay: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func day(_ date: Date) -> String { isoDay.string(from: date) }

    static func pretty(_ iso: String) -> String {
        guard let d = isoDay.date(from: iso) else { return iso }
        return d.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
    }
}
