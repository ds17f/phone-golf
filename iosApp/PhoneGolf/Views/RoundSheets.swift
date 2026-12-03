import SwiftUI

// The sheets that the app shows over all screens (AppModel.sheet): invite
// friends, join a round with a link, and use Phone Golf on a computer. Also
// the course picker.

/// The courses of the catalog, with a check mark on the selected course.
struct CourseList: View {
    @Binding var selection: Layout

    var body: some View {
        ForEach(Catalog.all) { c in
            Button {
                selection = c
            } label: {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(c.name).font(.system(.body, design: .serif).bold()).foregroundStyle(.primary)
                        Text(c.detail).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Text("par \(c.par)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                    Image(systemName: c.id == selection.id ? "checkmark.circle.fill" : "circle")
                        .foregroundStyle(c.id == selection.id ? Golf.green : .secondary)
                }
            }
            .accessibilityAddTraits(c.id == selection.id ? .isSelected : [])
        }
    }
}

/// Pick a course, then start the round today.
struct CoursePickerSheet: View {
    var title = "Pick a course"
    var footer = "One hole is one day. Hole 1 is today."
    var onPick: (Layout) async throws -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var selection = Catalog.first
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    CourseList(selection: $selection)
                } footer: {
                    Text(footer)
                }
                if let error { Section { Text(error).foregroundStyle(.red) } }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Tee off") {
                        Task {
                            busy = true
                            defer { busy = false }
                            do {
                                try await onPick(selection)
                                dismiss()
                            } catch {
                                self.error = error.localizedDescription
                            }
                        }
                    }
                    .disabled(busy)
                }
            }
        }
    }
}

/// The share sheet text for an invite.
private func inviteMessage(_ course: String?) -> String {
    "Play Phone Golf with me\(course.map { " at \($0)" } ?? ""). Each day is a hole. Fewest phone pickups wins."
}

/// A solo round goes online first: the player types the name that friends see.
private struct GoOnlineSection: View {
    @Binding var name: String
    let why: String

    var body: some View {
        Section {
            TextField("Your name", text: $name)
                .textContentType(.nickname)
                .submitLabel(.done)
        } header: {
            Text("The name that your friends see")
        } footer: {
            Text(why)
        }
    }
}

private func soloName() async -> String {
    guard let me = try? await LocalBackend.shared.me(), me.name != "Me" else { return "" }
    return me.name
}

/// Invite friends: the link to this round, and the share sheet. A solo round
/// goes to the server first.
struct InviteSheet: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var busy = false
    @State private var error: String?
    @State private var group: GolfGroup?
    @State private var course: Course?
    @State private var copied = false

    var body: some View {
        NavigationStack {
            Form {
                if let group {
                    share(group)
                } else if model.isLocal {
                    GoOnlineSection(
                        name: $name,
                        why: "Your round goes to the Phone Golf server, so that friends can join it. Your holes, your first day and your handicap stay the same. A count that you did not sign shows in grey until you sign it. Your solo card stays on this phone.")
                    Section {
                        Button {
                            Task { await goOnline() }
                        } label: {
                            if busy { ProgressView() } else { Text("Get the invite link") }
                        }
                        .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                } else if error == nil {
                    ProgressView()
                }
                if let error { Section { Text(error).foregroundStyle(.red) } }
            }
            .navigationTitle("Invite friends")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task {
                if model.isLocal { name = await soloName() } else { await load() }
            }
        }
    }

    @ViewBuilder private func share(_ g: GolfGroup) -> some View {
        let url = model.inviteURL(g)
        Section {
            VStack(spacing: 10) {
                Image(systemName: "flag.fill").font(.system(size: 30)).foregroundStyle(Golf.gold)
                Text(course?.name ?? "Your round").font(.system(.title2, design: .serif).bold())
                Text("Send this link, or let a friend scan the code with the camera of the phone. Your friends join this round, and the leaderboard shows all of you.")
                    .font(.subheadline).multilineTextAlignment(.center).foregroundStyle(.secondary)
                AsyncImage(url: model.inviteQR(g)) { image in
                    image.interpolation(.none).resizable().scaledToFit()
                } placeholder: {
                    ProgressView()
                }
                .frame(width: 200, height: 200)
                .accessibilityLabel("QR code of the invite link")
                Text(url.absoluteString)
                    .font(.system(.footnote, design: .monospaced))
                    .textSelection(.enabled)
                    .padding(.vertical, 4)
                ShareLink(item: url, subject: Text("Phone Golf"), message: Text(inviteMessage(course?.name))) {
                    Label("Share the link", systemImage: "square.and.arrow.up")
                }
                .buttonStyle(GolfButtonStyle())
                Button(copied ? "Copied" : "Copy the link") {
                    UIPasteboard.general.url = url
                    copied = true
                }
                .font(.subheadline)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
        }
        Section("In this round") {
            ForEach(g.members) { m in
                LabeledContent(m.name, value: "handicap \(m.handicap)")
            }
        }
    }

    private func load() async {
        do {
            let groups = try await model.api.groups()
            guard let pick = Featured.pick(groups) else {
                error = "You have no round. Tee off first."
                return
            }
            group = pick.group
            course = pick.course
            error = nil
        } catch {
            self.error = "Could not reach the server: \(error.localizedDescription)"
        }
    }

    private func goOnline() async {
        busy = true
        defer { busy = false }
        do {
            try await model.goOnline(name: name.trimmingCharacters(in: .whitespaces))
            await load()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Join the round of a friend: from an invite link, or from a pasted link or code.
struct JoinRoundSheet: View {
    let code: String?
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var invite: Invite?
    @State private var name = ""
    @State private var normalDay = "80"
    @State private var alreadyIn = false
    @State private var leaving: [String] = []
    @State private var busy = false
    @State private var error: String?
    @State private var scanning = false

    private var handicap: Int? { Int(normalDay).map { (invite?.layout ?? Catalog.practice).handicap(normalDay: $0) } }

    var body: some View {
        NavigationStack {
            Form {
                if let invite {
                    header(invite)
                    if alreadyIn {
                        Section {
                            Text("You are in this round.")
                            Button("Go to the round") {
                                if let t = model.token { model.playWithGroup(token: t) }
                                dismiss()
                            }
                        }
                    } else {
                        you(invite)
                        if !warnings.isEmpty {
                            Section { ForEach(warnings, id: \.self) { Text($0) } }
                        }
                        Section {
                            Button {
                                Task { await join(invite) }
                            } label: {
                                if busy { ProgressView() } else { Text("Join the round").bold() }
                            }
                            .disabled(busy || handicap == nil || name.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                    }
                } else if code == nil {
                    if QRScanner.isAvailable {
                        Section {
                            Button { scanning = true } label: {
                                Label("Scan the QR code", systemImage: "qrcode.viewfinder")
                            }
                        } footer: {
                            Text("Your friend taps Invite on the round and shows you the code.")
                        }
                    }
                    Section {
                        TextField("Invite link or code", text: $typed)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        Button("Open the invite") {
                            if let c = AppModel.inviteCode(in: typed) { Task { await load(c) } } else { error = "That is not an invite link." }
                        }
                        .disabled(typed.isEmpty)
                    } footer: {
                        Text("Your friend taps Invite on the round screen of Phone Golf and sends you the link. Tap the link, or paste it here.")
                    }
                } else if error == nil {
                    ProgressView()
                }
                if let error { Section { Text(error).foregroundStyle(.red) } }
            }
            .sheet(isPresented: $scanning) {
                QRScanner { text in
                    scanning = false
                    if let c = AppModel.inviteCode(in: text) { Task { await load(c) } } else { error = "That QR code is not a Phone Golf invite." }
                }
                .ignoresSafeArea()
            }
            .navigationTitle("Join a round")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .task {
                await prefill()
                if let code { await load(code) }
            }
        }
    }

    private var warnings: [String] {
        var w: [String] = []
        if model.isLocal && model.hasSolo { w.append("Your solo round stops. It stays on this phone.") }
        w += leaving.map { "You leave \($0). You play one round at a time." }
        return w
    }

    @ViewBuilder private func header(_ inv: Invite) -> some View {
        Section {
            VStack(spacing: 6) {
                Text("YOU ARE INVITED").font(.caption.weight(.semibold)).tracking(1.5).foregroundStyle(.secondary)
                Text("Join \(inv.host ?? "a friend")'s round").font(.system(.title2, design: .serif).bold())
                    .multilineTextAlignment(.center)
                if let c = inv.course {
                    Text("\(c.name) · par \(inv.layout.par)").font(.headline).foregroundStyle(Golf.green)
                    Text(status(c) + " · " + inv.players.joined(separator: ", "))
                        .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
        }
    }

    @ViewBuilder private func you(_ inv: Invite) -> some View {
        Section {
            TextField("Your name", text: $name).textContentType(.nickname)
            HStack {
                Text("Your normal day")
                Spacer()
                TextField("80", text: $normalDay)
                    .keyboardType(.numberPad)
                    .multilineTextAlignment(.trailing)
                    .frame(width: 80)
                    .onChange(of: normalDay) { v in normalDay = String(v.filter(\.isNumber).prefix(4)) }
            }
            LabeledContent("Your handicap", value: handicap.map(String.init) ?? "–")
        } header: {
            Text("You")
        } footer: {
            Text("Your normal day is the number of pickups on a normal day. It is your handicap: a par 5 asks for it, and a shorter hole asks for less. You can change it later.")
        }
    }

    private func status(_ c: Course) -> String {
        switch c.status {
        case "active": return "Hole \(c.currentHole ?? 1) of 18"
        case "upcoming": return "Starts \(Fmt.pretty(c.startDate))"
        default: return "Finished"
        }
    }

    private func prefill() async {
        if model.hasSolo {
            name = await soloName()
            if let r = try? await LocalBackend.shared.export() { normalDay = "\(r.layout.normalDay(handicap: r.handicap))" }
        }
        if name.isEmpty, model.token != nil, let me = try? await model.api.me() { name = me.name }
    }

    private func load(_ code: String) async {
        do {
            let inv = try await Api(baseURL: model.serverURL, token: nil).invite(code: code)
            if model.token != nil, let groups = try? await model.api.groups() {
                alreadyIn = groups.contains { $0.inviteCode == inv.code }
                leaving = groups
                    .filter { $0.inviteCode != inv.code }
                    .compactMap { g in g.courses.first { $0.status != "finished" }?.name }
            }
            invite = inv
            error = nil
        } catch let e as ApiError where e.status == 404 {
            error = "That invite link is not correct, or the round was deleted."
        } catch {
            self.error = "Could not reach the server: \(error.localizedDescription)"
        }
    }

    private func join(_ inv: Invite) async {
        guard let handicap else { return }
        busy = true
        defer { busy = false }
        // A new player: ask one time for Screen Time, as "Tee off" does.
        if !model.isSignedIn, model.screenTimeStatus != .approved { await model.requestScreenTime() }
        do {
            try await model.join(code: inv.code, name: name.trimmingCharacters(in: .whitespaces), handicap: handicap)
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Use Phone Golf on a computer: a one-time code for phonegolf.com/link. Then
/// the player sees the hole and the target without a pickup of the phone.
struct ComputerSheet: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var code: LoginCode?
    @State private var busy = false
    @State private var error: String?

    private var linkPage: String { "\(model.serverURL.host ?? "phonegolf.com")/link" }

    var body: some View {
        NavigationStack {
            Form {
                if model.isLocal {
                    GoOnlineSection(
                        name: $name,
                        why: "The website shows rounds from the Phone Golf server. Your round goes there first. Your holes, your first day and your handicap stay the same. Your solo card stays on this phone.")
                    Section {
                        Button {
                            Task { await goOnline() }
                        } label: {
                            if busy { ProgressView() } else { Text("Put my round online") }
                        }
                        .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                } else if let code {
                    Section {
                        VStack(spacing: 12) {
                            Text("On your computer, open").foregroundStyle(.secondary)
                            Text(linkPage).font(.system(.title3, design: .monospaced).bold()).textSelection(.enabled)
                            Text("and type this code:").foregroundStyle(.secondary)
                            Text(code.code)
                                .font(.system(size: 40, weight: .bold, design: .monospaced))
                                .tracking(2)
                                .textSelection(.enabled)
                            Text("The code works one time, for 10 minutes.").font(.footnote).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                    } footer: {
                        Text("The website shows your hole, your target for today and the leaderboard. You can sign your card there too.")
                    }
                    Section { Button("Get a new code") { Task { await getCode() } }.disabled(busy) }
                } else if error == nil {
                    ProgressView()
                }
                if let error { Section { Text(error).foregroundStyle(.red) } }
            }
            .navigationTitle("Use on your computer")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task {
                if model.isLocal { name = await soloName() } else { await getCode() }
            }
        }
    }

    private func getCode() async {
        busy = true
        defer { busy = false }
        do {
            code = try await model.api.loginCode()
            error = nil
        } catch {
            self.error = "Could not reach the server: \(error.localizedDescription)"
        }
    }

    private func goOnline() async {
        busy = true
        do {
            try await model.goOnline(name: name.trimmingCharacters(in: .whitespaces))
            busy = false
            await getCode()
        } catch {
            busy = false
            self.error = error.localizedDescription
        }
    }
}
