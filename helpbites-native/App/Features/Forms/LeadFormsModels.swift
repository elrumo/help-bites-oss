import Foundation

// The shapes of /v1/admin/lead-forms and /v1/admin/lead-files (shared/leadForms.ts, server/utils/leadForms.ts).

/// `LEAD_FORM_LIMITS`, `LEAD_FORM_KEY`, `LEAD_FORM_KINDS`, `LEAD_FIELD_TYPES`, `LEAD_FILE_KINDS`, `LEAD_FORM_FONTS`,
/// `LEAD_FORM_LAYOUTS`, `LEAD_FORM_PRESETS` and `RESERVED_FIELD_KEYS` from shared/leadForms.ts, ported by hand
/// (tests/leadFormsNativeParity.test.ts).
enum LeadFormLimits {
  static let forms = 50
  static let fields = 24
  static let options = 20
  static let name = 80
  static let label = 80
  static let placeholder = 80
  static let option = 60
  static let title = 120
  static let description = 400
  static let button = 40
  static let message = 300
  static let tags = 10
  static let text = 200
  static let textarea = 500
  static let radius = 32
  /// File fields per form, and the largest file one may take (MB).
  static let files = 3
  static let fileMB = 20
  /// Responses a questionnaire keeps; past them the server answers 402.
  static let responses = 20000
  /// A form's key: lowercase letters, digits and dashes.
  static let key = "^[a-z0-9][a-z0-9-]{0,39}$"
  /// An attribute key (`ATTRIBUTE_KEY_RE` in shared/contacts.ts): where a field's answer is saved.
  static let fieldKeyPattern = "^[A-Za-z][A-Za-z0-9_]{0,39}$"
  static let reservedKeys = ["email", "name", "website", "pk", "form", "project", "externalId", "tags", "subscription"]
  static let fieldTypes: [(id: String, label: String, systemImage: String)] = [
    ("email", "Email", "at"), ("name", "Name", "person"), ("text", "Short text", "textformat"), ("textarea", "Long text", "text.alignleft"),
    ("number", "Number", "number"), ("url", "Website", "link"), ("phone", "Phone", "phone"), ("select", "Choice", "list.bullet"), ("checkbox", "Checkbox", "checkmark.square"),
    ("file", "File upload", "paperclip"), ("multiselect", "Multiple choice", "checklist"), ("rating", "Rating", "star")
  ]
  /// A sign-up form makes contacts; a questionnaire keeps anonymous responses to tally.
  static let kinds: [(id: String, label: String, hint: String)] = [
    ("signup", String(localized: "Sign-up form"), String(localized: "People leave their email and become contacts: a waitlist, a \"notify me\" box or an interest form.")),
    ("survey", String(localized: "Questionnaire"), String(localized: "Anonymous questions, such as a beta survey. Answers are kept as responses to tally, not contacts."))
  ]
  /// Field types a questionnaire refuses: it makes no contact and keeps no files.
  static let surveyRefusedTypes = ["name", "file"]
  /// Field types that can't be hidden: a file is the visitor's to pick, and a sign-up's address theirs to type.
  static let signupUnhideableTypes = ["email", "file"]
  static let surveyUnhideableTypes = ["file"]
  static func canHide(_ type: String, survey: Bool) -> Bool { !(survey ? surveyUnhideableTypes : signupUnhideableTypes).contains(type) }
  /// Field types whose answer is one or more of their options.
  static let optionTypes = ["select", "multiselect"]
  /// `LEAD_RATING_MAX`: a rating's highest score, and the one a new rating gets.
  static let ratingMax = 3...10
  static let ratingDefault = 10
  /// What a file field takes; the server checks each file's bytes.
  static let fileKinds: [(id: String, label: String, hint: String)] = [
    ("images", String(localized: "Pictures"), String(localized: "PNG, JPEG, GIF or WebP.")),
    ("documents", String(localized: "Documents"), String(localized: "PDF, Word, Excel, PowerPoint, OpenDocument, RTF, text, CSV or Markdown.")),
    ("any", String(localized: "Any of these"), String(localized: "Pictures, documents or a ZIP archive."))
  ]
  static let fonts: [(id: String, label: String)] = [("system", String(localized: "System")), ("rounded", String(localized: "Rounded")), ("serif", String(localized: "Serif")), ("mono", String(localized: "Mono"))]
  static let layouts: [(id: String, label: String)] = [("stacked", String(localized: "Stacked")), ("inline", String(localized: "One row"))]
  static let presets: [(id: String, label: String, hint: String)] = [
    ("email", String(localized: "Email only"), String(localized: "One email box and a button, on one row.")),
    ("waitlist", String(localized: "Waitlist"), String(localized: "Email and name.")),
    ("detailed", String(localized: "Interest form"), String(localized: "Email, name, company, role and a question."))
  ]

  static func validKey(_ value: String) -> Bool { value.range(of: key, options: .regularExpression) != nil }
  static func validFieldKey(_ value: String) -> Bool { value.range(of: fieldKeyPattern, options: .regularExpression) != nil && !reservedKeys.contains(value) }
  static let keyRule = String(localized: "The key is 1 to 40 lowercase letters, digits and dashes, starting with a letter or digit.")
  static func typeLabel(_ type: String) -> String { fieldTypes.first { $0.id == type }?.label ?? type }
  static func typeImage(_ type: String) -> String { fieldTypes.first { $0.id == type }?.systemImage ?? "textformat" }

  /// An attribute key from a label (`fieldKeyFrom`): "Company size" → "company_size".
  static func fieldKey(from label: String) -> String {
    let folded = label.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: .init(identifier: "en")).lowercased()
    var key = folded.replacingOccurrences(of: "[^a-z0-9]+", with: "_", options: .regularExpression)
      .replacingOccurrences(of: "^_+|_+$", with: "", options: .regularExpression)
    if key.first.map({ !$0.isLetter }) ?? true { key = "f_" + key }
    key = String(key.prefix(40)).replacingOccurrences(of: "_+$", with: "", options: .regularExpression)
    return reservedKeys.contains(key) ? key + "_answer" : key
  }
}

struct LeadFormField: Codable, Identifiable, Equatable, Sendable {
  var id: String
  /// Where the answer goes: `email` and `name` are the contact's own; anything else is an attribute.
  var key: String
  var type: String
  var label: String
  var placeholder = ""
  var required = false
  /// `select` and `multiselect` only: the values answers send and keep.
  var options: [String] = []
  /// `select` and `multiselect`: what each option shows, by position ('' shows the option itself).
  var labels: [String] = []
  /// `file` only ('' and 0 otherwise): images, documents or any; the largest file in MB.
  var accept = ""
  var maxMB = 0
  /// Not drawn: its answer comes from the embed's values or the API (an app version, say). Never required.
  var hidden = false
  /// `select` and `multiselect`: an "Other" choice where people type their own answer, kept in place of an option.
  var other = false
  /// `multiselect`: how many it may pick at most, an "Other" answer included; 0 is no limit.
  var maxChoices = 0
  /// `rating` only (0 otherwise): the highest score; scores start at 1.
  var max = 0

  /// A field a translation or a site has nothing to put in the placeholder of.
  var hasPlaceholder: Bool { !["checkbox", "select", "multiselect", "file", "rating"].contains(type) }
  /// What option `i` shows: its words, else the value.
  func word(_ i: Int) -> String { labels[safe: i].flatMap { $0.isEmpty ? nil : $0 } ?? options[safe: i] ?? "" }
  /// What a kept answer shows: the words of the option it is, else the answer itself.
  func word(for value: String) -> String { options.firstIndex(of: value).map(word) ?? value }

  /// New, removed or moved options keep the words each one had.
  mutating func setOptions(_ new: [String]) {
    let words = Dictionary(zip(options, options.indices.map { labels[safe: $0] ?? "" }), uniquingKeysWith: { first, _ in first })
    options = new
    labels = new.map { words[$0] ?? "" }
    if labels.allSatisfy(\.isEmpty) { labels = [] }
  }

  /// Option `i`'s own words ('' when it shows the option itself).
  func ownWord(_ i: Int) -> String { labels[safe: i] ?? "" }
  /// The words option `i` shows, up to the option limit.
  mutating func setLabel(_ i: Int, _ text: String) {
    let word = String(text.prefix(LeadFormLimits.option))
    labels = options.indices.map { $0 == i ? word : labels[safe: $0] ?? "" }
  }
  var hasOptions: Bool { LeadFormLimits.optionTypes.contains(type) }

  /// A new field, its key made from its label (the server keeps ids that match `/^[\w-]{1,40}$/`).
  static func new(_ type: String, taken: [String]) -> LeadFormField {
    let label = LeadFormLimits.typeLabel(type)
    var key = type == "name" ? "name" : LeadFormLimits.fieldKey(from: label)
    var n = 2
    while taken.contains(key) { key = "\(LeadFormLimits.fieldKey(from: label).prefix(36))_\(n)"; n += 1 }
    return LeadFormField(id: "fd_" + UUID().uuidString.prefix(13).lowercased(), key: key, type: type, label: label, options: LeadFormLimits.optionTypes.contains(type) ? ["Option A", "Option B"] : [], accept: type == "file" ? "any" : "", maxMB: type == "file" ? 10 : 0, max: type == "rating" ? LeadFormLimits.ratingDefault : 0)
  }
}

extension LeadFormField {
  /// Servers before questionnaires send no `hidden`, before results no `other` or `maxChoices`, and before ratings no `labels` or `max`.
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    key = try c.decode(String.self, forKey: .key)
    type = try c.decode(String.self, forKey: .type)
    label = try c.decode(String.self, forKey: .label)
    placeholder = try c.decodeIfPresent(String.self, forKey: .placeholder) ?? ""
    required = try c.decodeIfPresent(Bool.self, forKey: .required) ?? false
    options = try c.decodeIfPresent([String].self, forKey: .options) ?? []
    accept = try c.decodeIfPresent(String.self, forKey: .accept) ?? ""
    maxMB = try c.decodeIfPresent(Int.self, forKey: .maxMB) ?? 0
    hidden = try c.decodeIfPresent(Bool.self, forKey: .hidden) ?? false
    other = try c.decodeIfPresent(Bool.self, forKey: .other) ?? false
    maxChoices = try c.decodeIfPresent(Int.self, forKey: .maxChoices) ?? 0
    labels = try c.decodeIfPresent([String].self, forKey: .labels) ?? []
    max = try c.decodeIfPresent(Int.self, forKey: .max) ?? 0
  }
}

struct LeadFormContent: Codable, Equatable, Sendable {
  var title, description, buttonLabel, successTitle, successMessage, confirmMessage, footnote: String

  /// The words a translation can replace, in the editor's order, with their limits.
  static let keys: [(name: String, label: String, limit: Int)] = [
    ("title", "Title", LeadFormLimits.title), ("description", "Description", LeadFormLimits.description),
    ("buttonLabel", "Button", LeadFormLimits.button), ("successTitle", "After signing up", LeadFormLimits.title),
    ("successMessage", "Thank-you message", LeadFormLimits.message), ("confirmMessage", "While they confirm", LeadFormLimits.message),
    ("footnote", "Small print", LeadFormLimits.message)
  ]

  /// One of `keys` by name.
  subscript(word name: String) -> String {
    get {
      switch name {
      case "title": title
      case "description": description
      case "buttonLabel": buttonLabel
      case "successTitle": successTitle
      case "successMessage": successMessage
      case "confirmMessage": confirmMessage
      case "footnote": footnote
      default: ""
      }
    }
    set {
      switch name {
      case "title": title = newValue
      case "description": description = newValue
      case "buttonLabel": buttonLabel = newValue
      case "successTitle": successTitle = newValue
      case "successMessage": successMessage = newValue
      case "confirmMessage": confirmMessage = newValue
      case "footnote": footnote = newValue
      default: break
      }
    }
  }
}

/// One language of a form (`LeadFormTranslation`): content words by name, and each field's by field id.
/// An empty word falls back to the form's own.
struct LeadFormTranslation: Codable, Equatable, Sendable {
  struct FieldText: Codable, Equatable, Sendable {
    var label = ""
    var placeholder = ""
    /// Line up with the field's options; '' keeps the original.
    var options: [String] = []

    /// `label` or `placeholder` by name.
    subscript(text name: String) -> String {
      get { name == "placeholder" ? placeholder : label }
      set { if name == "placeholder" { placeholder = newValue } else { label = newValue } }
    }

    init() {}
    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      label = (try c.decodeIfPresent(String.self, forKey: .label)) ?? ""
      placeholder = (try c.decodeIfPresent(String.self, forKey: .placeholder)) ?? ""
      options = (try c.decodeIfPresent([String].self, forKey: .options)) ?? []
    }
  }

  var content: [String: String] = [:]
  var fields: [String: FieldText] = [:]

  init() {}
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    content = (try c.decodeIfPresent([String: String].self, forKey: .content)) ?? [:]
    fields = (try c.decodeIfPresent([String: FieldText].self, forKey: .fields)) ?? [:]
  }

  /// `leadFormTexts` against this language: how many of the form's words it has, of how many.
  func progress(content original: LeadFormContent, fields originals: [LeadFormField]) -> (filled: Int, total: Int) {
    var filled = 0, total = 0
    func count(_ original: String, _ word: String?) {
      guard !original.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
      total += 1
      if !(word ?? "").isEmpty { filled += 1 }
    }
    for item in LeadFormContent.keys { count(original[word: item.name], content[item.name]) }
    for field in originals {
      let words = fields[field.id]
      // A field without a label shows its default one, which needs a translation too.
      count(field.label.isEmpty ? LeadFormLimits.typeLabel(field.type) : field.label, words?.label)
      if field.hasPlaceholder { count(field.placeholder, words?.placeholder) }
      if field.hasOptions { for (i, option) in field.options.enumerated() { count(option, words?.options[safe: i]) } }
    }
    return (filled, total)
  }

  /// `localizeLeadForm`: the form's words in this language, each missing one in the original.
  func localized(content original: LeadFormContent, fields originals: [LeadFormField]) -> (content: LeadFormContent, fields: [LeadFormField]) {
    var out = original
    for item in LeadFormContent.keys { if let word = content[item.name], !word.isEmpty { out[word: item.name] = word } }
    return (out, originals.map { field in
      var f = field
      f.options = field.options.indices.map(field.word)
      guard let words = fields[field.id] else { return f }
      if !words.label.isEmpty { f.label = words.label }
      if !words.placeholder.isEmpty { f.placeholder = words.placeholder }
      // The preview shows what options say; the values stay the originals on the server.
      f.options = field.options.indices.map { i in words.options[safe: i].flatMap { $0.isEmpty ? nil : $0 } ?? field.word(i) }
      return f
    })
  }
}

struct LeadFormStyle: Codable, Equatable, Sendable {
  /// '#rrggbb', or '' for the project's accent.
  var accent: String
  /// '' sits on the host page (no card).
  var background: String
  /// '' follows light or dark.
  var text: String
  var radius: Int
  /// system, rounded, serif or mono.
  var font: String
  /// stacked, or inline: the inputs and the button on one row.
  var layout: String
}

struct LeadFormSettings: Codable, Equatable, Sendable {
  var doubleOptIn: Bool
  /// Template send keys (or ids); '' for HelpBites' own confirmation, or no welcome email.
  var confirmTemplate: String
  var welcomeTemplate: String
  /// A sequence id, or ''.
  var sequence: String
  var tags: [String]
  var redirectUrl: String
}

struct LeadFormStats: Codable, Equatable, Sendable {
  let leads, confirmed: Int
  /// A questionnaire's responses; nil from servers before questionnaires.
  let responses: Int?
}

struct LeadForm: Codable, Identifiable, Equatable, Sendable {
  let id, projectId, key, name: String
  /// signup or survey; servers before questionnaires send none, which is signup.
  let kind: String?
  let active: Bool
  let fields: [LeadFormField]
  let content: LeadFormContent
  let style: LeadFormStyle
  let settings: LeadFormSettings
  /// The language the form is written in, and its words in others.
  let locale: String
  let translations: [String: LeadFormTranslation]
  /// The segment made for this form's leads ('' once deleted).
  let segment: String
  let stats: LeadFormStats
  /// `/v1/forms/<pk>/<key>` and `/f/<pk>/<key>` on this server.
  let path, pagePath: String
  let createdAt, updatedAt: String?

  var isSurvey: Bool { kind == "survey" }
  /// A sign-up form makes leads, and so does a questionnaire with an email field (from those who give one).
  var makesLeads: Bool { !isSurvey || fields.contains { $0.type == "email" } }
}

/// What the editor changes and PATCH takes.
struct LeadFormDraft: Encodable, Equatable, Sendable {
  var name, key: String
  /// signup or survey; the rules below are checked against it.
  var kind: String
  var active: Bool
  var fields: [LeadFormField]
  var content: LeadFormContent
  var style: LeadFormStyle
  var settings: LeadFormSettings
  var locale: String
  var translations: [String: LeadFormTranslation]
  /// The languages the saved form has: one the draft dropped is sent as null, since a PATCH only replaces the languages it names.
  private let savedLanguages: [String]

  init(_ form: LeadForm) {
    name = form.name; key = form.key; kind = form.kind ?? "signup"; active = form.active; fields = form.fields
    content = form.content; style = form.style; settings = form.settings
    locale = form.locale; translations = form.translations; savedLanguages = form.translations.keys.sorted()
  }

  var isSurvey: Bool { kind == "survey" }
  /// A sign-up form makes leads, and so does a questionnaire with an email field (from those who give one).
  var makesLeads: Bool { !isSurvey || fields.contains { $0.type == "email" } }

  /// What the server would refuse for this kind (`validateLeadFields`), in the editor's words; nil when it saves.
  var kindProblem: String? {
    if isSurvey, let bad = fields.first(where: { LeadFormLimits.surveyRefusedTypes.contains($0.type) }) {
      let type = String(localized: String.LocalizationValue(LeadFormLimits.typeLabel(bad.type)))
      return String(localized: "A questionnaire can't have a \(type) field: remove “\(bad.label)” first.")
    }
    if isSurvey, !fields.contains(where: { !$0.hidden }) { return String(localized: "A questionnaire needs at least one field people can see.") }
    if let bad = fields.first(where: { $0.hidden && !LeadFormLimits.canHide($0.type, survey: isSurvey) }) {
      return String(localized: "“\(bad.label)” can't be hidden: people fill it in themselves.")
    }
    return nil
  }

  enum CodingKeys: String, CodingKey { case name, key, kind, active, fields, content, style, settings, locale, translations }

  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(name, forKey: .name)
    try c.encode(key, forKey: .key)
    try c.encode(kind, forKey: .kind)
    try c.encode(active, forKey: .active)
    try c.encode(fields, forKey: .fields)
    try c.encode(content, forKey: .content)
    try c.encode(style, forKey: .style)
    try c.encode(settings, forKey: .settings)
    try c.encode(locale, forKey: .locale)
    // The form's own language cannot also be a translation.
    var next: [String: LeadFormTranslation?] = translations.filter { !ContentLocale.same($0.key, locale) }
    for tag in savedLanguages where next[tag] == nil { next[tag] = .some(nil) }
    try c.encode(next, forKey: .translations)
  }
}

/// A file someone sent through a file field (`LeadFile`); downloaded from /v1/admin/lead-files/{id}/download.
struct LeadFile: Decodable, Identifiable, Equatable, Sendable {
  let id, formId, contactId, field, name, mime: String
  let size: Int
  let createdAt: String?

  var isImage: Bool { mime.hasPrefix("image/") }
  var sizeText: String { ByteCountFormatter.string(fromByteCount: Int64(size), countStyle: .file) }
}

struct LeadFilesResponse: Decodable, Sendable { let files: [LeadFile] }

struct LeadFormEnvelope: Decodable, Sendable { let form: LeadForm }
struct LeadFormsResponse: Decodable, Sendable { let forms: [LeadForm] }

/// One answer to a questionnaire (`LeadFormResponse`): answers by field key, a string, number, boolean or list of options.
struct LeadFormResponse: Decodable, Identifiable, Equatable, Sendable {
  let id, formId: String
  let answers: [String: JSONValue]
  let locale: String
  let createdAt: String?

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    formId = try c.decodeIfPresent(String.self, forKey: .formId) ?? ""
    answers = try c.decodeIfPresent([String: JSONValue].self, forKey: .answers) ?? [:]
    locale = try c.decodeIfPresent(String.self, forKey: .locale) ?? ""
    createdAt = try c.decodeIfPresent(String.self, forKey: .createdAt)
  }
  private enum CodingKeys: String, CodingKey { case id, formId, answers, locale, createdAt }
}

/// `GET /v1/admin/lead-forms/{id}/responses`: one page, newest first.
struct LeadFormResponsesPage: Decodable, Sendable { let responses: [LeadFormResponse]; let total: Int }

/// `GET /v1/admin/lead-forms/{id}/results` (`LeadFormResults`): a tally per field over every response.
struct LeadFormResults: Decodable, Equatable, Sendable {
  struct Stats: Decodable, Equatable, Sendable { let min, max, mean, median: Double }
  struct Value: Decodable, Equatable, Sendable { let value: Double; let count: Int }
  struct Field: Decodable, Identifiable, Equatable, Sendable {
    let id, key, type, label: String
    let answered: Int
    /// select and multiselect: per option value, every option listed; checkbox: "true" and "false".
    let counts: [String: Int]?
    /// number only.
    let stats: Stats?
    /// number only: the most common values, most common first.
    let values: [Value]?
    /// Choices with "Other": how many typed their own answer.
    let other: Int?
    /// The newest few written answers (text fields), or "Other" answers (choices).
    let samples: [String]?

    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      key = try c.decode(String.self, forKey: .key)
      id = try c.decodeIfPresent(String.self, forKey: .id) ?? key
      type = try c.decodeIfPresent(String.self, forKey: .type) ?? "text"
      label = try c.decodeIfPresent(String.self, forKey: .label) ?? key
      answered = try c.decodeIfPresent(Int.self, forKey: .answered) ?? 0
      counts = try? c.decodeIfPresent([String: Int].self, forKey: .counts)
      stats = try? c.decodeIfPresent(Stats.self, forKey: .stats)
      values = try? c.decodeIfPresent([Value].self, forKey: .values)
      other = try? c.decodeIfPresent(Int.self, forKey: .other)
      samples = try? c.decodeIfPresent([String].self, forKey: .samples)
    }
    private enum CodingKeys: String, CodingKey { case id, key, type, label, answered, counts, stats, values, other, samples }
  }

  /// The top of the results (`LeadResultsOverview`): when answers came in, in which languages, and how complete they are.
  struct Overview: Decodable, Equatable, Sendable {
    struct Language: Decodable, Equatable, Sendable { let locale: String; let count: Int }
    let first, last: String?
    let last7, prev7, last30: Int
    /// The last 30 days (UTC), oldest first, today last.
    let daily: [Int]
    /// Most first; '' is an answer that sent no language.
    let locales: [Language]
    /// 0 to 100: the share of its visible fields the average answer fills in.
    let completion: Int
  }

  let total: Int
  let fields: [Field]
  /// Servers before results send none.
  let overview: Overview?

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    total = try c.decodeIfPresent(Int.self, forKey: .total) ?? 0
    fields = try c.decodeIfPresent([Field].self, forKey: .fields) ?? []
    overview = try? c.decodeIfPresent(Overview.self, forKey: .overview)
  }
  private enum CodingKeys: String, CodingKey { case total, fields, overview }
}

/// A saved AI review of a form's answers (`LeadFormReview`): Markdown, how many answers it read, and when.
struct LeadFormReview: Decodable, Identifiable, Equatable, Sendable {
  let id, formId, text, locale: String
  let count: Int
  let createdAt: String?
}
struct LeadFormReviews: Decodable, Sendable { let reviews: [LeadFormReview] }
struct LeadFormReviewEnvelope: Decodable, Sendable { let review: LeadFormReview }

private extension Array {
  subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}
