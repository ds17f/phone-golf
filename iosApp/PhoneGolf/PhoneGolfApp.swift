import SwiftUI

@main
struct PhoneGolfApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            Group {
                if !model.isSignedIn {
                    WelcomeView()
                } else {
                    NavigationStack {
                        RoundView()
                    }
                    // A change of mode or player starts again at the round screen.
                    .id(model.mode + "|" + (model.token ?? ""))
                }
            }
            // The sheets are here, outside the round screen: a change of mode
            // makes the round screen again, and the sheet must stay open.
            .sheet(item: $model.sheet) { sheet in
                Group {
                    switch sheet {
                    case .invite: InviteSheet()
                    case .join(let code): JoinRoundSheet(code: code)
                    case .computer: ComputerSheet()
                    }
                }
                .environmentObject(model)
            }
            // An invite link: https://phonegolf.com/r/<code> (Universal Link) or phonegolf://r/<code>.
            .onOpenURL { model.open($0) }
            .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                if let url = activity.webpageURL { model.open(url) }
            }
            .environmentObject(model)
            .tint(.green)
        }
    }
}
