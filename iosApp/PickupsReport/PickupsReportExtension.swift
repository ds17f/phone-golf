import DeviceActivity
import SwiftUI

// Runs inside Apple's sandbox. It can read Screen Time data and draw it, but it
// cannot send data to the app or to the network. That is why the player types
// the number in the main app.
@main
struct PickupsReportExtension: DeviceActivityReportExtension {
    var body: some DeviceActivityReportScene {
        TotalPickupsReport(context: .pickups) { config in
            PickupsView(config: config)
        }
        ScorecardReport { data in
            ScorecardReportView(data: data)
        }
        StripReport { data in
            StripReportView(data: data)
        }
        SignDayReport { pickups in
            SignDayView(pickups: pickups)
        }
    }
}

struct PickupsConfiguration {
    let pickups: Int
    let hasData: Bool
}

struct TotalPickupsReport: DeviceActivityReportScene {
    let context: DeviceActivityReport.Context
    let content: (PickupsConfiguration) -> PickupsView

    func makeConfiguration(representing data: DeviceActivityResults<DeviceActivityData>) async -> PickupsConfiguration {
        // Screen Time "Pickups" = pickups that led to an app
        // plus pickups where no app was opened.
        var pickups = 0
        var hasData = false
        for await device in data {
            for await segment in device.activitySegments {
                hasData = true
                pickups += segment.totalPickupsWithoutApplicationActivity
                for await category in segment.categories {
                    for await app in category.applications {
                        pickups += app.numberOfPickups
                    }
                }
            }
        }
        return PickupsConfiguration(pickups: pickups, hasData: hasData)
    }
}

/// The number on the scoreboard: a cream plaque on the green board. The colors
/// are the same as `Golf.board`, `Golf.plaque` and `Golf.plaqueInk` in the app.
struct PickupsView: View {
    let config: PickupsConfiguration

    private let board = Color(red: 0x17 / 255, green: 0x43 / 255, blue: 0x2A / 255)
    private let boardText = Color(red: 0xCF / 255, green: 0xE3 / 255, blue: 0xD6 / 255)
    private let plaque = Color(red: 0xFB / 255, green: 0xFA / 255, blue: 0xF4 / 255)
    private let ink = Color(red: 0x14 / 255, green: 0x20 / 255, blue: 0x19 / 255)

    var body: some View {
        VStack(spacing: 4) {
            if config.hasData {
                Text("\(config.pickups)")
                    .font(.system(size: 48, weight: .bold, design: .monospaced))
                    .foregroundStyle(ink)
                    .padding(.horizontal, 22)
                    .padding(.vertical, 2)
                    .background(plaque, in: RoundedRectangle(cornerRadius: 6))
                Text("PICKUPS")
                    .font(.system(size: 10, weight: .semibold))
                    .tracking(1.5)
                    .foregroundStyle(boardText)
            } else {
                Text("No Screen Time data for this day yet.")
                    .font(.subheadline)
                    .foregroundStyle(boardText)
                    .multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(board)
    }
}

/// The pickups of each day in the report: `YYYY-MM-DD` to the count.
func pickupsByDay(_ data: DeviceActivityResults<DeviceActivityData>) async -> [String: Int] {
    var days: [String: Int] = [:]
    for await device in data {
        for await segment in device.activitySegments {
            var pickups = segment.totalPickupsWithoutApplicationActivity
            for await category in segment.categories {
                for await app in category.applications {
                    pickups += app.numberOfPickups
                }
            }
            days[Fmt.day(segment.dateInterval.start), default: 0] += pickups
        }
    }
    return days
}

/// The data of the round reports: the round from the app and the pickups.
/// The round is read here, not in the view: when the app gives a new round
/// (new scores of friends), the data changes and iOS draws the view again.
struct RoundReportData {
    let spec: CardSpec?
    let pickups: [String: Int]
}

struct ScorecardReport: DeviceActivityReportScene {
    let context: DeviceActivityReport.Context = .scorecard
    let content: (RoundReportData) -> ScorecardReportView
    func makeConfiguration(representing data: DeviceActivityResults<DeviceActivityData>) async -> RoundReportData {
        RoundReportData(spec: CardSpec.load(), pickups: await pickupsByDay(data))
    }
}

struct StripReport: DeviceActivityReportScene {
    let context: DeviceActivityReport.Context = .strip
    let content: (RoundReportData) -> StripReportView
    func makeConfiguration(representing data: DeviceActivityResults<DeviceActivityData>) async -> RoundReportData {
        RoundReportData(spec: CardSpec.load(), pickups: await pickupsByDay(data))
    }
}

struct SignDayReport: DeviceActivityReportScene {
    let context: DeviceActivityReport.Context = .signDay
    let content: ([String: Int]) -> SignDayView
    func makeConfiguration(representing data: DeviceActivityResults<DeviceActivityData>) async -> [String: Int] {
        await pickupsByDay(data)
    }
}

/// The scoreboard strip, with the pickups of today and the round to par.
struct StripReportView: View {
    let data: RoundReportData

    var body: some View {
        Group {
            if let spec = data.spec {
                let live = spec.merged(with: data.pickups)
                ScoreStrip(course: live.course, card: live.leaderboard.first { $0.playerId == spec.meId }, today: spec.today)
                    .padding(.horizontal)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemGroupedBackground))
    }
}

/// One plaque of the sign table: the pickups of one day. The app shows one
/// report for each row, with a filter for the day of the row. Thus the plaque
/// is always next to the field of the same day.
struct SignDayView: View {
    let pickups: [String: Int]

    var body: some View {
        // The filter has one day, thus there is one value or none.
        Text(pickups.values.first.map { "\($0)" } ?? "–")
            .font(.system(size: 24, weight: .bold, design: .monospaced))
            .foregroundStyle(Golf.plaqueInk)
            .lineLimit(1).minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Golf.plaque, in: RoundedRectangle(cornerRadius: 4))
            .overlay(RoundedRectangle(cornerRadius: 4).stroke(Golf.paperLine, lineWidth: 1))
            .padding(1)
            .background(Golf.paper)
            // The keyboard of the app must not move the plaque.
            .ignoresSafeArea()
    }
}

/// The scorecard and the leaderboard, drawn by iOS. The card of the player has
/// the Screen Time pickups. The app cannot read them.
struct ScorecardReportView: View {
    let data: RoundReportData
    private var pickups: [String: Int] { data.pickups }

    var body: some View {
        Group {
            if let spec = data.spec {
                // No scroll when the card fits the screen. If the card is a little
                // too long, the compact card fits, and the legend is not cut.
                ViewThatFits(in: .vertical) {
                    round(spec)
                    round(spec, compact: true)
                    ScrollView { round(spec) }
                }
            } else {
                Text("Open Phone Golf again to see your card.")
                    .font(.subheadline).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Color(.systemGroupedBackground))
    }

    private func round(_ spec: CardSpec, compact: Bool = false) -> some View {
        let live = spec.merged(with: pickups)
        return VStack(spacing: 16) {
            PaperScorecard(board: live, meId: spec.meId, today: spec.today, compact: compact)
            if spec.board.leaderboard.count > 1 {
                // The leaderboard is official: signed scores only.
                TournamentBoard(board: spec.board, meId: spec.meId, today: spec.today)
            }
        }
        .padding(.horizontal)
        .padding(.bottom, compact ? 6 : 16)
    }
}
