import Foundation

/// A real golf course from courses/catalog.json: 18 holes, one hole each day.
/// The server reads the same file.
struct Layout: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let detail: String
    let pars: [Int]

    var par: Int { pars.reduce(0, +) }

    /// The handicap for a normal day: the handicap is the normal day.
    func handicap(normalDay: Int) -> Int { max(0, normalDay) }

    /// The normal day for a handicap. The opposite of handicap(normalDay:).
    func normalDay(handicap: Int) -> Int { handicap }
}

enum Catalog {
    private struct File: Decodable { let courses: [Layout] }

    static let all: [Layout] = {
        guard let url = Bundle.main.url(forResource: "catalog", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let file = try? JSONDecoder().decode(File.self, from: data) else { return [practice] }
        return file.courses
    }()

    /// Par 0 on each hole. Rounds from before the catalog use it.
    static let practice = Layout(id: "practice", name: "Practice Course",
                                 detail: "Par 0 on each hole: beat your normal day", pars: Array(repeating: 0, count: 18))

    static func layout(_ id: String?) -> Layout? {
        guard let id else { return nil }
        return all.first { $0.id == id }
    }

    static var first: Layout { all.first ?? practice }
}

/// What an invite link shows: the round, the host and the players.
struct Invite: Decodable {
    let code: String
    let groupName: String
    let host: String?
    let players: [String]
    let course: Course?

    var layout: Layout { Catalog.layout(course?.layout) ?? Catalog.practice }
}

struct LoginCode: Decodable {
    let code: String
    let expiresAt: String
}
