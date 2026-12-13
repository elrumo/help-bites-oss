import SwiftUI

/// A new push: the alert, extra keys for the app, who it goes to and when. A send to release builds asks first.
struct PushComposeSheet: View {
  let projectId: String
  /// The installs by platform, version and build kind, which the audience is counted from.
  let groups: [PushInstallGroup]
  let onSent: (PushItem) -> Void
  @Environment(SessionStore.self) private var session
  @Environment(\.dismiss) private var dismiss
  @State private var title = ""
  @State private var text = ""
  @State private var payload: [PayloadRow] = []
  /// "" for every platform, else ios or macos.
  @State private var platform = ""
  @State private var versions: [String] = []
  @State private var sandbox = false
  @State private var later = false
  @State private var sendAt = Date().addingTimeInterval(3600)
  @State private var sending = false
  @State private var confirming = false
  @State private var error = ""

  private struct PayloadRow: Identifiable { let id = UUID(); var key = ""; var value = "" }

  private var audience: PushAudience { PushAudience(platform: platform.isEmpty ? nil : platform, versions: versions, sandbox: sandbox) }
  private var reach: Int { groups.filter { audience.matches($0) }.reduce(0) { $0 + $1.count } }
  /// Every version an install reported, newest first.
  private var knownVersions: [String] {
    Set(groups.map(\.appVersion).filter { !$0.isEmpty }).sorted { $0.compare($1, options: .numeric) == .orderedDescending }
  }
  private var payloadObject: [String: String] {
    Dictionary(payload.map { ($0.key.trimmingCharacters(in: .whitespaces), $0.value) }.filter { !$0.0.isEmpty }) { _, last in last }
  }
  /// What the server would refuse in the payload (`readPushPayload`), if anything.
  private var payloadProblem: String? {
    let object = payloadObject
    if let key = object.keys.sorted().first(where: { $0.range(of: PushLimits.payloadKey, options: .regularExpression) == nil || PushLimits.reservedKeys.contains($0) }) {
      return String(localized: "The payload cannot use the key “\(key)”.")
    }
    let encoder = JSONEncoder()
    encoder.outputFormatting = .withoutEscapingSlashes
    if let data = try? encoder.encode(object), data.count > PushLimits.payloadBytes {
      return String(localized: "The payload is at most \(PushLimits.payloadBytes) bytes of JSON.")
    }
    return nil
  }
  private var canSend: Bool {
    !(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) && payloadProblem == nil
  }
  private var versionsHint: String {
    versions.isEmpty ? String(localized: "None picked: every version.") : String(localized: "\(versions.count) picked, at most \(PushLimits.versions).")
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          LabeledField(label: "Title", hint: "\(title.utf16.count)/\(PushLimits.title)") {
            TextField("Version 1.4 is here", text: $title).textFieldStyle(.linear)
              .onChange(of: title) { _, value in title = value.clipped(to: PushLimits.title) }
          }
          LabeledField(label: "Body", hint: "\(text.utf16.count)/\(PushLimits.body). A push needs a title or a body.") {
            LinearTextEditor(text: $text, placeholder: String(localized: "Tap to see what changed."), minHeight: 88)
              .onChange(of: text) { _, value in text = value.clipped(to: PushLimits.body) }
          }
          payloadField
          LabeledField(label: "Platform") {
            Picker("Platform", selection: $platform) {
              Text("All").tag("")
              Text("iPhone and iPad").tag("ios")
              Text("Mac").tag("macos")
            }
            .pickerStyle(.segmented).labelsHidden()
          }
          LabeledField(label: "Versions", hint: versionsHint) {
            if knownVersions.isEmpty {
              Text("No install has reported a version yet.").font(.lnMeta).foregroundStyle(Theme.textMuted)
            } else {
              FlowLayout(spacing: 6) {
                ForEach(knownVersions, id: \.self) { version in
                  let picked = versions.contains(version)
                  Pill(label: version, systemImage: picked ? "checkmark" : nil, isActive: picked) { toggle(version) }
                    .disabled(!picked && versions.count >= PushLimits.versions)
                }
              }
            }
          }
          Toggle("Test send: development builds only", isOn: $sandbox).font(.lnMeta)
          LabeledField(label: "When") {
            VStack(alignment: .leading, spacing: 8) {
              Picker("When", selection: $later) {
                Text("Now").tag(false)
                Text("Later").tag(true)
              }
              .pickerStyle(.segmented).labelsHidden().fixedSize()
              if later {
                DatePicker("Send at", selection: $sendAt, in: Date()...Date().addingTimeInterval(Double(PushLimits.scheduleDays) * 86_400), displayedComponents: [.date, .hourAndMinute])
                  .labelsHidden()
                  .transition(.opacity)
              }
            }
            .animation(.default, value: later)
          }
          VStack(alignment: .leading, spacing: 2) {
            Label("Reaches \(PushText.installs(reach))", systemImage: "iphone.radiowaves.left.and.right")
              .font(.lnMetaMedium).foregroundStyle(reach > 0 ? Theme.textHighlighted : Theme.warning)
            if reach == 0 {
              Text(sandbox ? "No development build matches. Run a debug build of your app that registers, then try again." : "No release install matches this audience yet.")
                .font(.lnCaption).foregroundStyle(Theme.textMuted)
            }
          }
          ErrorText(message: payloadProblem ?? error)
        }
        .padding(20)
      }
      .scrollDismissesKeyboard(.interactively)
      .panelScreen("New push")
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button(later ? "Schedule" : "Send") {
            if sandbox { Task { await send() } } else { confirming = true }
          }
          .disabled(sending || !canSend)
        }
      }
      .confirmationDialog("Send to \(PushText.installs(reach))?", isPresented: $confirming, titleVisibility: .visible) {
        Button(later ? "Schedule push" : "Send push") { Task { await send() } }
      } message: {
        Text("It goes to release builds of your app and reaches real people. Turn on Test send to try it on a development build first.")
      }
    }
    .presentationDetents([.large])
  }

  private var payloadField: some View {
    LabeledField(label: "Payload", hint: "Extra keys for your app beside the alert, such as whatsNew 1.4 to open a page. aps and hbPush are taken.") {
      VStack(alignment: .leading, spacing: 8) {
        ForEach($payload) { $row in
          HStack(spacing: 8) {
            TextField("key", text: $row.key).textFieldStyle(.linear).font(.lnMono)
              .textInputAutocapitalization(.never).autocorrectionDisabled()
              .accessibilityLabel("Key")
            TextField("value", text: $row.value).textFieldStyle(.linear)
              .accessibilityLabel("Value")
            IconButton(systemImage: "xmark", label: "Remove key") { payload.removeAll { $0.id == row.id } }
          }
        }
        Button { payload.append(PayloadRow()) } label: { Label("Add key", systemImage: "plus") }.buttonStyle(.lnSecondaryCompact)
      }
    }
  }

  private func toggle(_ version: String) {
    if let index = versions.firstIndex(of: version) {
      versions.remove(at: index)
    } else if versions.count < PushLimits.versions {
      versions.append(version)
    }
  }

  private func send() async {
    struct Input: Encodable, Sendable {
      let project, title, body: String
      let payload: [String: String]?
      let audience: PushAudience
      let sendAt: String?
    }
    struct Output: Decodable, Sendable { let push: PushItem }
    let object = payloadObject
    let input = Input(
      project: projectId,
      title: title.trimmingCharacters(in: .whitespacesAndNewlines),
      body: text.trimmingCharacters(in: .whitespacesAndNewlines),
      payload: object.isEmpty ? nil : object,
      audience: audience,
      sendAt: later ? sendAt.formatted(.iso8601) : nil
    )
    sending = true
    error = ""
    defer { sending = false }
    do {
      let output: Output = try await session.send("/v1/admin/push", body: input)
      onSent(output.push)
      dismiss()
    } catch {
      self.error = error.localizedDescription
    }
  }
}

/// The APNs token key: the .p8 file's text and its ids. The key is never shown again once saved.
struct PushKeySheet: View {
  let projectId: String
  let settings: PushSettings
  let onSave: (PushSettings) -> Void
  @Environment(SessionStore.self) private var session
  @Environment(\.dismiss) private var dismiss
  @State private var key = ""
  @State private var keyId = ""
  @State private var teamId = ""
  @State private var bundleId = ""
  @State private var saving = false
  @State private var error = ""

  private var ready: Bool {
    let filled = [keyId, teamId, bundleId].allSatisfy { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
    return filled && (settings.configured || !key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          Text("In Apple Developer ▸ Certificates, IDs & Profiles ▸ Keys, create a key with Apple Push Notifications service (APNs) and download its .p8 file. One key serves every app of your team, in development and release builds.")
            .font(.lnMeta).foregroundStyle(Theme.textMuted)
          LabeledField(label: "Key (.p8)", hint: settings.configured ? "Stored sealed and never shown again. Leave it empty to keep the stored key and change the ids alone." : "Open the .p8 file in a text editor and paste all of it. It is stored sealed and never shown again.") {
            LinearTextEditor(text: $key, placeholder: "-----BEGIN PRIVATE KEY-----", minHeight: 120, monospaced: true)
          }
          LabeledField(label: "Key ID", hint: "The 10 characters Apple shows beside the key.") {
            TextField("ABC123DEFG", text: $keyId).textFieldStyle(.linear).font(.lnMono).textInputAutocapitalization(.characters).autocorrectionDisabled()
          }
          LabeledField(label: "Team ID", hint: "Your 10-character team ID, under Membership.") {
            TextField("XYZ987WVUT", text: $teamId).textFieldStyle(.linear).font(.lnMono).textInputAutocapitalization(.characters).autocorrectionDisabled()
          }
          LabeledField(label: "Bundle ID", hint: "Your app's bundle identifier, which the pushes are for.") {
            TextField("com.example.app", text: $bundleId).textFieldStyle(.linear).font(.lnMono).textInputAutocapitalization(.never).autocorrectionDisabled()
          }
          ErrorText(message: error)
        }
        .padding(20)
      }
      .scrollDismissesKeyboard(.interactively)
      .panelScreen("Apple push key")
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Save") { Task { await save() } }.disabled(saving || !ready)
        }
      }
    }
    .presentationDetents([.large])
    .onAppear {
      keyId = settings.keyId
      teamId = settings.teamId
      bundleId = settings.bundleId
    }
  }

  private func save() async {
    struct Input: Encodable, Sendable { let project, keyId, teamId, bundleId: String; let key: String? }
    struct Output: Decodable, Sendable { let settings: PushSettings }
    let pem = key.trimmingCharacters(in: .whitespacesAndNewlines)
    let input = Input(
      project: projectId,
      keyId: keyId.trimmingCharacters(in: .whitespaces),
      teamId: teamId.trimmingCharacters(in: .whitespaces),
      bundleId: bundleId.trimmingCharacters(in: .whitespaces),
      key: pem.isEmpty ? nil : pem
    )
    saving = true
    error = ""
    defer { saving = false }
    do {
      let output: Output = try await session.send("/v1/admin/push/settings", method: "PUT", body: input)
      onSave(output.settings)
      dismiss()
    } catch {
      self.error = error.localizedDescription
    }
  }
}
