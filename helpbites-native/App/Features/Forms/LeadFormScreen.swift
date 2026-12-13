import SwiftUI

/// One lead form (web: projects/[id]/forms/[formId].vue), in two views. Edit: its kind, fields,
/// words and look with a live preview beside it (in a sheet on iPhone), what happens after
/// someone signs up or answers, and how to put it on a site or in an app; edits save together
/// and take effect at once. Results: what the answers add up to, AI reviews, and the
/// responses or leads (LeadFormResults.swift).
struct LeadFormScreen: View {
  let projectId: String
  let formId: String
  @Environment(SessionStore.self) private var session
  @Environment(Workspace.self) private var workspace
  @Environment(\.dismiss) private var dismiss
  @Environment(\.horizontalSizeClass) private var sizeClass
  @State private var form: LeadForm?
  @State private var draft: LeadFormDraft?
  @State private var templates: [MarketingTemplate] = []
  @State private var sequences: [EmailSequence] = []
  /// edit or results.
  @State private var view = "edit"
  @State private var loading = true
  @State private var error = ""
  /// save or delete while that request runs.
  @State private var busy = ""
  @State private var previewing = false
  @State private var deleting = false
  @State private var install = "script"

  private var wide: Bool { sizeClass != .compact }
  private var dirty: Bool { form.map { draft != LeadFormDraft($0) } ?? false }
  private var projectAccent: String? { workspace.project(projectId)?.theme.accent }

  var body: some View {
    Group {
      if let form, let draft = Binding($draft) {
        VStack(spacing: 0) {
          Picker("View", selection: $view.animation(.snappy)) {
            Label("Edit", systemImage: "pencil").tag("edit")
            Label("Results", systemImage: "chart.bar.xaxis").tag("results")
          }
          .pickerStyle(.segmented).labelsHidden().frame(maxWidth: 360).padding(.horizontal, 20).padding(.vertical, 10)
          Rectangle().fill(Theme.border).frame(height: Hairline.width)
          if view == "results" {
            LeadFormResultsView(projectId: projectId, form: form, dirty: dirty).transition(.opacity)
          } else {
            editor(form, draft).transition(.opacity)
          }
        }
      } else if loading {
        SkeletonRows(count: 4).frame(maxHeight: .infinity, alignment: .top)
      } else {
        VStack(spacing: 12) {
          ErrorText(message: error.isEmpty ? String(localized: "Form not found") : error)
          Button("Try again") { Task { await load() } }.buttonStyle(.lnSecondaryCompact)
        }
        .padding(20).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      }
    }
    .projectScreen(projectId, form?.name ?? "Form")
    .toolbar { if let form { toolbar(form) } }
    .confirmationDialog("Delete this form?", isPresented: $deleting, titleVisibility: .visible) {
      Button("Delete form", role: .destructive) { Task { await delete() } }
    } message: { Text("Sites and apps that load it show nothing. Its leads and its segment stay.") }
    .sheet(isPresented: $previewing) {
      NavigationStack {
        ScrollView { if let draft { LeadFormPreview(draft: draft, projectAccent: projectAccent).padding(20) } }
          .panelScreen("Preview")
          .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { previewing = false } } }
      }
      .presentationDetents([.medium, .large])
    }
    .task { if form == nil { await load() } }
  }

  // MARK: Toolbar

  @ToolbarContentBuilder private func toolbar(_ form: LeadForm) -> some ToolbarContent {
    ToolbarItem(placement: .primaryAction) {
      Menu {
        Button { Clipboard.copy(snippet("script")) } label: { Label("Copy script tag", systemImage: "chevron.left.forwardslash.chevron.right") }
        Button { Clipboard.copy(base + form.pagePath) } label: { Label("Copy hosted page link", systemImage: "link") }
        Divider()
        Button(role: .destructive) { deleting = true } label: { Label("Delete form", systemImage: "trash") }.disabled(busy != "")
      } label: { Label("More", systemImage: "ellipsis.circle") }
    }
    if !wide && view == "edit" {
      ToolbarItem(placement: .primaryAction) {
        Button { previewing = true } label: { Label("Preview", systemImage: "eye") }
      }
    }
    // In Results it shows only while edits wait, so they are never lost from sight.
    if view == "edit" || dirty {
      ToolbarItem(placement: .primaryAction) {
        Button { Task { await save() } } label: { Text(busy == "save" ? "Saving…" : "Save") }
          .keyboardShortcut("s", modifiers: .command).disabled(!dirty || busy != "")
      }
    }
  }

  // MARK: Layout

  @ViewBuilder private func editor(_ form: LeadForm, _ draft: Binding<LeadFormDraft>) -> some View {
    let fields = ScrollView {
      content(form, draft).frame(maxWidth: 680, alignment: .leading).padding(20).frame(maxWidth: .infinity)
    }
    .scrollDismissesKeyboard(.interactively)
    if wide {
      HStack(spacing: 0) {
        fields
        Rectangle().fill(Theme.border).frame(width: Hairline.width)
        ScrollView { LeadFormPreview(draft: draft.wrappedValue, projectAccent: projectAccent).padding(20) }.frame(width: 360).background(Theme.canvas)
      }
    } else {
      fields
    }
  }

  private func content(_ form: LeadForm, _ draft: Binding<LeadFormDraft>) -> some View {
    VStack(alignment: .leading, spacing: 16) {
      let survey = draft.wrappedValue.isSurvey
      HStack(spacing: 8) {
        Tag(text: form.active ? "Live" : "Closed", tint: form.active ? Theme.success : Theme.textDimmed)
        if form.isSurvey {
          Text(responseCount(form.stats.responses ?? 0)).font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
        } else {
          Text("\(form.stats.leads) \(form.stats.leads == 1 ? String(localized: "lead") : String(localized: "leads")) · \(form.stats.confirmed) on the list").font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
        }
        if dirty { Text("Unsaved changes").font(.lnCaption).foregroundStyle(Theme.warning) }
      }
      ErrorText(message: error)

      LegalPanel("Details") {
        OnboardingTextField(label: "Name", text: draft.name, limit: LeadFormLimits.name)
        LabeledField(label: "Key", hint: LeadFormLimits.validKey(draft.wrappedValue.key) ? "Your site and app ask for the form by its key. Changing it moves its URL." : LeadFormLimits.keyRule) {
          TextField("waitlist", text: draft.key).textFieldStyle(.linear).font(.lnMono).textInputAutocapitalization(.never).autocorrectionDisabled()
        }
        LabeledField(label: "Kind", hint: LeadFormLimits.kinds.first { $0.id == draft.wrappedValue.kind }?.hint) {
          Picker("Kind", selection: draft.kind) {
            ForEach(LeadFormLimits.kinds, id: \.id) { Text($0.label).tag($0.id) }
          }
          .pickerStyle(.segmented).labelsHidden()
        }
        if let problem = draft.wrappedValue.kindProblem {
          Label(problem, systemImage: "exclamationmark.triangle").font(.lnCaption).foregroundStyle(Theme.warning)
            .transition(.opacity.combined(with: .move(edge: .top)))
        }
        toggle(survey ? "Taking answers" : "Taking sign-ups", "Off closes the form: sites and apps that load it show nothing.", isOn: draft.active)
      }

      LeadFormLanguagesPanel(draft: draft, canTranslate: !dirty && busy == "") { locales, overwrite in try await translate(locales, overwrite) }

      HStack {
        SectionLabel("Fields")
        Text("\(draft.wrappedValue.fields.count) of \(LeadFormLimits.fields)").font(.lnCaption).foregroundStyle(Theme.textMuted).monospacedDigit()
      }
      ForEach(draft.fields) { $field in
        let index = draft.wrappedValue.fields.firstIndex { $0.id == field.id } ?? 0
        LeadFieldCard(
          field: $field, survey: survey, index: index, count: draft.wrappedValue.fields.count,
          move: { draft.wrappedValue.fields.move(index, by: $0) },
          // A sign-up form is for the address; a questionnaire's email is just an answer.
          remove: field.type == "email" && !survey ? nil : { draft.wrappedValue.fields.removeAll { $0.id == field.id } }
        )
      }
      Menu {
        ForEach(addableTypes(draft.wrappedValue), id: \.id) { type in
          Button { draft.wrappedValue.fields.append(.new(type.id, taken: draft.wrappedValue.fields.map(\.key))) } label: { Label(LocalizedStringKey(type.label), systemImage: type.systemImage) }
            .disabled(type.id == "file" && draft.wrappedValue.fields.filter { $0.type == "file" }.count >= LeadFormLimits.files)
        }
      } label: { Label("Add field", systemImage: "plus") }
        .menuStyle(.button).buttonStyle(.lnSecondaryCompact).fixedSize()
        .disabled(draft.wrappedValue.fields.count >= LeadFormLimits.fields)

      LegalPanel("Words") {
        OnboardingTextField(label: "Title", text: draft.content.title, limit: LeadFormLimits.title)
        OnboardingTextField(label: "Description", text: draft.content.description, limit: LeadFormLimits.description, multiline: true)
        OnboardingTextField(label: "Button", text: draft.content.buttonLabel, limit: LeadFormLimits.button)
        OnboardingTextField(label: survey ? "After answering" : "After signing up", text: draft.content.successTitle, limit: LeadFormLimits.title)
        OnboardingTextField(label: "Thank-you message", text: draft.content.successMessage, limit: LeadFormLimits.message)
        if draft.wrappedValue.settings.doubleOptIn && draft.wrappedValue.makesLeads {
          OnboardingTextField(label: "While they confirm", text: draft.content.confirmMessage, limit: LeadFormLimits.message)
        }
        OnboardingTextField(label: "Small print", text: draft.content.footnote, limit: LeadFormLimits.message, placeholder: String(localized: "Optional: a privacy line"))
      }

      LegalPanel("Look") {
        OptionalColorField(label: "Accent", hex: draft.style.accent, fallback: Color(hexString: projectAccent) ?? Theme.accent, empty: "Project accent")
        OptionalColorField(label: "Background", hex: draft.style.background, fallback: .white, empty: "None: sits on your page")
        OptionalColorField(label: "Text", hex: draft.style.text, fallback: .black, empty: "Follows light or dark")
        LabeledField(label: "Layout") {
          Picker("Layout", selection: draft.style.layout) {
            ForEach(LeadFormLimits.layouts, id: \.id) { Text($0.label).tag($0.id) }
          }
          .pickerStyle(.segmented).labelsHidden()
        }
        LabeledField(label: "Corner radius") {
          HStack(spacing: 12) {
            Slider(value: Binding(get: { Double(draft.wrappedValue.style.radius) }, set: { draft.wrappedValue.style.radius = Int($0.rounded()) }), in: 0...Double(LeadFormLimits.radius), step: 1)
              .tint(Theme.accent)
            Text("\(draft.wrappedValue.style.radius) pt").font(.lnMeta).foregroundStyle(Theme.textMuted).monospacedDigit().frame(width: 44, alignment: .trailing)
          }
        }
        LabeledField(label: "Font") {
          Picker("Font", selection: draft.style.font) {
            ForEach(LeadFormLimits.fonts, id: \.id) { Text($0.label).tag($0.id) }
          }
          .pickerStyle(.segmented).labelsHidden()
        }
      }

      if !draft.wrappedValue.makesLeads {
        LegalPanel("After someone answers") {
          Text("Their answers are kept as one response, without a contact, IP address or user agent. A retry with the same clientId counts once.").font(.lnCaption).foregroundStyle(Theme.textMuted)
          redirectField(draft)
        }
        .transition(.opacity)
      } else {
        signupSettings(draft).transition(.opacity)
      }

      LegalPanel("Put it on your site or in your app") {
        Picker("Install", selection: $install) {
          Text("Script").tag("script"); Text("HTML").tag("html"); Text("Link").tag("link"); Text("Swift").tag("swift"); Text("API").tag("api")
        }
        .pickerStyle(.segmented).labelsHidden()
        Text(Self.installHints[install] ?? "").font(.lnCaption).foregroundStyle(Theme.textMuted)
        if dirty { Text("Save your changes first: the snippet uses the saved form.").font(.lnCaption).foregroundStyle(Theme.warning) }
        CodeBlock(code: snippet(install))
      }
    }
    .animation(.snappy, value: draft.wrappedValue.kind)
    .animation(.snappy, value: draft.wrappedValue.fields.map(\.id))
  }

  /// What "Add field" offers: a questionnaire takes no name or file field, and may add the email back.
  private func addableTypes(_ draft: LeadFormDraft) -> [(id: String, label: String, systemImage: String)] {
    LeadFormLimits.fieldTypes.filter { type in
      if draft.isSurvey && LeadFormLimits.surveyRefusedTypes.contains(type.id) { return false }
      if type.id == "email" { return draft.isSurvey && !draft.fields.contains { $0.type == "email" } }
      return type.id != "name" || !draft.fields.contains { $0.type == "name" }
    }
  }

  /// Double opt-in, the emails, the sequence and the tags: sign-up forms only.
  private func signupSettings(_ draft: Binding<LeadFormDraft>) -> some View {
    let survey = draft.wrappedValue.isSurvey
    return LegalPanel(survey ? "After someone leaves their email" : "After someone signs up") {
      Text(survey ? "They become a contact, get the tags below and join this form's segment. Answers without an email stay anonymous." as LocalizedStringKey : "They become a contact, get the tags below and join this form's segment.").font(.lnCaption).foregroundStyle(Theme.textMuted)
      toggle("Ask them to confirm their email", "They get an email with a link and are pending until they click it. The welcome email and the sequence wait for that.", isOn: draft.settings.doubleOptIn)
      if draft.wrappedValue.settings.doubleOptIn {
        picker("Confirmation email", "A template with a {{confirmUrl}} button.", none: "HelpBites' own", selection: draft.settings.confirmTemplate, items: templates.map { (id: $0.ref, title: $0.title) })
      }
      picker("Welcome email", "Sent once, when they are on the list.", none: "None", selection: draft.settings.welcomeTemplate, items: templates.map { (id: $0.ref, title: $0.title) })
      picker("Start a sequence", "A draft or paused sequence holds them at the first step until you activate it.", none: "None", selection: draft.settings.sequence, items: sequences.map { (id: $0.id, title: $0.status == "active" ? $0.name : "\($0.name) (\($0.status))") })
      LabeledField(label: "Tags", hint: "Comma-separated. Added to everyone who signs up.") {
        TextField("waitlist", text: Binding(
          get: { draft.wrappedValue.settings.tags.joined(separator: ", ") },
          set: { draft.wrappedValue.settings.tags = Array($0.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.prefix(LeadFormLimits.tags)) }
        ))
        .textFieldStyle(.linear).textInputAutocapitalization(.never).autocorrectionDisabled()
      }
      redirectField(draft)
    }
  }

  private func redirectField(_ draft: Binding<LeadFormDraft>) -> some View {
    LabeledField(label: "Then send them to", hint: "For a plain HTML form, the hosted page and the confirmation link. Empty shows a thank-you page.") {
      TextField("https://", text: draft.settings.redirectUrl).textFieldStyle(.linear).font(.lnMono).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
    }
  }

  private func toggle(_ title: LocalizedStringKey, _ hint: LocalizedStringKey, isOn: Binding<Bool>) -> some View {
    Toggle(isOn: isOn) {
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.lnRow).foregroundStyle(Theme.text)
        Text(hint).font(.lnCaption).foregroundStyle(Theme.textMuted)
      }
    }
    .toggleStyle(.switch).tint(Theme.accent)
  }

  private func picker(_ label: LocalizedStringKey, _ hint: LocalizedStringKey, none: LocalizedStringKey, selection: Binding<String>, items: [(id: String, title: String)]) -> some View {
    LabeledField(label: label, hint: hint) {
      Picker(label, selection: selection) {
        Text(none).tag("")
        ForEach(items, id: \.id) { Text($0.title).tag($0.id) }
        // A choice the lists no longer have (deleted, or not loaded yet) still shows.
        if !selection.wrappedValue.isEmpty, !items.contains(where: { $0.id == selection.wrappedValue }) { Text(selection.wrappedValue).tag(selection.wrappedValue) }
      }
      .labelsHidden().fixedSize()
    }
  }

  // MARK: Install

  private static let installHints = [
    "script": String(localized: "One script tag draws the form where you put it, in your colours. It needs nothing else."),
    "html": String(localized: "A plain form, styled by your own CSS. It posts straight to HelpBites and comes back to the thank-you page."),
    "link": String(localized: "A hosted page to link to, or to frame in your site."),
    "swift": String(localized: "Paste HelpBitesLeadForm.swift from the guide (/docs/forms) into your app, then show the view anywhere."),
    "api": String(localized: "Post answers from your own UI or server. Each field's answer goes under its key.")
  ]

  private var base: String { session.endpoint.trimmingCharacters(in: CharacterSet(charactersIn: "/")) }
  private static func otherInput(_ key: String, _ indent: String) -> String {
    "\(indent)<input type=\"text\" name=\"\(key)\" placeholder=\"\(String(localized: "Other: type your answer"))\">"
  }
  /// A file input's `accept` for each kind (`LEAD_FILE_EXTENSIONS`).
  private static let accept = [
    "images": ".png,.jpg,.jpeg,.gif,.webp",
    "documents": ".pdf,.docx,.xlsx,.pptx,.odt,.ods,.doc,.xls,.rtf,.txt,.csv,.md",
    "any": ".png,.jpg,.jpeg,.gif,.webp,.pdf,.docx,.xlsx,.pptx,.odt,.ods,.doc,.xls,.rtf,.txt,.csv,.md,.zip"
  ]

  private func snippet(_ kind: String) -> String {
    let pk = workspace.project(projectId)?.publicKey ?? "pk_…"
    let key = form?.key ?? "waitlist"
    let saved = form.map { LeadFormDraft($0) }
    let post = "\(base)/v1/forms/\(pk)/\(key)"
    switch kind {
    case "html":
      let inputs = (saved?.fields ?? []).map { f -> String in
        let required = f.required ? " required" : ""
        let hint = f.placeholder.isEmpty ? f.label : f.placeholder
        if f.hidden { return "  <input type=\"hidden\" name=\"\(f.key)\" value=\"\">" }
        switch f.type {
        case "file": return "  <input type=\"file\" name=\"\(f.key)\" accept=\"\(Self.accept[f.accept] ?? Self.accept["any"]!)\"\(required)>"
        case "checkbox": return "  <label><input type=\"checkbox\" name=\"\(f.key)\"\(required)> \(f.label)</label>"
        case "textarea": return "  <textarea name=\"\(f.key)\" placeholder=\"\(hint)\"\(required)></textarea>"
        // "Other" is one more box under the field's name: the server keeps what is typed there in place of an option.
        case "select": return "  <select name=\"\(f.key)\"\(f.other ? "" : required)>\n    <option value=\"\">\(f.label)</option>\n" + f.options.indices.map { "    <option value=\"\(f.options[$0])\">\(f.word($0))</option>" }.joined(separator: "\n") + "\n  </select>" + (f.other ? "\n" + Self.otherInput(f.key, "  ") : "")
        // Several boxes under one name: the form sends it once per ticked option.
        case "multiselect": return "  <fieldset>\n    <legend>\(f.label)</legend>\n" + f.options.indices.map { "    <label><input type=\"checkbox\" name=\"\(f.key)\" value=\"\(f.options[$0])\"> \(f.word($0))</label>" }.joined(separator: "\n") + (f.other ? "\n" + Self.otherInput(f.key, "    ") : "") + "\n  </fieldset>"
        // One radio per score under the field's name.
        case "rating": return "  <fieldset>\n    <legend>\(f.label)</legend>\n" + (1...Swift.max(f.max, 1)).map { "    <label><input type=\"radio\" name=\"\(f.key)\" value=\"\($0)\"\(required)> \($0)</label>" }.joined(separator: "\n") + "\n  </fieldset>"
        default: return "  <input type=\"\(["email": "email", "number": "number", "url": "url", "phone": "tel"][f.type] ?? "text")\" name=\"\(f.key)\" placeholder=\"\(hint)\"\(required)>"
        }
      }
      let multipart = (saved?.fields ?? []).contains { $0.type == "file" } ? " enctype=\"multipart/form-data\"" : ""
      return "<form action=\"\(post)\" method=\"post\"\(multipart)>\n\(inputs.joined(separator: "\n"))\n  <input type=\"text\" name=\"website\" tabindex=\"-1\" autocomplete=\"off\" aria-hidden=\"true\" style=\"position:absolute;left:-10000px\">\n  <button type=\"submit\">\(saved?.content.buttonLabel ?? "Notify me")</button>\n</form>"
    case "link":
      return "\(base)/f/\(pk)/\(key)\n\n<iframe src=\"\(base)/f/\(pk)/\(key)\" style=\"width:100%;max-width:480px;height:520px;border:0\"></iframe>"
    case "swift":
      return "// Add HelpBitesLeadForm.swift from the guide, then:\nHelpBitesLeadForm(host: URL(string: \"\(base)\")!, projectKey: \"\(pk)\", form: \"\(key)\")"
    case "api":
      let fields = saved?.fields ?? []
      // A file goes as multipart: one -F per answer, the file with @.
      if fields.contains(where: { $0.type == "file" }) {
        let parts = fields.map { f -> String in
          switch f.type {
          case "file": "-F '\(f.key)=@\(f.accept == "images" ? "photo.png" : "file.pdf")'"
          case "email": "-F 'email=ada@example.com'"
          case "name": "-F 'name=Ada Lovelace'"
          case "checkbox": "-F '\(f.key)=true'"
          case "select", "multiselect": "-F '\(f.key)=\(f.options.first ?? "")'"
          default: "-F '\(f.key)=…'"
          }
        }
        return "curl -s \(post) \\\n  " + parts.joined(separator: " \\\n  ")
      }
      let sample = fields.filter { $0.type != "file" }.map { f -> String in
        let value: String = switch f.type {
        case "email": "\"ada@example.com\""
        case "name": "\"Ada Lovelace\""
        case "checkbox": "true"
        case "number": "3"
        case "rating": "\(Swift.min(8, f.max))"
        case "select": "\"\(f.options.first ?? "")\""
        case "multiselect": "[" + f.options.prefix(2).map { "\"\($0)\"" }.joined(separator: ",") + "]"
        default: "\"…\""
        }
        return "\"\(f.key)\":\(value)"
      }
      return "curl -s \(post) \\\n  -H 'content-type: application/json' \\\n  -d '{\(sample.joined(separator: ","))}'"
    default:
      return "<script src=\"\(base)/forms.js\" data-project=\"\(pk)\" data-form=\"\(key)\" defer></script>"
    }
  }

  // MARK: Actions

  private func apply(_ form: LeadForm) {
    self.form = form
    draft = LeadFormDraft(form)
  }

  private func load() async {
    loading = true
    do {
      let response: LeadFormEnvelope = try await session.get("/v1/admin/lead-forms/\(formId)")
      apply(response.form)
      error = ""
    } catch {
      if case APIError.cancelled = error { return }
      self.error = error.localizedDescription
    }
    loading = false
    templates = await MarketingTemplate.load(projectId, session: session)
    struct Sequences: Decodable, Sendable { let sequences: [EmailSequence] }
    if let list: Sequences = try? await session.get("/v1/sequences", query: ["project": projectId]) { sequences = list.sequences }
  }

  private func save() async {
    guard var body = draft else { return }
    body.name = body.name.trimmingCharacters(in: .whitespacesAndNewlines)
    body.key = body.key.trimmingCharacters(in: .whitespaces).lowercased()
    if body.name.isEmpty { error = String(localized: "Give the form a name."); return }
    if !LeadFormLimits.validKey(body.key) { error = LeadFormLimits.keyRule; return }
    if let problem = body.kindProblem { error = problem; return }
    if let bad = body.fields.first(where: { !["email", "name"].contains($0.type) && !LeadFormLimits.validFieldKey($0.key) }) {
      error = String(localized: "“\(bad.label)” is saved as “\(bad.key)”: use letters, digits and _, starting with a letter, and not a reserved name.")
      return
    }
    busy = "save"
    error = ""
    defer { busy = "" }
    do {
      let response: LeadFormEnvelope = try await session.send("/v1/admin/lead-forms/\(formId)", method: "PATCH", body: body)
      apply(response.form)
    } catch {
      self.error = error.localizedDescription
    }
  }

  /// The server translates the saved form; the panel only offers it when nothing waits to be saved.
  private func translate(_ locales: [String], _ overwrite: Bool) async throws {
    struct Body: Encodable, Sendable { let locales: [String]; let overwrite: Bool }
    let response: LeadFormEnvelope = try await session.send("/v1/admin/lead-forms/\(formId)/translate", body: Body(locales: locales, overwrite: overwrite))
    apply(response.form)
  }

  private func delete() async {
    busy = "delete"
    defer { busy = "" }
    do {
      try await session.delete("/v1/admin/lead-forms/\(formId)")
      dismiss()
    } catch {
      self.error = error.localizedDescription
    }
  }
}

/// One field: what it asks, where the answer is saved, and whether it must be filled in.
private struct LeadFieldCard: View {
  @Binding var field: LeadFormField
  /// A questionnaire saves answers as a response; a sign-up form on the contact.
  let survey: Bool
  let index: Int
  let count: Int
  let move: (Int) -> Void
  let remove: (() -> Void)?

  var body: some View {
    LegalPanel(title: LeadFormLimits.typeLabel(field.type), trailing: {
      ReorderControls(index: index, count: count, move: move, remove: remove)
    }, content: {
      OnboardingTextField(label: "Label", text: $field.label, limit: LeadFormLimits.label)
      if field.hasPlaceholder {
        OnboardingTextField(label: "Placeholder", text: $field.placeholder, limit: LeadFormLimits.placeholder)
      }
      if field.type != "email" && field.type != "name" {
        LabeledField(label: "Saved as", hint: !LeadFormLimits.validFieldKey(field.key) ? "Letters, digits and _, starting with a letter; not a reserved name." : field.type == "file" ? "The name the file is sent under. Files are kept privately for your team, not as an attribute." : survey ? "The key the answer is kept under in each response." : "The contact attribute the answer goes in.") {
          TextField("company", text: $field.key).textFieldStyle(.linear).font(.lnMono).textInputAutocapitalization(.never).autocorrectionDisabled()
        }
      }
      if field.hasOptions {
        LabeledField(label: "Options", hint: field.type == "multiselect" ? "Comma-separated, up to \(LeadFormLimits.options). People pick any number of them." : "Comma-separated, up to \(LeadFormLimits.options).") {
          TextField("Founder, Developer, Other", text: Binding(
            get: { field.options.joined(separator: ", ") },
            set: { field.setOptions(Array($0.split(separator: ",").map { String($0.trimmingCharacters(in: .whitespaces).prefix(LeadFormLimits.option)) }.filter { !$0.isEmpty }.prefix(LeadFormLimits.options))) }
          ))
          .textFieldStyle(.linear)
        }
        if !field.options.isEmpty {
          LabeledField(label: "Words shown", hint: "What each option says. Left empty, it shows the option itself; answers keep the option.") {
            VStack(spacing: 6) {
              ForEach(field.options.indices, id: \.self) { i in
                TextField(field.options[i], text: Binding(get: { field.ownWord(i) }, set: { field.setLabel(i, $0) }))
                  .textFieldStyle(.linear)
              }
            }
          }
        }
        Toggle(isOn: $field.other) {
          VStack(alignment: .leading, spacing: 2) {
            Text("Other answer").font(.lnRow).foregroundStyle(Theme.text)
            Text("Adds an “Other” choice where people type their own answer.").font(.lnCaption).foregroundStyle(Theme.textMuted)
          }
        }
        .toggleStyle(.switch).tint(Theme.accent)
      }
      if field.type == "multiselect" {
        // Up to every choice there is ("Other" included); 0 is no limit.
        let most = min(LeadFormLimits.options, field.options.count + (field.other ? 1 : 0))
        Stepper(value: Binding(get: { min(field.maxChoices, most) }, set: { field.maxChoices = $0 }), in: 0...max(most, 0)) {
          VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: field.maxChoices == 0 ? String(localized: "Most choices: no limit") : String(localized: "Most choices: \(field.maxChoices)")).font(.lnRow).foregroundStyle(Theme.text).monospacedDigit()
            Text(verbatim: field.maxChoices == 0 ? String(localized: "0: no limit.") : String(localized: "People can pick up to \(field.maxChoices).")).font(.lnCaption).foregroundStyle(Theme.textMuted)
          }
        }
      }
      if field.type == "rating" {
        Stepper(value: $field.max, in: LeadFormLimits.ratingMax) {
          VStack(alignment: .leading, spacing: 2) {
            Text("Highest score: \(field.max)").font(.lnRow).foregroundStyle(Theme.text).monospacedDigit()
            Text("People pick a number from 1 to \(field.max).").font(.lnCaption).foregroundStyle(Theme.textMuted)
          }
        }
      }
      if field.type == "file" {
        LabeledField(label: "Takes", hint: LeadFormLimits.fileKinds.first { $0.id == field.accept }?.hint) {
          Picker("Takes", selection: $field.accept) {
            ForEach(LeadFormLimits.fileKinds, id: \.id) { Text($0.label).tag($0.id) }
          }
          .pickerStyle(.segmented).labelsHidden()
        }
        Stepper(value: $field.maxMB, in: 1...LeadFormLimits.fileMB) {
          Text("Largest file: \(field.maxMB) MB").font(.lnRow).foregroundStyle(Theme.text).monospacedDigit()
        }
      }
      // A sign-up form's email is what it is for: always shown, always required. A file is the visitor's to pick.
      if LeadFormLimits.canHide(field.type, survey: survey) || field.hidden {
        Toggle(isOn: Binding(get: { field.hidden }, set: { field.hidden = $0; if $0 { field.required = false } })) {
          VStack(alignment: .leading, spacing: 2) {
            Text("Hidden").font(.lnRow).foregroundStyle(Theme.text)
            Text("Not drawn. Its answer comes from your page's or app's values, such as the app version.").font(.lnCaption).foregroundStyle(Theme.textMuted)
          }
        }
        .toggleStyle(.switch).tint(Theme.accent)
      }
      if (field.type != "email" || survey) && !field.hidden {
        Toggle(field.type == "checkbox" ? "Must be ticked" : field.type == "multiselect" ? "Pick at least one" : "Required", isOn: $field.required).toggleStyle(.switch).tint(Theme.accent).font(.lnRow)
          .transition(.opacity)
      }
    })
    .animation(.snappy, value: field.hidden)
  }
}

/// The form as forms.js and the Swift snippet draw it, in the working copy's words and look.
struct LeadFormPreview: View {
  let draft: LeadFormDraft
  let projectAccent: String?
  @State private var done = false
  /// '' shows the original; a tag shows that translation, word by word like visitors see it.
  @State private var language = ""

  var body: some View {
    let localized = draft.translations[language].map { $0.localized(content: draft.content, fields: draft.fields) } ?? (content: draft.content, fields: draft.fields)
    // Hidden fields are filled in by the page or app, never drawn.
    let words = (content: localized.content, fields: localized.fields.filter { !$0.hidden })
    let accent = draft.style.accent.isEmpty ? (projectAccent ?? "") : draft.style.accent
    let tint = Color(hexString: accent) ?? Theme.accent
    let radius = CGFloat(draft.style.radius)
    let design = Self.designs[draft.style.font] ?? .default
    VStack(alignment: .leading, spacing: 14) {
      HStack {
        SectionLabel("Preview")
        if !draft.translations.isEmpty {
          Picker("Language", selection: $language) {
            Text(ContentLocale.name(draft.locale)).tag("")
            ForEach(draft.translations.keys.sorted(), id: \.self) { Text(ContentLocale.name($0)).tag($0) }
          }
          .labelsHidden().fixedSize()
        }
        Picker("State", selection: $done) { Text("Form").tag(false); Text("Done").tag(true) }.pickerStyle(.segmented).labelsHidden().fixedSize()
      }
      VStack(alignment: .leading, spacing: 12) {
        if done {
          Label(words.content.successTitle, systemImage: "checkmark.circle.fill").font(.headline).foregroundStyle(Theme.textHighlighted)
          Text(draft.settings.doubleOptIn && !draft.isSurvey ? words.content.confirmMessage : words.content.successMessage).foregroundStyle(Theme.textMuted)
        } else {
          if !words.content.title.isEmpty { Text(words.content.title).font(.title3.weight(.semibold)).foregroundStyle(Theme.textHighlighted) }
          if !words.content.description.isEmpty { Text(words.content.description).font(.callout).foregroundStyle(Theme.textMuted) }
          let button = Text(words.content.buttonLabel).fontWeight(.semibold).padding(.horizontal, 16).frame(minHeight: Metrics.scaled(42))
            .background(tint, in: RoundedRectangle(cornerRadius: radius * 0.75)).foregroundStyle(accent.count == 7 ? OnboardingPreview.readable(on: accent) : .white)
          if draft.style.layout == "inline" && words.fields.count == 1, let only = words.fields.first {
            HStack(spacing: 8) { input(only, radius); button }
          } else {
            ForEach(words.fields) { field in
              if field.type == "checkbox" {
                Label(field.label, systemImage: "square").font(.callout).foregroundStyle(Theme.text)
              } else if field.type == "rating" {
                VStack(alignment: .leading, spacing: 6) {
                  Text(field.label + (field.required ? "" : String(localized: " (optional)"))).font(.caption.weight(.medium)).foregroundStyle(Theme.textToned)
                  HStack(spacing: 4) {
                    ForEach(1...Swift.max(field.max, 1), id: \.self) { score in
                      Text(verbatim: "\(score)").font(.callout).monospacedDigit().foregroundStyle(Theme.text)
                        .frame(maxWidth: .infinity, minHeight: Metrics.scaled(36))
                        .overlay(RoundedRectangle(cornerRadius: radius * 0.6).strokeBorder(Theme.border))
                    }
                  }
                }
              } else if field.type == "multiselect" {
                VStack(alignment: .leading, spacing: 6) {
                  Text(field.label + (field.required ? "" : String(localized: " (optional)")) + (field.maxChoices > 0 ? " · " + String(localized: "Pick up to \(field.maxChoices)") : "")).font(.caption.weight(.medium)).foregroundStyle(Theme.textToned)
                  FlowLayout(spacing: 6) {
                    ForEach(field.options + (field.other ? [String(localized: "Other")] : []), id: \.self) { option in
                      Text(option).font(.callout).foregroundStyle(Theme.text).padding(.horizontal, 12).padding(.vertical, 6)
                        .overlay(Capsule().strokeBorder(Theme.border))
                    }
                  }
                }
              } else {
                VStack(alignment: .leading, spacing: 4) {
                  if draft.style.layout != "inline" { Text(field.label + (field.required ? "" : String(localized: " (optional)"))).font(.caption.weight(.medium)).foregroundStyle(Theme.textToned) }
                  input(field, radius)
                }
              }
            }
            button.frame(maxWidth: .infinity)
          }
          if !words.content.footnote.isEmpty { Text(words.content.footnote).font(.caption).foregroundStyle(Theme.textMuted) }
        }
      }
      .fontDesign(design)
      .padding(draft.style.background.isEmpty ? 0 : 20)
      .background(Color(hexString: draft.style.background) ?? .clear, in: RoundedRectangle(cornerRadius: radius))
      Text("Your unsaved changes. forms.js and the Swift snippet draw the same form.").font(.lnCaption).foregroundStyle(Theme.textDimmed)
    }
  }

  private static let designs: [String: Font.Design] = ["rounded": .rounded, "serif": .serif, "mono": .monospaced]

  private func input(_ field: LeadFormField, _ radius: CGFloat) -> some View {
    Text(field.type == "select" ? (field.options.first ?? "—") : field.type == "file" ? String(localized: "Choose a file · up to \(field.maxMB) MB") : field.placeholder.isEmpty ? field.label : field.placeholder)
      .font(.callout).foregroundStyle(Theme.textDimmed).lineLimit(1)
      .frame(maxWidth: .infinity, minHeight: field.type == "textarea" ? 72 : 42, alignment: field.type == "textarea" ? .topLeading : .leading)
      .padding(.horizontal, 12).padding(.vertical, field.type == "textarea" ? 10 : 0)
      .background(Theme.field, in: RoundedRectangle(cornerRadius: radius * 0.75))
      .overlay(RoundedRectangle(cornerRadius: radius * 0.75).strokeBorder(Theme.border))
  }
}
