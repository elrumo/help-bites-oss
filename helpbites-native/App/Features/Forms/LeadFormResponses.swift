import SwiftUI

/// A questionnaire's responses (web: the responses of projects/[id]/forms/[formId].vue): a tally per
/// question over every response, then the responses newest first, a page at a time. Swipe one (or
/// open its menu) to delete it; Export hands the CSV of them all to the share sheet.
struct LeadFormResponsesScreen: View {
  let projectId: String
  let form: LeadForm
  @Environment(SessionStore.self) private var session
  @State private var results: LeadFormResults?
  @State private var responses: [LeadFormResponse] = []
  @State private var total = 0
  @State private var loading = true
  @State private var loadingMore = false
  @State private var exporting = false
  @State private var error = ""
  @State private var deleting: LeadFormResponse?
  @State private var shared: PreviewItem?

  private static let pageSize = 50
  private var base: String { "/v1/admin/lead-forms/\(form.id)" }

  var body: some View {
    List {
      if !error.isEmpty { ErrorText(message: error).linearRow() }
      if loading && responses.isEmpty && results == nil {
        SkeletonRows(count: 4).linearRow()
      } else if total == 0 && error.isEmpty {
        EmptyState(systemImage: "chart.bar.xaxis", title: "No responses yet", message: "Answers show here as people send the questionnaire, each response on its own.")
          .linearRow().transition(.opacity)
      } else {
        if let results, !results.fields.isEmpty {
          GroupHeader(title: "Results", count: results.total).linearRow().padding(.top, 8)
          ForEach(results.fields) { field in
            LeadFormResultRow(field: field, options: form.fields.first { $0.key == field.key }?.options ?? []).linearRow()
          }
          .transition(.opacity)
        }
        GroupHeader(title: "Responses", count: total).linearRow().padding(.top, 8)
        ForEach(responses) { response in
          row(response)
            .linearRow()
            .contextMenu {
              Button(role: .destructive) { deleting = response } label: { Label("Delete response", systemImage: "trash") }
            }
            .swipeActions(allowsFullSwipe: false) {
              Button { deleting = response } label: { Label("Delete", systemImage: "trash") }.tint(Theme.error)
            }
            .transition(.opacity)
        }
        if responses.count < total {
          HStack {
            Spacer()
            Button { Task { await loadMore() } } label: {
              if loadingMore { ProgressView().controlSize(.small) } else { Text("Load more") }
            }
            .buttonStyle(.lnSecondaryCompact).disabled(loadingMore)
            Spacer()
          }
          .padding(.vertical, 8)
          .linearRow()
        }
      }
    }
    .linearList()
    .refreshable { await load() }
    .task { await load() }
    .projectScreen(projectId, "Responses")
    .toolbar {
      ToolbarItem(placement: .primaryAction) {
        Button { Task { await exportCSV() } } label: { Label("Export CSV", systemImage: "square.and.arrow.up") }
          .disabled(total == 0 || exporting)
      }
    }
    .sheet(item: $shared) { ShareSheet(url: $0.url).presentationDetents([.medium, .large]) }
    .confirmationDialog("Delete this response?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible, presenting: deleting) { response in
      Button("Delete response", role: .destructive) { Task { await delete(response) } }
    } message: { _ in Text("Its answers leave the results and the CSV for good.") }
  }

  // MARK: Rows

  /// When, in which language, and each answer on a line, in the form's order (hidden fields too: they carry context).
  private func row(_ response: LeadFormResponse) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 6) {
        Text(verbatim: DateText.date(response.createdAt)?.formatted(date: .abbreviated, time: .shortened) ?? "—").font(.lnCaptionMedium).foregroundStyle(Theme.textHighlighted)
        if !response.locale.isEmpty { Text(verbatim: ContentLocale.name(response.locale)).font(.lnCaption).foregroundStyle(Theme.textMuted) }
        Spacer(minLength: 0)
      }
      ForEach(answers(response), id: \.key) { answer in
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Text(verbatim: answer.label).font(.lnMeta).foregroundStyle(Theme.textMuted).lineLimit(1)
          Text(verbatim: answer.value).font(.lnMeta).foregroundStyle(Theme.text).lineLimit(3).layoutPriority(1)
        }
      }
      if response.answers.isEmpty { Text("No answers").font(.lnMeta).foregroundStyle(Theme.textDimmed) }
    }
    .padding(.vertical, 10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .contentShape(Rectangle())
  }

  private func answers(_ response: LeadFormResponse) -> [(key: String, label: String, value: String)] {
    let known = form.fields.map(\.key)
    let keys = known.filter { response.answers[$0] != nil } + response.answers.keys.filter { !known.contains($0) }.sorted()
    return keys.compactMap { key in
      guard let value = response.answers[key] else { return nil }
      let label = form.fields.first { $0.key == key }.map { $0.label.isEmpty ? key : $0.label } ?? key
      return (key, label, Self.text(value))
    }
  }

  static func text(_ value: JSONValue) -> String {
    switch value {
    case .string(let text): text
    case .number(let number): number.formatted()
    case .bool(let on): on ? String(localized: "Yes") : String(localized: "No")
    case .array(let items): items.map(text).joined(separator: ", ")
    case .null: "—"
    case .object: "…"
    }
  }

  // MARK: Actions

  private func load() async {
    loading = true
    defer { loading = false }
    do {
      let page: LeadFormResponsesPage = try await session.get("\(base)/responses", query: ["offset": "0", "limit": "\(Self.pageSize)"])
      let tally: LeadFormResults = try await session.get("\(base)/results")
      withAnimation(.snappy) { responses = page.responses; total = page.total; results = tally }
      error = ""
    } catch {
      if case APIError.cancelled = error { return }
      self.error = error.localizedDescription
    }
  }

  private func loadMore() async {
    guard !loadingMore else { return }
    loadingMore = true
    defer { loadingMore = false }
    do {
      let page: LeadFormResponsesPage = try await session.get("\(base)/responses", query: ["offset": "\(responses.count)", "limit": "\(Self.pageSize)"])
      let seen = Set(responses.map(\.id))
      withAnimation(.snappy) { responses += page.responses.filter { !seen.contains($0.id) }; total = page.total }
    } catch {
      if case APIError.cancelled = error { return }
      self.error = error.localizedDescription
    }
  }

  private func delete(_ response: LeadFormResponse) async {
    error = ""
    do {
      try await session.delete("\(base)/responses/\(response.id)")
      withAnimation(.snappy) { responses.removeAll { $0.id == response.id }; total = max(0, total - 1) }
      // The tally moves with it.
      if let tally: LeadFormResults = try? await session.get("\(base)/results") { withAnimation(.snappy) { results = tally } }
    } catch {
      self.error = error.localizedDescription
    }
  }

  private func exportCSV() async {
    exporting = true
    error = ""
    defer { exporting = false }
    do {
      let data = try await session.download("\(base)/responses.csv")
      let url = FileManager.default.temporaryDirectory.appending(path: "\(form.key)-responses.csv")
      try data.write(to: url, options: .atomic)
      shared = PreviewItem(url: url)
    } catch {
      self.error = error.localizedDescription
    }
  }
}

/// One question's tally: a bar per option (count and share of those who answered), or a number's
/// spread and most common values. Text answers have no tally; they are read in the responses.
private struct LeadFormResultRow: View {
  let field: LeadFormResults.Field
  /// The form's options, to keep their order.
  let options: [String]
  @State private var grown = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(verbatim: field.label.isEmpty ? field.key : field.label).font(.lnRow).foregroundStyle(Theme.textHighlighted)
        Spacer(minLength: 8)
        Text(field.answered == 1 ? String(localized: "1 answer") : String(localized: "\(field.answered) answers")).font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
      }
      if let counts = field.counts {
        ForEach(bars(counts), id: \.value) { bar in
          let share = field.answered > 0 ? Double(bar.count) / Double(field.answered) : 0
          VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
              Text(verbatim: bar.label).font(.lnMeta).foregroundStyle(Theme.text).lineLimit(2)
              Spacer(minLength: 8)
              Text(verbatim: "\(bar.count) · \(share.formatted(.percent.precision(.fractionLength(0))))").font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
            }
            GeometryReader { box in
              ZStack(alignment: .leading) {
                Capsule().fill(Theme.elevated)
                Capsule().fill(Theme.accent).frame(width: box.size.width * (grown ? min(max(share, 0), 1) : 0))
              }
            }
            .frame(height: 6)
          }
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(Text(verbatim: "\(bar.label), \(bar.count), \(share.formatted(.percent.precision(.fractionLength(0))))"))
        }
      } else if let stats = field.stats {
        HStack(spacing: 0) {
          stat("Min", stats.min)
          stat("Median", stats.median)
          stat("Mean", stats.mean)
          stat("Max", stats.max)
        }
        if let values = field.values, !values.isEmpty {
          Text("Most common").font(.lnCaptionMedium).foregroundStyle(Theme.textMuted)
          FlowLayout(spacing: 6) {
            ForEach(values.prefix(12), id: \.value) { item in
              Text(verbatim: "\(Self.number(item.value)) × \(item.count)").font(.lnCaption).foregroundStyle(Theme.textToned).monospacedDigit()
                .padding(.horizontal, 8).frame(minHeight: Metrics.scaled(22))
                .overlay(Capsule().strokeBorder(Theme.border))
            }
          }
        }
      } else if field.answered > 0 {
        Text("Written answers: read them in the responses below.").font(.lnCaption).foregroundStyle(Theme.textMuted)
      }
    }
    .padding(.vertical, 10)
    .onAppear { withAnimation(.snappy.delay(0.1)) { grown = true } }
  }

  private func stat(_ title: LocalizedStringKey, _ value: Double) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(title).font(.lnCaption).foregroundStyle(Theme.textMuted)
      Text(verbatim: Self.number(value)).font(.lnRow).foregroundStyle(Theme.textHighlighted).monospacedDigit()
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  static func number(_ value: Double) -> String { value.formatted(.number.precision(.fractionLength(0...2))) }

  /// The form's options in its order, then any other value the tally has (an option since removed), most picked first.
  /// A checkbox counts "true" and "false".
  private func bars(_ counts: [String: Int]) -> [(value: String, label: String, count: Int)] {
    if field.type == "checkbox" {
      return [("true", String(localized: "Yes"), counts["true"] ?? 0), ("false", String(localized: "No"), counts["false"] ?? 0)]
    }
    let ordered = options.filter { counts[$0] != nil }
    let rest = counts.keys.filter { !ordered.contains($0) }.sorted { (counts[$0] ?? 0, $1) > (counts[$1] ?? 0, $0) }
    return (ordered + rest).map { ($0, $0, counts[$0] ?? 0) }
  }
}
