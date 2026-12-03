import Foundation

struct ApiError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
}

/// Minimal client for the Phone Golf API.
struct Api {
    let baseURL: URL
    let token: String?

    private struct ErrorBody: Decodable { let error: String }
    private struct Empty: Decodable {}

    private func send<T: Decodable>(_ method: String, _ path: String, body: [String: Any]? = nil) async throws -> T {
        var req = URLRequest(url: baseURL.appendingPathComponent(path))
        req.httpMethod = method
        req.timeoutInterval = 15
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue(Fmt.day(Date()), forHTTPHeaderField: "X-Local-Date")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await URLSession.shared.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let msg = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.error ?? "Request failed (\(status))"
            throw ApiError(status: status, message: msg)
        }
        if T.self == Empty.self || data.isEmpty { return try JSONDecoder().decode(T.self, from: Data("{}".utf8)) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    // MARK: players

    private struct PlayerResponse: Decodable { let player: Player; let token: String? }

    func createPlayer(name: String) async throws -> (Player, String) {
        let r: PlayerResponse = try await send("POST", "api/players", body: ["name": name, "platform": "ios"])
        return (r.player, r.token ?? "")
    }

    func me() async throws -> Player {
        let r: PlayerResponse = try await send("GET", "api/me")
        return r.player
    }

    /// Deletes this player and all the data of the player from the server.
    func deletePlayer() async throws {
        let _: Empty = try await send("DELETE", "api/me")
    }

    func rename(_ name: String) async throws -> Player {
        let r: PlayerResponse = try await send("PUT", "api/me", body: ["name": name])
        return r.player
    }

    // MARK: scores

    func putScore(date: String, count: Int) async throws {
        let _: Empty = try await send("PUT", "api/scores/\(date)", body: ["count": count, "metric": "pickups", "source": "manual"])
    }

    private struct ScoresResponse: Decodable { let scores: [DayScore] }
    func scores() async throws -> [DayScore] {
        let r: ScoresResponse = try await send("GET", "api/scores")
        return r.scores
    }

    // MARK: groups

    private struct GroupsResponse: Decodable { let groups: [GolfGroup] }
    private struct GroupResponse: Decodable { let group: GolfGroup }

    func groups() async throws -> [GolfGroup] {
        let r: GroupsResponse = try await send("GET", "api/groups")
        return r.groups
    }

    func group(_ id: String) async throws -> GolfGroup {
        let r: GroupResponse = try await send("GET", "api/groups/\(id)")
        return r.group
    }

    func joinGroup(code: String, handicap: Int) async throws -> GolfGroup {
        let r: GroupResponse = try await send("POST", "api/groups/join", body: ["code": code, "handicap": handicap])
        return r.group
    }

    func leaveGroup(_ id: String) async throws {
        let _: Empty = try await send("DELETE", "api/groups/\(id)/membership")
    }

    func handicap(groupId: String) async throws -> HandicapInfo {
        try await send("GET", "api/groups/\(groupId)/handicap")
    }

    func setHandicap(groupId: String, value: Int, source: String) async throws {
        let _: Empty = try await send("PUT", "api/groups/\(groupId)/handicap", body: ["handicap": value, "source": source])
    }

    // MARK: courses

    private struct CourseResponse: Decodable { let course: Course }

    /// The next round of a group, on a real course. The friends of the group are in it.
    func createCourse(groupId: String, layout: Layout, startDate: String) async throws -> Course {
        let r: CourseResponse = try await send(
            "POST", "api/groups/\(groupId)/courses", body: ["layout": layout.id, "startDate": startDate]
        )
        return r.course
    }

    func setDifficulty(courseId: String, difficulty: String) async throws {
        let _: Empty = try await send("PUT", "api/courses/\(courseId)/difficulty", body: ["difficulty": difficulty])
    }

    private struct RoundResponse: Decodable { let group: GolfGroup; let course: Course }

    /// A new round with no friends yet. The group has the invite code.
    func startRound(layout: String, startDate: String, handicap: Int, difficulty: String = "normal") async throws -> (GolfGroup, Course) {
        let r: RoundResponse = try await send(
            "POST", "api/rounds",
            body: ["layout": layout, "startDate": startDate, "handicap": handicap, "difficulty": difficulty] as [String: Any]
        )
        return (r.group, r.course)
    }

    // MARK: invites and the website

    private struct InviteResponse: Decodable { let invite: Invite }

    /// What an invite link shows. It needs no player key.
    func invite(code: String) async throws -> Invite {
        let r: InviteResponse = try await send("GET", "api/invites/\(code)")
        return r.invite
    }

    /// A code that signs a browser in as this player. It works one time, for 10 minutes.
    func loginCode() async throws -> LoginCode {
        try await send("POST", "api/login-codes")
    }

    func leaderboard(courseId: String) async throws -> Leaderboard {
        try await send("GET", "api/courses/\(courseId)/leaderboard")
    }
}
