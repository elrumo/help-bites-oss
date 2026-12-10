import SwiftUI

/// TestFlight usage under the App Store source (web: the TestFlight section of projects/[id]/revenue.vue):
/// installs, sessions, crashes, invites and feedback, in total and for each app's newest builds.
/// It loads on its own, so a key that only reads sales shows a note here and leaves the revenue alone.
/// Each app's Import feedback switch brings its TestFlight feedback and crash reports into the inbox and its testers
/// into Contacts (TestflightImport).
struct TestflightSection: View {
  let projectId: String
  @Environment(SessionStore.self) private var session
  @State private var report: TestflightReport?
  @State private var loading = true
  @State private var error = ""
  @State private var importing: TestflightImport?
  @State private var savingImport = false
  @State private var importError = ""

  private func tiles(_ totals: TestflightReport.Counts) -> [(label: String, value: Int)] {
    [(String(localized: "Installs"), totals.installs), (String(localized: "Sessions"), totals.sessions), (String(localized: "Crashes"), totals.crashes), (String(localized: "Invites"), totals.invites), (String(localized: "Feedback"), totals.feedback)]
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      SectionLabel("TestFlight")
      if loading {
        RoundedRectangle(cornerRadius: Metrics.radiusLarge).fill(Theme.elevated).frame(height: 92).redacted(reason: .placeholder)
      } else if !error.isEmpty {
        Label { VStack(alignment: .leading, spacing: 2) { Text("TestFlight could not be read").font(.lnRow); Text(error).font(.lnMeta) } } icon: { Image(systemName: "exclamationmark.triangle") }
          .foregroundStyle(Theme.warning).padding(12).frame(maxWidth: .infinity, alignment: .leading)
          .background(Theme.warning.opacity(0.08), in: RoundedRectangle(cornerRadius: Metrics.radius))
      } else if let report, report.apps.contains(where: { !$0.builds.isEmpty }) {
        Text("Beta usage of each app's newest builds, as TestFlight reports it.").font(.lnCaption).foregroundStyle(Theme.textMuted)
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 110), spacing: 12)], spacing: 12) {
          ForEach(tiles(report.totals), id: \.label) { tile in
            VStack(alignment: .leading, spacing: 4) {
              Text(tile.label).font(.lnCaption).foregroundStyle(Theme.textMuted)
              Text(tile.value.formatted()).font(.app(size: 24, weight: .semibold)).monospacedDigit().foregroundStyle(Theme.textHighlighted).lineLimit(1).minimumScaleFactor(0.6)
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .overlay(RoundedRectangle(cornerRadius: Metrics.radiusLarge).strokeBorder(Theme.border))
            .accessibilityElement(children: .combine)
          }
        }
        ForEach(report.apps.filter { !$0.builds.isEmpty }) { app in
          VStack(alignment: .leading, spacing: 6) {
            HStack { Text(app.name).font(.lnCallout.weight(.medium)).foregroundStyle(Theme.text); Spacer(minLength: 8); Text(app.bundleId).font(.lnCaption).foregroundStyle(Theme.textMuted).lineLimit(1) }
            if let importing {
              Toggle("Import feedback", isOn: Binding(get: { importing.appIds.contains(app.id) }, set: { on in Task { await setImport(app.id, on) } }))
                .font(.lnCaption).foregroundStyle(Theme.textMuted).disabled(savingImport)
            }
            Card {
              ForEach(app.builds) { build in
                CardRow(divider: build.id != app.builds.last?.id) { buildRow(build) }
              }
            }
          }
        }
        if let importing { importStatus(importing) }
      } else {
        Text("No builds have been uploaded to TestFlight yet.").font(.lnCaption).foregroundStyle(Theme.textDimmed)
      }
    }
    .task(id: projectId) { await load() }
  }

  /// "Build 1.4 (12)", then installs · sessions · crashes · feedback and when it was uploaded.
  private func buildRow(_ build: TestflightReport.Build) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 8) {
        Text("Build \(build.version.isEmpty ? "?" : build.version) (\(build.build))").font(.lnCallout).foregroundStyle(Theme.text).lineLimit(1)
        if build.expired { Tag(text: String(localized: "Expired")) }
        Spacer(minLength: 8)
        Text(Money.logTime(build.uploadedAt)).font(.lnCaption).foregroundStyle(Theme.textMuted)
      }
      Text("\(build.installs.formatted()) installs · \(build.sessions.formatted()) sessions · \(build.crashes.formatted()) crashes · \(build.invites.formatted()) invites · \(build.feedback.formatted()) feedback")
        .font(.lnCaption).monospacedDigit().foregroundStyle(Theme.textMuted)
    }
    .accessibilityElement(children: .combine)
  }

  /// Where the import stands: what came in, when it last ran, its last error, and Import now.
  private func importStatus(_ state: TestflightImport) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(state.appIds.isEmpty
        ? String(localized: "Turn on Import feedback on an app to bring its TestFlight feedback and crash reports into the inbox, where you can reply by email, and its testers into Contacts (never subscribed to marketing).")
        : String(localized: "Feedback and crash reports come into the inbox and testers into Contacts every 30 minutes: \(state.imported.feedback) feedback, \(state.imported.crashes) crashes and \(state.imported.testers) testers so far."))
        .font(.lnCaption).foregroundStyle(Theme.textMuted)
      if let last = state.lastRunAt { Text("Last run \(Money.logTime(last))").font(.lnCaption).foregroundStyle(Theme.textDimmed) }
      if !state.lastError.isEmpty { Text(state.lastError).font(.lnCaption).foregroundStyle(Theme.error) }
      if !importError.isEmpty { Text(importError).font(.lnCaption).foregroundStyle(Theme.error) }
      if !state.appIds.isEmpty {
        Button { Task { await runImport() } } label: {
          HStack(spacing: 6) { if state.running { ProgressView().controlSize(.small) }; Text(state.running ? "Importing…" : "Import now") }
        }
        .buttonStyle(.lnSecondaryCompact).disabled(state.running)
      }
    }
    .padding(12).frame(maxWidth: .infinity, alignment: .leading)
    .overlay(RoundedRectangle(cornerRadius: Metrics.radiusLarge).strokeBorder(Theme.border))
  }

  private func load() async {
    struct Output: Decodable, Sendable { let report: TestflightReport }
    do {
      let output: Output = try await session.get("/v1/admin/revenue/testflight", query: ["project": projectId])
      report = output.report
      error = ""
      await loadImport()
    } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    loading = false
  }

  private struct ImportOutput: Decodable, Sendable { let `import`: TestflightImport }

  /// Reads the import's state; while a run goes, again every few seconds for its counts.
  private func loadImport() async {
    guard let output: ImportOutput = try? await session.get("/v1/admin/revenue/testflight/import", query: ["project": projectId]) else { return }
    importing = output.import
    if output.import.running {
      try? await Task.sleep(for: .seconds(4))
      if !Task.isCancelled { await loadImport() }
    }
  }

  private func setImport(_ appId: String, _ on: Bool) async {
    guard let current = importing else { return }
    struct Input: Encodable, Sendable { let appIds: [String] }
    savingImport = true
    defer { savingImport = false }
    do {
      let ids = on ? current.appIds + [appId] : current.appIds.filter { $0 != appId }
      let output: ImportOutput = try await session.send("/v1/admin/revenue/testflight/import?project=\(projectId)", method: "PUT", body: Input(appIds: ids))
      importing = output.import
      importError = ""
    } catch { importError = error.localizedDescription }
  }

  private func runImport() async {
    do {
      let output: ImportOutput = try await session.send("/v1/admin/revenue/testflight/import/run?project=\(projectId)")
      importing = output.import
      importError = ""
      await loadImport()
    } catch { importError = error.localizedDescription }
  }
}
