import Foundation

// The shapes of /v1/admin/push and /v1/admin/push/stats (shared/push.ts, server/utils/push.ts, docs/PUSH.md).

/// The project's APNs key, never the key itself.
struct PushSettings: Decodable, Equatable, Sendable {
  var configured: Bool
  var keyId: String
  var teamId: String
  var bundleId: String
  var updatedAt: String?

  static let empty = PushSettings(configured: false, keyId: "", teamId: "", bundleId: "", updatedAt: nil)
}

/// Who a push goes to. `platform` nil is both; no `versions` is every version; `sandbox` is a test send.
struct PushAudience: Codable, Equatable, Sendable {
  var platform: String?
  var versions: [String]
  var sandbox: Bool

  /// `pushAudienceMatches` of shared/push.ts.
  func matches(_ install: PushInstallGroup) -> Bool {
    if sandbox != install.sandbox { return false }
    if let platform, platform != install.platform { return false }
    return versions.isEmpty || versions.contains(install.appVersion)
  }
}

/// The installs of one platform, app version and build kind.
struct PushInstallGroup: Decodable, Equatable, Sendable {
  let platform: String
  let appVersion: String
  let sandbox: Bool
  let count: Int
}

/// One push with what came of it.
struct PushItem: Decodable, Identifiable, Equatable, Sendable {
  struct Counts: Decodable, Equatable, Sendable { var targeted, accepted, failed, unregistered: Int }
  struct Opened: Decodable, Equatable, Sendable { var count, installs: Int }
  let id: String
  var title: String
  var body: String
  var payload: [String: JSONValue]
  var audience: PushAudience
  /// scheduled, sending, sent or failed.
  var status: String
  var sendAt: String?
  var sentAt: String?
  var createdAt: String?
  var counts: Counts
  /// APNs' reason for each failure, counted.
  var reasons: [String: Int]
  var error: String
  /// Taps the app reported: in all, and installs (each counted once a day).
  var opened: Opened
  /// Opened installs over accepted, 0 to 1; nil before any was accepted.
  var openRate: Double?
}

struct PushOverview: Decodable, Sendable {
  struct Installs: Decodable, Sendable { var total: Int; var groups: [PushInstallGroup] }
  var settings: PushSettings
  var pushes: [PushItem]
  var installs: Installs
}

/// What the app reported: one row a day, kind, detail and action, and each local notification in total.
struct PushStats: Decodable, Sendable {
  struct Row: Decodable, Sendable { let day, kind, detail, action: String; let count, installs: Int }
  struct Tally: Decodable, Sendable { let count, installs: Int }
  struct Notification: Decodable, Identifiable, Sendable {
    let kind, detail: String
    let actions: [String: Tally]
    var id: String { kind + "\t" + detail }
  }
  let since: String
  let days: [Row]
  let notifications: [Notification]
}

enum PushText {
  /// `PUSH_ACTIONS`, in the order the numbers are shown.
  static let actions: [(id: String, label: String)] = [
    ("sent", String(localized: "Sent")), ("opened", String(localized: "Opened")), ("tried", String(localized: "Tried")), ("closed", String(localized: "Closed"))
  ]

  static func platform(_ value: String?) -> String {
    switch value {
    case "ios"?: String(localized: "iPhone and iPad")
    case "macos"?: String(localized: "Mac")
    case nil: String(localized: "All platforms")
    case let other?: other
    }
  }

  static func status(_ value: String) -> String {
    switch value {
    case "scheduled": String(localized: "Scheduled")
    case "sending": String(localized: "Sending")
    case "sent": String(localized: "Sent")
    case "failed": String(localized: "Failed")
    default: value
    }
  }

  static func installs(_ count: Int) -> String {
    count == 1 ? String(localized: "1 install") : String(localized: "\(count.formatted()) installs")
  }

  /// "iPhone and iPad · 1.4, 1.5 · Development builds".
  static func audience(_ audience: PushAudience) -> String {
    [
      platform(audience.platform),
      audience.versions.isEmpty ? String(localized: "Every version") : audience.versions.joined(separator: ", "),
      audience.sandbox ? String(localized: "Development builds") : String(localized: "Release builds")
    ].joined(separator: " · ")
  }

  static func percent(_ value: Double) -> String { value.formatted(.percent.precision(.fractionLength(0...1))) }
}
