import Foundation

/// A new planning item the server has not taken yet: made offline in the app or the share sheet, or on its way up.
struct PendingItem: Codable, Identifiable, Sendable {
  /// `local-…`: the card's id on this device until it is uploaded, and the `clientId` that keeps a retried upload
  /// from making a second item.
  let id: String
  /// The server and workspace it belongs to: it is only ever sent there.
  let endpoint: String
  let workspaceId: String
  let projectId: String
  /// The body of `POST /v1/admin/board-items`. An attachment still on this device has a `local:<file>` url.
  var fields: [String: JSONValue]
  let createdAt: Date
  /// Why the server refused it last time (a label or epic deleted since). It stays, and is tried again.
  var error: String?
  /// Labels made offline that the board does not have yet: they are added to the project's labels before the item goes
  /// up, since the item names them. Optional so an entry written by an older build still loads.
  var newLabels: [NewLabel]?

  struct NewLabel: Codable, Equatable, Sendable {
    var key, label: String
  }

  static let prefix = "local-"
  static func isLocal(_ id: String) -> Bool { id.hasPrefix(prefix) }

  init(endpoint: String, workspaceId: String, projectId: String, fields: [String: JSONValue]) {
    id = Self.prefix + UUID().uuidString.lowercased()
    self.endpoint = endpoint
    self.workspaceId = workspaceId
    self.projectId = projectId
    self.fields = fields
    createdAt = Date()
  }
}

/// An edit to an item already on the server that got no answer (offline, or the server down): the fields of
/// `PATCH /v1/admin/board-items/:id`, with the files added meanwhile still on this device as `local:` attachments. One
/// per item, later edits merged in; it goes up when the server answers again.
struct PendingEdit: Codable, Sendable {
  let itemId: String
  /// The server and workspace it belongs to, as for a new item.
  let endpoint: String
  let workspaceId: String
  let projectId: String
  /// `.null` clears a field on the server, so it is kept.
  var fields: [String: JSONValue]
  /// Why the server refused it last time. It stays, and is tried again.
  var error: String?
}

/// The outbox of new planning items, on disk so none is ever lost: an item is written here before it is sent and
/// removed only once the server has answered with it, and the files it carries wait here too. One JSON file per
/// item, so the share sheet can add one while the app sends another. In the App Group on iPhone and iPad (the share
/// sheet writes, the app sends), in Application Support so the system never purges it.
/// Compiled into the app and the share extension.
enum PlanningOutbox {
  static let directory: URL = {
    #if os(iOS)
    let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: SharedStore.group)?.appending(path: "Library/Application Support", directoryHint: .isDirectory)
    #else
    let base: URL? = nil
    #endif
    let url = (base ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]).appending(path: "outbox", directoryHint: .isDirectory)
    try? FileManager.default.createDirectory(at: url.appending(path: "files", directoryHint: .isDirectory), withIntermediateDirectories: true)
    return url
  }()

  private static func entryURL(_ id: String) -> URL { directory.appending(path: "\(id).json") }

  static func save(_ entry: PendingItem) throws {
    try JSONEncoder().encode(entry).write(to: entryURL(entry.id), options: .atomic)
  }

  static func load(_ id: String) -> PendingItem? {
    (try? Data(contentsOf: entryURL(id))).flatMap { try? JSONDecoder().decode(PendingItem.self, from: $0) }
  }

  /// Every waiting item, oldest first: the order they are sent in, so an epic goes up before its cards.
  static func all() -> [PendingItem] {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
    return names.filter { $0.hasSuffix(".json") }.compactMap { load(String($0.dropLast(5))) }.sorted { $0.createdAt < $1.createdAt }
  }

  /// The item leaves the outbox. Its files go with it, unless an editor still shows them (`keepingFiles`).
  static func remove(_ entry: PendingItem, keepingFiles: Bool = false) {
    if !keepingFiles { localFiles(entry.fields).forEach { try? FileManager.default.removeItem(at: $0) } }
    try? FileManager.default.removeItem(at: entryURL(entry.id))
  }

  // MARK: Edits

  /// `edits/<item id>.json`, apart from the new items.
  private static var edits: URL { directory.appending(path: "edits", directoryHint: .isDirectory) }

  static func save(_ edit: PendingEdit) throws {
    try FileManager.default.createDirectory(at: edits, withIntermediateDirectories: true)
    try JSONEncoder().encode(edit).write(to: edits.appending(path: "\(edit.itemId).json"), options: .atomic)
  }

  static func edit(_ itemId: String) -> PendingEdit? {
    (try? Data(contentsOf: edits.appending(path: "\(itemId).json"))).flatMap { try? JSONDecoder().decode(PendingEdit.self, from: $0) }
  }

  static func allEdits() -> [PendingEdit] {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: edits.path)) ?? []
    return names.filter { $0.hasSuffix(".json") }.compactMap { edit(String($0.dropLast(5))) }
  }

  /// The edit is on the server: it leaves the outbox (its files went up with it).
  static func removeEdit(_ itemId: String) {
    try? FileManager.default.removeItem(at: edits.appending(path: "\(itemId).json"))
  }

  // MARK: Files

  static let localScheme = "local:"

  /// Keeps a file for an item that is not uploaded yet, and returns the attachment url that stands for it.
  static func keep(_ data: Data, ext: String) throws -> String {
    let name = "\(UUID().uuidString.lowercased()).\(ext)"
    try data.write(to: directory.appending(path: "files/\(name)"), options: .atomic)
    return localScheme + name
  }

  /// The same for a file already on disk (a video), copied rather than read into memory.
  static func keep(copying file: URL, ext: String) throws -> String {
    let name = "\(UUID().uuidString.lowercased()).\(ext)"
    try FileManager.default.copyItem(at: file, to: directory.appending(path: "files/\(name)"))
    return localScheme + name
  }

  /// The file behind a `local:` attachment url; nil for one already on the server.
  static func fileURL(_ attachmentURL: String) -> URL? {
    guard attachmentURL.hasPrefix(localScheme) else { return nil }
    let name = (String(attachmentURL.dropFirst(localScheme.count)) as NSString).lastPathComponent
    return name.isEmpty ? nil : directory.appending(path: "files/\(name)")
  }

  static func localFiles(_ fields: [String: JSONValue]) -> [URL] {
    (fields["attachments"]?.array ?? []).compactMap { $0.object?["url"]?.string.flatMap(fileURL) }
  }

  // MARK: Sending

  /// Adds the labels made offline to the board, then uploads the files still on this device, then creates the item with its `clientId`; the entry leaves the outbox
  /// once the server has it. Each upload that goes through is saved at once, so a retry never sends it again. A file
  /// that has gone from the disk is dropped rather than holding the item back forever. Throws whatever the server or
  /// the network did; the entry then stays as it is.
  @MainActor static func deliver<Created>(
    _ entry: inout PendingItem,
    ensureLabels: (_ labels: [PendingItem.NewLabel]) async throws -> Void,
    upload: (_ file: URL, _ name: String, _ mime: String) async throws -> JSONValue,
    create: (_ body: [String: JSONValue]) async throws -> Created
  ) async throws -> Created {
    // The labels made offline join the board first, since the item names them; once they are there they are not sent again.
    if let labels = entry.newLabels, !labels.isEmpty {
      try await ensureLabels(labels)
      entry.newLabels = nil
      try save(entry)
    }
    var attachments = entry.fields["attachments"]?.array ?? []
    var index = 0
    while index < attachments.count {
      let file = attachments[index].object ?? [:]
      guard let local = file["url"]?.string.flatMap(fileURL) else { index += 1; continue }
      if FileManager.default.fileExists(atPath: local.path) {
        attachments[index] = try await upload(local, file["name"]?.string ?? local.lastPathComponent, file["mime"]?.string ?? "application/octet-stream")
        index += 1
      } else {
        attachments.remove(at: index)
      }
      entry.fields["attachments"] = .array(attachments)
      try save(entry)
      try? FileManager.default.removeItem(at: local)
    }
    var body = entry.fields
    body["clientId"] = .string(entry.id)
    let created = try await create(body)
    remove(entry)
    return created
  }

  /// Once `localId` is on the server as `serverId`, the items still waiting that named it as their epic name it too.
  static func replace(_ localId: String, with serverId: String) {
    for var entry in all() {
      var changed = false
      for key in ["epicId", "releaseId"] where entry.fields[key]?.string == localId {
        entry.fields[key] = .string(serverId)
        changed = true
      }
      if changed { try? save(entry) }
    }
  }
}
