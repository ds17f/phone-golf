import SwiftUI

/// The first screen. One tap starts a solo round on a real course. A friend's
/// invite link opens the join sheet instead.
struct WelcomeView: View {
    @EnvironmentObject var model: AppModel
    @State private var normalDay = "80"
    @State private var layout = Catalog.first
    @State private var busy = false
    @State private var error: String?
    @State private var showCourses = false
    @State private var showHowTo = false
    @FocusState private var focused: Bool

    private var handicap: Int? { Int(normalDay).map { layout.handicap(normalDay: $0) } }

    var body: some View {
        VStack(spacing: 20) {
            Spacer(minLength: 0)
            VStack(spacing: 10) {
                Image(systemName: "flag.fill").font(.system(size: 44)).foregroundStyle(Golf.gold)
                Text("Phone Golf")
                    .font(.system(size: 40, weight: .bold, design: .serif))
                    .foregroundStyle(.white)
                Text("Each day is a hole. Your score is how many times you pick up your phone. Low score wins.")
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Golf.boardText)
            }
            Spacer(minLength: 0)

            Button { showCourses = true } label: {
                VStack(spacing: 4) {
                    Text("COURSE")
                        .font(.system(size: 11, weight: .semibold)).tracking(1.5)
                        .foregroundStyle(Golf.boardText)
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(layout.name).font(.system(size: 20, weight: .bold, design: .serif))
                            Text("\(layout.detail) · par \(layout.par)").font(.caption).foregroundStyle(Golf.paperMuted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(Golf.paperMuted)
                    }
                    .foregroundStyle(Golf.plaqueInk)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Golf.plaque, in: RoundedRectangle(cornerRadius: 6))
                }
            }
            .accessibilityLabel("Course: \(layout.name). Change the course")

            VStack(spacing: 4) {
                Text("YOUR NORMAL DAY")
                    .font(.system(size: 11, weight: .semibold)).tracking(1.5)
                    .foregroundStyle(Golf.boardText)
                TextField("80", text: $normalDay)
                    .keyboardType(.numberPad)
                    .focused($focused)
                    .multilineTextAlignment(.center)
                    .font(.system(size: 40, weight: .bold, design: .monospaced))
                    .foregroundStyle(Golf.plaqueInk)
                    .frame(width: 150)
                    .padding(.vertical, 6)
                    .background(Golf.plaque, in: RoundedRectangle(cornerRadius: 6))
                    .onChange(of: normalDay) { v in normalDay = String(v.filter(\.isNumber).prefix(4)) }
                Text("Pickups on a normal day. Not sure? Keep 80. This is your handicap: a par 5 asks for it, and a shorter hole asks for less.")
                    .font(.footnote)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Golf.boardText)
                    .padding(.top, 4)
            }

            if let error { Text(error).font(.footnote).foregroundStyle(Golf.gold) }

            Button {
                Task { await teeOff() }
            } label: {
                if busy { ProgressView().tint(Golf.plaqueInk) } else { Text("Tee off") }
            }
            .buttonStyle(GolfButtonStyle(gold: true))
            .disabled(busy || handicap == nil)

            VStack(spacing: 10) {
                Button("Join a friend's round") { model.sheet = .join(nil) }
                Button("How to play") { showHowTo = true }
            }
            .buttonStyle(GolfButtonStyle(outline: true))
            .padding(.bottom, 8)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Golf.board.ignoresSafeArea())
        .contentShape(Rectangle())
        .onTapGesture { focused = false }
        .sheet(isPresented: $showHowTo) { HowToPlaySheet() }
        .sheet(isPresented: $showCourses) {
            NavigationStack {
                List { CourseList(selection: $layout) }
                    .navigationTitle("Pick a course")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { showCourses = false } } }
            }
        }
    }

    private func teeOff() async {
        guard let h = handicap else { return }
        focused = false
        busy = true
        defer { busy = false }
        // Ask one time, at the start. The player can say no and type the number from Settings.
        if model.screenTimeStatus != .approved { await model.requestScreenTime() }
        do {
            try await model.startSolo(handicap: h, layout: layout)
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// The main button: club green on paper, gold on the green board.
struct GolfButtonStyle: ButtonStyle {
    var gold = false
    /// A second button: a white outline on the board, under the gold button.
    var outline = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: outline ? 16 : 18, weight: .bold, design: .serif))
            .foregroundStyle(gold ? Golf.plaqueInk : .white)
            .frame(maxWidth: .infinity)
            .padding(.vertical, outline ? 12 : 14)
            .background(outline ? Color.clear : gold ? Golf.gold : Golf.green, in: RoundedRectangle(cornerRadius: 10))
            .overlay(outline ? RoundedRectangle(cornerRadius: 10).stroke(Color.white.opacity(0.7), lineWidth: 1.5) : nil)
            .opacity(enabled ? (configuration.isPressed ? 0.8 : 1) : 0.45)
    }
}
