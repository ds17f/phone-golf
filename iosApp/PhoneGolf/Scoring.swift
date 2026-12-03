import Foundation

/// The scoring rules, for solo mode. These must stay the same as api/src/scoring.ts.
///
///     handicap = the normal day of the player
///     target   = handicap * percent / 100, rounded (see targetPercent)
///     toPar    = the score of the hole, -2 to +2 (Difficulty.holeScore)
///
/// A par 5 is the handicap. A shorter hole asks for less: on "normal", a par 4
/// is 90% and a par 3 is 80%. A hole with par 0 is the handicap.
enum Scoring {
    static let holes = 18
    static let suggestionWindowDays = 14
    static let suggestionMinDays = 3

    struct HandicapEntry: Codable, Hashable {
        var effectiveDate: String
        var value: Int
        var source: String
    }

    struct HoleDef {
        let hole: Int
        let date: String
        let par: Int
        var difficulty: String = "normal"
    }

    static let difficulties = Difficulty.all

    static func targetPercent(par: Int, difficulty: String = "normal") -> Int {
        Difficulty.percent(par: par, difficulty: difficulty)
    }

    /// The count for even par on a hole. Integer math, the same as the server.
    static func target(handicap: Int, par: Int, difficulty: String = "normal") -> Int {
        let product = handicap * targetPercent(par: par, difficulty: difficulty) + 50
        return product >= 0 ? product / 100 : -((-product + 99) / 100)
    }

    /// The normal day that a count on a hole shows: the opposite of target(...).
    static func normalDay(count: Int, par: Int, difficulty: String = "normal") -> Double {
        Double(count) * 100 / Double(targetPercent(par: par, difficulty: difficulty))
    }

    private static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = .current
        return c
    }

    static func addDays(_ day: String, _ n: Int) -> String {
        guard let d = Fmt.isoDay.date(from: day), let r = calendar.date(byAdding: .day, value: n, to: d) else { return day }
        return Fmt.day(r)
    }

    static func daysBetween(_ a: String, _ b: String) -> Int {
        guard let da = Fmt.isoDay.date(from: a), let db = Fmt.isoDay.date(from: b) else { return 0 }
        return calendar.dateComponents([.day], from: da, to: db).day ?? 0
    }

    /// History must be sorted by effectiveDate.
    static func handicapOn(_ history: [HandicapEntry], _ date: String) -> Int {
        var value = 0
        for h in history {
            if h.effectiveDate <= date { value = h.value } else { break }
        }
        return value
    }

    /// Average of the best (lowest) half of the days. Each value is the normal
    /// day that the count of a day shows (normalDay(count:par:difficulty:)).
    /// Never below 0. Nil with fewer than 3 days.
    static func suggest(_ days: [Double]) -> (value: Int, used: Int)? {
        guard days.count >= suggestionMinDays else { return nil }
        let used = (days.count + 1) / 2
        let best = days.sorted().prefix(used)
        return (max(0, Int((best.reduce(0, +) / Double(used)).rounded())), used)
    }

    static func courseInfo(id: String, name: String, start: String, today: String, layout: String? = nil) -> Course {
        let end = addDays(start, holes - 1)
        let status = today < start ? "upcoming" : today > end ? "finished" : "active"
        let hole = status == "active" ? daysBetween(start, today) + 1 : nil
        return Course(id: id, name: name, startDate: start, endDate: end, status: status, currentHole: hole, layout: layout)
    }

    static func buildCard(playerId: String, name: String, holes: [HoleDef], history: [HandicapEntry], scores: [String: Int]) -> PlayerCard {
        let results = holes.map { h -> HoleResult in
            let handicap = handicapOn(history, h.date)
            let t = target(handicap: handicap, par: h.par, difficulty: h.difficulty)
            let gross = scores[h.date]
            return HoleResult(hole: h.hole, date: h.date, par: h.par, handicap: handicap, target: t,
                              difficulty: h.difficulty, gross: gross, toPar: gross.map { Difficulty.holeScore(gross: $0, target: t) })
        }
        let played = results.filter { $0.gross != nil }
        return PlayerCard(playerId: playerId, name: name, handicap: history.last?.value ?? 0, thru: played.count,
                          totalToPar: played.reduce(0) { $0 + ($1.toPar ?? 0) }, holes: results)
    }
}
