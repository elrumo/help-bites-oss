import SwiftUI

/// The `PUSH_LIMITS` of shared/push.ts the compose form keeps, ported by hand (tests/pushNativeParity.test.ts).
enum PushLimits {
  static let title = 120
  static let body = 500
  /// The custom payload, as JSON.
  static let payloadBytes = 2048
  /// App versions one push may target.
  static let versions = 20
  /// How far ahead a push may be scheduled.
  static let scheduleDays = 60
  /// A payload key (`PAYLOAD_KEY_RE`); `aps` and the push id's own key (`PUSH_ID_KEY`) are taken.
  static let payloadKey = "^[A-Za-z][A-Za-z0-9_-]{0,39}$"
  static let reservedKeys = ["aps", "hbPush"]
}

/// A project's app push notifications (web: projects/[id]/push.vue, docs/PUSH.md): the APNs key, the installs a
/// push can reach, the pushes with what came of them, and what the app reported about its own notifications.
struct PushScreen: View {
  let projectId: String
  @Environment(SessionStore.self) private var session
  @State private var overview: PushOverview?
  @State private var stats: PushStats?
  @State private var days = 30
  @State private var loading = true
  @State private var error = ""
  @State private var statsError = ""
  @State private var composing = false
  @State private var editingKey = false
  @State private var forgetting = false
  @State private var deleting: PushItem?
  /// The local notification whose days are open.
  @State private var expanded: String?

  private var settings: PushSettings { overview?.settings ?? .empty }
  private var deletingName: String { deleting.map { $0.title.isEmpty ? $0.body : $0.title } ?? "" }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        VStack(alignment: .leading, spacing: 4) {
          Text("Push notifications").font(.lnHeading).foregroundStyle(Theme.textHighlighted)
          Text("Send notifications to your iPhone, iPad and Mac app through Apple's push service, and see what they did: how many devices took each push and how many people opened it, and the same for the notifications your app posts itself.")
            .font(.lnMeta).foregroundStyle(Theme.textMuted)
        }
        ErrorText(message: error)
        if loading && overview == nil {
          SkeletonRows(count: 4)
        } else if let overview {
          keyPanel
          installsPanel(overview.installs)
          pushesPanel(overview.pushes)
          notificationsPanel
        }
      }
      .frame(maxWidth: 760, alignment: .leading)
      .padding(.horizontal, 20)
      .padding(.vertical, 28)
      .frame(maxWidth: .infinity)
    }
    .refreshable {
      await load()
      await loadStats()
    }
    .projectScreen(projectId, "Push")
    .toolbar {
      ToolbarItem(placement: .primaryAction) {
        Button { composing = true } label: { Label("New push", systemImage: "plus") }.disabled(!settings.configured)
      }
    }
    .sheet(isPresented: $composing) {
      PushComposeSheet(projectId: projectId, groups: overview?.installs.groups ?? []) { push in
        overview?.pushes.insert(push, at: 0)
        // A push sent now leaves "scheduled" within moments.
        Task {
          try? await Task.sleep(for: .seconds(3))
          await load()
        }
      }
    }
    .sheet(isPresented: $editingKey) {
      PushKeySheet(projectId: projectId, settings: settings) { overview?.settings = $0 }
    }
    .confirmationDialog("Forget the APNs key?", isPresented: $forgetting, titleVisibility: .visible) {
      Button("Forget key", role: .destructive) { Task { await forgetKey() } }
    } message: {
      Text("No push can go out until a key is added again. Installs stay registered.")
    }
    .confirmationDialog(
      "Delete “\(deletingName)”?",
      isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
      titleVisibility: .visible,
      presenting: deleting
    ) { push in
      Button("Delete push", role: .destructive) { Task { await delete(push) } }
    } message: { push in
      Text(push.status == "scheduled" ? "It is cancelled and never goes." : "It leaves the list. What your app reported about it stays in the numbers.")
    }
    .task { await load() }
    .task(id: days) { await loadStats() }
  }

  // MARK: Key

  private var keyPanel: some View {
    LegalPanel(title: "Apple push key", trailing: {
      if settings.configured { Tag(text: "Set up") }
    }, content: {
      if settings.configured {
        VStack(alignment: .leading, spacing: 6) {
          keyLine("Key ID", settings.keyId)
          keyLine("Team ID", settings.teamId)
          keyLine("Bundle ID", settings.bundleId)
        }
        if let updated = settings.updatedAt, !DateText.day(updated).isEmpty {
          Text("Updated \(DateText.day(updated)). The key itself is stored sealed and never shown.").font(.lnCaption).foregroundStyle(Theme.textMuted)
        }
        HStack(spacing: 8) {
          Button("Change") { editingKey = true }.buttonStyle(.lnSecondaryCompact)
          Button("Forget key") { forgetting = true }.buttonStyle(.lnGhost)
        }
      } else {
        Text("Add your token key from Apple Developer ▸ Keys (Apple Push Notifications service) to send pushes. One key serves development and release builds alike.")
          .font(.lnMeta).foregroundStyle(Theme.textMuted)
        Button { editingKey = true } label: { Label("Add key", systemImage: "key") }.buttonStyle(.lnPrimaryCompact)
      }
    })
  }

  private func keyLine(_ label: LocalizedStringKey, _ value: String) -> some View {
    HStack(spacing: 8) {
      Text(label).font(.lnMeta).foregroundStyle(Theme.textMuted).frame(minWidth: Metrics.scaled(80), alignment: .leading)
      Text(value).font(.lnMono).foregroundStyle(Theme.textHighlighted).textSelection(.enabled)
    }
  }

  // MARK: Installs

  private func installsPanel(_ installs: PushOverview.Installs) -> some View {
    LegalPanel(title: "Installs", trailing: {
      Text(PushText.installs(installs.total)).font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
    }, content: {
      if installs.groups.isEmpty {
        Text("No installs yet. Your app registers each one with the project's public key when Apple gives it a token; docs/PUSH.md has the Swift file to paste.")
          .font(.lnMeta).foregroundStyle(Theme.textMuted)
      } else {
        VStack(spacing: 0) {
          ForEach(Array(installs.groups.enumerated()), id: \.offset) { index, group in
            HStack(spacing: 8) {
              Text(PushText.platform(group.platform)).font(.lnRow).foregroundStyle(Theme.text).lineLimit(1)
              Text(group.appVersion.isEmpty ? String(localized: "No version") : group.appVersion).font(.lnMono).foregroundStyle(Theme.textMuted).lineLimit(1)
              Tag(text: group.sandbox ? "Development" : "Release")
              Spacer(minLength: 8)
              Text(group.count.formatted()).font(.lnMetaMedium).foregroundStyle(Theme.textHighlighted).monospacedDigit()
            }
            .padding(.vertical, 7)
            if index < installs.groups.count - 1 { Rectangle().fill(Theme.border).frame(height: Hairline.width) }
          }
        }
      }
    })
  }

  // MARK: Pushes

  private func pushesPanel(_ pushes: [PushItem]) -> some View {
    LegalPanel(title: "Pushes", trailing: {
      Button { composing = true } label: { Label("New push", systemImage: "plus") }
        .buttonStyle(.lnSecondaryCompact).disabled(!settings.configured)
    }, content: {
      if pushes.isEmpty {
        Text(settings.configured ? "No pushes yet. Try a test send to a development build first." : "Add the key above, then send your first push.")
          .font(.lnMeta).foregroundStyle(Theme.textMuted)
      } else {
        VStack(spacing: 0) {
          ForEach(pushes) { push in
            PushRow(push: push) { deleting = push }
            if push.id != pushes.last?.id { Rectangle().fill(Theme.border).frame(height: Hairline.width) }
          }
        }
      }
    })
  }

  // MARK: The app's own notifications

  private var notificationsPanel: some View {
    LegalPanel(title: "Your app's notifications", trailing: {
      Menu {
        Picker("Period", selection: $days) { ForEach([7, 30, 90], id: \.self) { Text("Last \($0) days").tag($0) } }
      } label: { Label("Last \(days) days", systemImage: "calendar") }
        .menuStyle(.button).buttonStyle(.lnSecondaryCompact).fixedSize()
    }, content: {
      Text("What your app reported about the notifications it posts itself, such as a reminder, a tip or an update alert, by kind and detail. An install is counted once a day for each action. Pick a row for its days.")
        .font(.lnMeta).foregroundStyle(Theme.textMuted)
      ErrorText(message: statsError)
      if let stats {
        if stats.notifications.isEmpty {
          Text("Nothing reported yet. Your app reports sent, opened, tried and closed with POST /v1/push/{key}/events; docs/PUSH.md shows how.")
            .font(.lnMeta).foregroundStyle(Theme.textMuted)
        } else {
          VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
              ForEach(PushText.actions, id: \.id) { action in
                Text(action.label).font(.lnCaptionMedium).foregroundStyle(Theme.textMuted).frame(maxWidth: .infinity, alignment: .trailing)
              }
            }
            .padding(.bottom, 4)
            ForEach(stats.notifications) { item in
              Rectangle().fill(Theme.border).frame(height: Hairline.width)
              notificationRow(item, stats)
            }
          }
          .animation(.default, value: expanded)
        }
      } else {
        SkeletonRows(count: 2)
      }
    })
  }

  private func notificationRow(_ item: PushStats.Notification, _ stats: PushStats) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Button { expanded = expanded == item.id ? nil : item.id } label: {
        VStack(alignment: .leading, spacing: 6) {
          HStack(spacing: 6) {
            Text(item.kind).font(.lnRow).foregroundStyle(Theme.textHighlighted).lineLimit(1)
            if !item.detail.isEmpty { Text(item.detail).font(.lnMono).foregroundStyle(Theme.textMuted).lineLimit(1) }
            Spacer(minLength: 4)
            Image(systemName: "chevron.right").font(.app(size: 11, weight: .semibold)).foregroundStyle(Theme.textDimmed)
              .rotationEffect(.degrees(expanded == item.id ? 90 : 0))
          }
          tallies(item.actions)
        }
        .padding(.vertical, 8)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(expanded == item.id ? .isSelected : [])
      if expanded == item.id {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(byDay(item, stats)) { day in
            VStack(alignment: .leading, spacing: 2) {
              Text(dayLabel(day.day)).font(.lnCaptionMedium).foregroundStyle(Theme.textToned)
              tallies(day.actions)
            }
            .padding(.vertical, 6)
          }
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 8)
        .background(Theme.elevated.opacity(0.5), in: RoundedRectangle(cornerRadius: Metrics.radius))
        .padding(.bottom, 8)
        .transition(.opacity)
      }
    }
  }

  /// Each action's count, with the installs it came from under it.
  private func tallies(_ actions: [String: PushStats.Tally]) -> some View {
    HStack(spacing: 0) {
      ForEach(PushText.actions, id: \.id) { action in
        let count = (actions[action.id]?.count ?? 0).formatted()
        let installs = PushText.installs(actions[action.id]?.installs ?? 0)
        VStack(alignment: .trailing, spacing: 1) {
          Text(count).font(.lnMetaMedium).foregroundStyle(actions[action.id] == nil ? Theme.textDimmed : Theme.textHighlighted)
          Text(installs).font(.lnCaption).foregroundStyle(Theme.textMuted).lineLimit(1).minimumScaleFactor(0.8)
        }
        .monospacedDigit()
        .frame(maxWidth: .infinity, alignment: .trailing)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(action.label)
        .accessibilityValue("\(count), \(installs)")
      }
    }
  }

  private struct DayTallies: Identifiable { let day: String; let actions: [String: PushStats.Tally]; var id: String { day } }

  /// The days of one local notification, newest first, each action's numbers that day.
  private func byDay(_ item: PushStats.Notification, _ stats: PushStats) -> [DayTallies] {
    let rows = stats.days.filter { $0.kind == item.kind && $0.detail == item.detail }
    return Dictionary(grouping: rows, by: \.day).sorted { $0.key > $1.key }.map { entry in
      let actions = Dictionary(entry.value.map { ($0.action, PushStats.Tally(count: $0.count, installs: $0.installs)) }) { a, b in
        PushStats.Tally(count: a.count + b.count, installs: a.installs + b.installs)
      }
      return DayTallies(day: entry.key, actions: actions)
    }
  }

  /// "Dec 12" for the server's UTC day "2026-12-12".
  private func dayLabel(_ day: String) -> String {
    guard let date = try? Date(day + "T00:00:00Z", strategy: .iso8601) else { return day }
    var style = Date.FormatStyle.dateTime.month(.abbreviated).day().weekday(.abbreviated)
    style.timeZone = .gmt
    return date.formatted(style)
  }

  // MARK: Requests

  private func load() async {
    let query = ["project": projectId]
    if overview == nil, let last: PushOverview = session.peek("/v1/admin/push", query: query) { overview = last; loading = false }
    do {
      overview = try await session.get("/v1/admin/push", query: query)
      error = ""
    } catch {
      if case APIError.cancelled = error { return }
      self.error = error.localizedDescription
    }
    loading = false
  }

  private func loadStats() async {
    let query = ["project": projectId, "days": String(days)]
    if let last: PushStats = session.peek("/v1/admin/push/stats", query: query) { stats = last }
    do {
      stats = try await session.get("/v1/admin/push/stats", query: query)
      statsError = ""
    } catch {
      if case APIError.cancelled = error { return }
      statsError = error.localizedDescription
    }
  }

  private func delete(_ push: PushItem) async {
    error = ""
    do {
      try await session.delete("/v1/admin/push/\(push.id)?project=\(projectId)")
      overview?.pushes.removeAll { $0.id == push.id }
    } catch {
      self.error = error.localizedDescription
    }
  }

  private func forgetKey() async {
    error = ""
    do {
      try await session.delete("/v1/admin/push/settings?project=\(projectId)")
      overview?.settings = .empty
    } catch {
      self.error = error.localizedDescription
    }
  }
}

/// One push: what it said, who it went to, and what came of it.
private struct PushRow: View {
  let push: PushItem
  let onDelete: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(push.title.isEmpty ? push.body : push.title).font(.lnRow).foregroundStyle(Theme.textHighlighted).lineLimit(2)
        Spacer(minLength: 8)
        Tag(text: PushText.status(push.status))
        // One that is being sent cannot be stopped.
        if push.status != "sending" { IconButton(systemImage: "trash", label: "Delete push", action: onDelete) }
      }
      if !push.title.isEmpty && !push.body.isEmpty {
        Text(push.body).font(.lnMeta).foregroundStyle(Theme.text).lineLimit(3)
      }
      Text([when, PushText.audience(push.audience)].filter { !$0.isEmpty }.joined(separator: " · "))
        .font(.lnCaption).foregroundStyle(Theme.textMuted)
      if !push.payload.isEmpty {
        Text(push.payload.sorted { $0.key < $1.key }.map { "\($0.key): \($0.value.display)" }.joined(separator: "   "))
          .font(.lnMono).foregroundStyle(Theme.textMuted).lineLimit(2)
      }
      if push.status != "scheduled" {
        FlowLayout(spacing: 18) {
          stat("Targeted", push.counts.targeted.formatted())
          stat("Accepted", push.counts.accepted.formatted())
          stat("Failed", push.counts.failed.formatted())
          stat("Unregistered", push.counts.unregistered.formatted())
          stat("Opened", push.opened.installs.formatted())
          stat("Open rate", push.openRate.map(PushText.percent) ?? "–")
        }
        .padding(.top, 2)
      }
      if !push.reasons.isEmpty {
        Text("Apple refused: \(reasons)")
          .font(.lnCaption).foregroundStyle(Theme.warning)
      }
      ErrorText(message: push.error)
    }
    .padding(.vertical, 10)
  }

  /// APNs' reasons, most common first: "BadDeviceToken 3, Unregistered 1".
  private var reasons: String { push.reasons.sorted { $0.value > $1.value }.map { "\($0.key) \($0.value)" }.joined(separator: ", ") }

  private var when: String {
    let date = { (raw: String?) in DateText.date(raw)?.formatted(date: .abbreviated, time: .shortened) ?? "" }
    switch push.status {
    case "scheduled": return String(localized: "Goes \(date(push.sendAt))")
    case "sending": return String(localized: "Sending now")
    case "sent": return String(localized: "Sent \(date(push.sentAt ?? push.sendAt))")
    default: return date(push.sentAt ?? push.createdAt)
    }
  }

  private func stat(_ label: LocalizedStringKey, _ value: String) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      Text(value).font(.lnRow).foregroundStyle(Theme.textHighlighted).monospacedDigit()
      Text(label).font(.lnCaption).foregroundStyle(Theme.textMuted)
    }
    .accessibilityElement(children: .combine)
  }
}
