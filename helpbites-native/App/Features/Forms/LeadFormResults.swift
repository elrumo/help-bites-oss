import SwiftUI

/// A form's Results view (web: app/components/contacts/LeadFormResults.vue): an overview of when
/// answers came in, AI reviews of them (each kept with its date), every question added up, then a
/// questionnaire's responses newest first (swipe one to delete it; Export hands the CSV to the share
/// sheet) or a sign-up form's latest leads and the files they sent.
struct LeadFormResultsView: View {
  let projectId: String
  let form: LeadForm
  /// Edits wait in the editor: the results follow the saved form.
  var dirty = false
  @Environment(SessionStore.self) private var session
  @State private var results: LeadFormResults?
  @State private var reviews: [LeadFormReview] = []
  @State private var responses: [LeadFormResponse] = []
  @State private var total = 0
  @State private var leads: [Contact] = []
  @State private var loading = true
  @State private var loadingMore = false
  @State private var exporting = false
  @State private var reviewing = false
  @State private var error = ""
  @State private var deleting: LeadFormResponse?
  @State private var deletingReview: LeadFormReview?
  @State private var copied = ""
  @State private var shared: PreviewItem?

  private static let pageSize = 50
  private var base: String { "/v1/admin/lead-forms/\(form.id)" }
  private var answers: Int { results?.total ?? 0 }

  var body: some View {
    List {
      if dirty { Label("You have unsaved changes in Edit. The results follow the saved form.", systemImage: "exclamationmark.triangle").font(.lnCaption).foregroundStyle(Theme.warning).linearRow() }
      if !error.isEmpty { ErrorText(message: error).linearRow() }
      if loading && results == nil {
        SkeletonRows(count: 4).linearRow()
      } else if let results {
        if results.total == 0 && error.isEmpty {
          EmptyState(systemImage: "chart.bar.xaxis", title: form.isSurvey ? "No responses yet" : "No leads yet", message: form.isSurvey ? "Answers show here as people send the questionnaire." : "People who sign up show here, with what they answered.")
            .linearRow().transition(.opacity)
        } else {
          if let overview = results.overview { LeadFormOverview(form: form, total: results.total, overview: overview).linearRow().padding(.top, 8) }
          review.linearRow().padding(.top, 8)
          GroupHeader(title: "Answers by question", count: results.fields.count).linearRow().padding(.top, 8)
          ForEach(results.fields) { field in
            let saved = form.fields.first { $0.key == field.key }
            LeadFormResultRow(field: field, saved: saved, options: saved?.options ?? [], hidden: saved?.hidden == true, maxChoices: saved?.maxChoices ?? 0, survey: form.isSurvey).linearRow()
          }
          .transition(.opacity)
        }
        if form.isSurvey { responseRows } else { leadRows }
      }
    }
    .linearList()
    .refreshable { await load() }
    .task(id: form.updatedAt) { await load() }
    .toolbar {
      if form.isSurvey {
        ToolbarItem(placement: .primaryAction) {
          Button { Task { await exportCSV() } } label: { Label("Export CSV", systemImage: "square.and.arrow.up") }
            .disabled(total == 0 || exporting)
        }
      }
    }
    .sheet(item: $shared) { ShareSheet(url: $0.url).presentationDetents([.medium, .large]) }
    .confirmationDialog("Delete this response?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible, presenting: deleting) { response in
      Button("Delete response", role: .destructive) { Task { await delete(response) } }
    } message: { _ in Text("Its answers leave the results and the CSV for good.") }
    .confirmationDialog("Delete this review?", isPresented: Binding(get: { deletingReview != nil }, set: { if !$0 { deletingReview = nil } }), titleVisibility: .visible, presenting: deletingReview) { review in
      Button("Delete review", role: .destructive) { Task { await deleteReview(review) } }
    } message: { _ in Text("This cannot be undone.") }
  }

  // MARK: AI review

  private var review: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        Label("AI review", systemImage: "sparkles").font(.lnMetaMedium).foregroundStyle(Theme.textHighlighted)
        Spacer(minLength: 8)
        Button { Task { await runReview() } } label: {
          if reviewing { ProgressView().controlSize(.small) } else { Text(verbatim: reviews.isEmpty ? String(localized: "Review with AI") : String(localized: "Review again")) }
        }
        .buttonStyle(.lnPrimaryCompact).disabled(reviewing || answers == 0)
      }
      if reviewing {
        Text(answers == 1 ? String(localized: "Reading 1 answer…") : String(localized: "Reading \(answers) answers…")).font(.lnCaption).foregroundStyle(Theme.textMuted)
      }
      if let latest = reviews.first {
        reviewCard(latest)
        if reviews.count > 1 {
          DisclosureGroup {
            VStack(alignment: .leading, spacing: 10) { ForEach(reviews.dropFirst()) { reviewCard($0) } }.padding(.top, 8)
          } label: {
            Text("Earlier reviews (\(reviews.count - 1))").font(.lnMeta).foregroundStyle(Theme.textMuted)
          }
        }
      } else if !reviewing {
        Text("The AI reads the answers (never emails, names or phone numbers) and writes what stands out, the themes in written answers, what is worth acting on and what to change in the form. Each review is kept with its date.")
          .font(.lnCaption).foregroundStyle(Theme.textMuted)
      }
    }
    .padding(14)
    .background(Theme.panel, in: RoundedRectangle(cornerRadius: Metrics.radiusLarge))
    .overlay(RoundedRectangle(cornerRadius: Metrics.radiusLarge).strokeBorder(Theme.border))
  }

  private func reviewCard(_ review: LeadFormReview) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        VStack(alignment: .leading, spacing: 2) {
          Text(verbatim: DateText.date(review.createdAt)?.formatted(date: .abbreviated, time: .shortened) ?? "").font(.lnMetaMedium).foregroundStyle(Theme.textHighlighted)
          let fresh = answers - review.count
          Text(verbatim: [review.count == 1 ? String(localized: "1 answer") : String(localized: "\(review.count) answers"), fresh > 0 && review.id == reviews.first?.id ? (fresh == 1 ? String(localized: "1 new answer since") : String(localized: "\(fresh) new answers since")) : ""].filter { !$0.isEmpty }.joined(separator: " · "))
            .font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
        }
        Spacer(minLength: 8)
        IconButton(systemImage: copied == review.id ? "checkmark" : "doc.on.doc", label: "Copy review") {
          Clipboard.copy(review.text)
          copied = review.id
          Task { try? await Task.sleep(for: .seconds(1.5)); if copied == review.id { copied = "" } }
        }
        IconButton(systemImage: "trash", label: "Delete review") { deletingReview = review }
      }
      ErrorMarkdown(text: review.text)
    }
  }

  // MARK: Responses and leads

  @ViewBuilder private var responseRows: some View {
    if total > 0 {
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

  @ViewBuilder private var leadRows: some View {
    if !leads.isEmpty {
      GroupHeader(title: "Latest leads", count: form.stats.leads).linearRow().padding(.top, 8)
      ForEach(leads) { contact in
        let status = SubscriptionStatus.of(contact.subscription)
        HStack(spacing: 8) {
          Text(contact.displayName).font(.lnRow).foregroundStyle(Theme.textHighlighted).lineLimit(1)
          Spacer(minLength: 8)
          Tag(text: status.label, tint: status.tint)
          Text(DateText.short(contact.createdAt)).font(.lnCaption).foregroundStyle(Theme.textMuted)
        }
        .padding(.vertical, 8)
        .linearRow()
      }
      Text("They are contacts like everyone else: filter People by this form's segment to see them all.").font(.lnCaption).foregroundStyle(Theme.textMuted).linearRow()
    }
    if form.fields.contains(where: { $0.type == "file" }) {
      GroupHeader(title: "Files sent").linearRow().padding(.top, 8)
      LeadFileRows(projectId: projectId, formId: form.id, fields: form.fields).linearRow()
    }
  }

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
      let field = form.fields.first { $0.key == key }
      let label = field.map { $0.label.isEmpty ? key : $0.label } ?? key
      // A choice shows its options' words; a rating its score out of the highest.
      let shown: String = switch (field?.type, value) {
      case ("rating", .number(let score)): "\(score.formatted()) / \(field?.max ?? 10)"
      case (_, .string(let text)): field?.word(for: text) ?? text
      case (_, .array(let items)): items.map { item in if case .string(let text) = item { field?.word(for: text) ?? text } else { Self.text(item) } }.joined(separator: ", ")
      default: Self.text(value)
      }
      return (key, label, shown)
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
      let tally: LeadFormResults = try await session.get("\(base)/results")
      let saved: LeadFormReviews? = try? await session.get("\(base)/reviews")
      if form.isSurvey {
        let page: LeadFormResponsesPage = try await session.get("\(base)/responses", query: ["offset": "0", "limit": "\(Self.pageSize)"])
        withAnimation(.snappy) { responses = page.responses; total = page.total }
      } else if let page: ContactPage = try? await session.get("/v1/contacts", query: ["project": projectId, "leadForm": form.id, "limit": "10"]) {
        withAnimation(.snappy) { leads = page.contacts }
      }
      withAnimation(.snappy) { results = tally; reviews = saved?.reviews ?? reviews }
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

  /// Written in the app's language; the server saves it next to the earlier ones.
  private func runReview() async {
    struct Body: Encodable, Sendable { let locale: String }
    reviewing = true
    error = ""
    defer { reviewing = false }
    do {
      let made: LeadFormReviewEnvelope = try await session.send("\(base)/reviews", body: Body(locale: Locale.current.language.languageCode?.identifier ?? "en"))
      withAnimation(.snappy) { reviews.insert(made.review, at: 0) }
    } catch {
      self.error = error.localizedDescription
    }
  }

  private func deleteReview(_ review: LeadFormReview) async {
    error = ""
    do {
      try await session.delete("\(base)/reviews/\(review.id)")
      withAnimation(.snappy) { reviews.removeAll { $0.id == review.id } }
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

/// The top of the results: how many answers came in (this week against the last), when, how
/// complete they are (or, for a sign-up form, how many are on the list), a bar per day for the
/// last 30 days, and the languages they came in.
private struct LeadFormOverview: View {
  let form: LeadForm
  let total: Int
  let overview: LeadFormResults.Overview

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 10, alignment: .top)], alignment: .leading, spacing: 10) {
        tile(form.isSurvey ? "Responses" : "Leads", value: total.formatted(), note: "\(String(localized: "\(overview.last7) in the last 7 days")) · \(trend)")
        if form.isSurvey {
          tile("Completion", value: "\(overview.completion)%", note: String(localized: "How much of the form the average answer fills in."))
        } else {
          let share = form.stats.leads > 0 ? Int((Double(form.stats.confirmed) / Double(form.stats.leads) * 100).rounded()) : 0
          tile("On the list", value: form.stats.confirmed.formatted(), note: String(localized: "\(share)% of leads confirmed"))
        }
        tile("Latest answer", value: overview.last.map { DateText.short($0) } ?? String(localized: "Nothing yet"), note: overview.first.map { String(localized: "First on \(DateText.day($0))") } ?? "")
      }
      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Text("Last 30 days").font(.lnCaptionMedium).foregroundStyle(Theme.textMuted)
          Spacer()
          Text(verbatim: overview.last30.formatted()).font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
        }
        let most = max(overview.daily.max() ?? 0, 1)
        HStack(alignment: .bottom, spacing: 2) {
          ForEach(Array(overview.daily.enumerated()), id: \.offset) { _, count in
            RoundedRectangle(cornerRadius: 2)
              .fill(count > 0 ? Theme.accent : Theme.elevated)
              .frame(maxWidth: .infinity)
              .frame(height: max(3, 56 * CGFloat(count) / CGFloat(most)))
          }
        }
        .frame(height: 56, alignment: .bottom)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(overview.last30) answers in the last 30 days, one bar a day"))
        HStack {
          Text(verbatim: Date.now.addingTimeInterval(-29 * 86_400).formatted(.dateTime.month(.abbreviated).day())).font(.lnCaption).foregroundStyle(Theme.textDimmed)
          Spacer()
          Text("Today").font(.lnCaption).foregroundStyle(Theme.textDimmed)
        }
      }
      if !overview.locales.isEmpty {
        VStack(alignment: .leading, spacing: 6) {
          Text("Languages").font(.lnCaptionMedium).foregroundStyle(Theme.textMuted)
          FlowLayout(spacing: 6) {
            ForEach(overview.locales, id: \.locale) { language in
              Text(verbatim: "\(language.locale.isEmpty ? String(localized: "Not sent") : ContentLocale.name(language.locale)) · \(language.count)")
                .font(.lnCaption).foregroundStyle(Theme.textToned).monospacedDigit()
                .padding(.horizontal, 8).frame(minHeight: Metrics.scaled(22))
                .overlay(Capsule().strokeBorder(Theme.border))
            }
          }
        }
      }
    }
    .padding(.vertical, 6)
  }

  private var trend: String {
    if overview.last7 > overview.prev7 { return String(localized: "up from \(overview.prev7)") }
    if overview.last7 < overview.prev7 { return String(localized: "down from \(overview.prev7)") }
    return String(localized: "same as the week before")
  }

  private func tile(_ title: LocalizedStringKey, value: String, note: String) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title).font(.lnCaptionMedium).foregroundStyle(Theme.textMuted)
      Text(verbatim: value).font(.lnTitle).foregroundStyle(Theme.textHighlighted).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
      if !note.isEmpty { Text(verbatim: note).font(.lnCaption).foregroundStyle(Theme.textMuted).fixedSize(horizontal: false, vertical: true) }
    }
    .padding(12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Theme.panel, in: RoundedRectangle(cornerRadius: Metrics.radiusLarge))
    .overlay(RoundedRectangle(cornerRadius: Metrics.radiusLarge).strokeBorder(Theme.border))
  }
}

/// One question's tally: a bar per option (count and share of those who answered) and "Other",
/// a number's spread and most common values, or the newest written answers.
private struct LeadFormResultRow: View {
  let field: LeadFormResults.Field
  /// The form's field, for what its options say and a rating's highest score.
  let saved: LeadFormField?
  /// The form's options, to keep their order.
  let options: [String]
  let hidden: Bool
  let maxChoices: Int
  let survey: Bool
  @State private var grown = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(verbatim: field.label.isEmpty ? field.key : field.label).font(.lnRow).foregroundStyle(Theme.textHighlighted)
        if hidden { Text("sent by your site or app").font(.lnCaption).foregroundStyle(Theme.textDimmed) }
        Spacer(minLength: 8)
        Text(field.answered == 1 ? String(localized: "1 answer") : String(localized: "\(field.answered) answers")).font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
      }
      if field.type == "rating", let counts = field.counts {
        let most = Swift.max(saved?.max ?? 0, counts.count)
        if let stats = field.stats {
          Text(verbatim: String(localized: "Average \(Self.number(stats.mean)) out of \(most)")).font(.lnHeading).foregroundStyle(Theme.textHighlighted).monospacedDigit()
        }
        let top = counts.values.max() ?? 0
        ForEach(counts.keys.sorted { (Int($0) ?? 0) < (Int($1) ?? 0) }, id: \.self) { score in bar(score, counts[score] ?? 0, top: (counts[score] ?? 0) > 0 && counts[score] == top) }
      } else if let counts = field.counts {
        let top = counts.values.max() ?? 0
        ForEach(bars(counts), id: \.value) { item in bar(item.label, item.count, top: item.count > 0 && item.count == top) }
        if let other = field.other {
          bar(String(localized: "Other (their own words)"), other, top: false, italic: true)
          ForEach(Array((field.samples ?? []).enumerated()), id: \.offset) { _, sample in quote(sample) }
        }
        if field.type == "multiselect" {
          Text(verbatim: [String(localized: "People can pick several, so the shares add up to more than the total."), maxChoices > 0 ? String(localized: "At most \(maxChoices) each.") : ""].filter { !$0.isEmpty }.joined(separator: " ")).font(.lnCaption).foregroundStyle(Theme.textDimmed)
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
      } else if let samples = field.samples, !samples.isEmpty {
        Text("Latest written answers").font(.lnCaptionMedium).foregroundStyle(Theme.textMuted)
        ForEach(Array(samples.enumerated()), id: \.offset) { _, sample in quote(sample) }
      } else if field.answered > 0 {
        Text(verbatim: survey ? String(localized: "Personal details are only counted here. Read them in the responses below.") : String(localized: "Personal details are only counted here. Read them in the leads below.")).font(.lnCaption).foregroundStyle(Theme.textMuted)
      }
    }
    .padding(.vertical, 10)
    .onAppear { withAnimation(.snappy.delay(0.1)) { grown = true } }
  }

  private func bar(_ label: String, _ count: Int, top: Bool, italic: Bool = false) -> some View {
    let share = field.answered > 0 ? Double(count) / Double(field.answered) : 0
    return VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        Text(verbatim: label).font(top ? Font.lnMetaMedium : Font.lnMeta).italic(italic).foregroundStyle(Theme.text).lineLimit(2)
        Spacer(minLength: 8)
        Text(verbatim: "\(count) · \(share.formatted(.percent.precision(.fractionLength(0))))").font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
      }
      GeometryReader { box in
        ZStack(alignment: .leading) {
          Capsule().fill(Theme.elevated)
          Capsule().fill(italic ? Theme.accent.opacity(0.5) : Theme.accent).frame(width: box.size.width * (grown ? min(max(share, 0), 1) : 0))
        }
      }
      .frame(height: 6)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(verbatim: "\(label), \(count), \(share.formatted(.percent.precision(.fractionLength(0))))"))
  }

  private func quote(_ text: String) -> some View {
    Text(verbatim: text).font(.lnMeta).foregroundStyle(Theme.text).lineLimit(3)
      .padding(.leading, 10)
      .overlay(alignment: .leading) { Rectangle().fill(Theme.border).frame(width: 2) }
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
    return (ordered + rest).map { ($0, saved?.word(for: $0) ?? $0, counts[$0] ?? 0) }
  }
}
