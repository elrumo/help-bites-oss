#if os(iOS)
import BackgroundTasks
#endif
import Foundation
import Observation

/// Sends the outbox (`PlanningOutbox`): new planning items made on this device, in the app or the share sheet,
/// that the server has not taken yet, and edits to items on the server that got no answer (files pasted offline
/// among them). Every new item goes through it, so none is lost to a dropped connection or a closed app. It sends on
/// launch, on coming back to the app, when the server answers again, and on iPhone and iPad in a background refresh.
@MainActor @Observable final class PlanningSync {
  let session: SessionStore
  /// What waits for this server and workspace, oldest first.
  private(set) var pending: [PendingItem] = []
  /// Edits waiting for this server and workspace, by item id.
  private(set) var edits: [String: PendingEdit] = [:]
  /// Bumped when an item went up or was refused, so an open board reads its items again.
  private(set) var revision = 0
  /// Uploaded this session: local id → server id, so an editor still open on a waiting item keeps working.
  private var uploaded: [String: String] = [:]
  /// Items on their way up, so one is never sent twice at once.
  private var sending: Set<String> = []
  /// Files uploaded this session, by their name in the outbox: an editor still holding the local copy saves the server's.
  private var sentFiles: [String: JSONValue] = [:]
  private var run: Task<Void, Never>?

  init(session: SessionStore) {
    self.session = session
    reload()
  }

  func reload() {
    pending = PlanningOutbox.all().filter { $0.endpoint == session.endpoint && $0.workspaceId == session.workspaceId }
    edits = Dictionary(PlanningOutbox.allEdits().filter { $0.endpoint == session.endpoint && $0.workspaceId == session.workspaceId }.map { ($0.itemId, $0) }) { $1 }
  }

  func entries(_ projectId: String) -> [PendingItem] { pending.filter { $0.projectId == projectId } }
  func entry(_ id: String) -> PendingItem? { pending.first { $0.id == id } }
  func serverId(_ localId: String) -> String? { uploaded[localId] }

  enum Submitted { case sent(BoardItem), queued(PendingItem) }

  /// A new item: written to the outbox, then sent. With no answer from the server it stays there and goes up later;
  /// a refusal takes it out again and throws, so the editor says why and keeps the form (and its files).
  func submit(_ projectId: String, _ fields: [String: JSONValue], newLabels: [PendingItem.NewLabel] = []) async throws -> Submitted {
    var entry = PendingItem(endpoint: session.endpoint, workspaceId: session.workspaceId, projectId: projectId, fields: fields)
    entry.newLabels = newLabels.isEmpty ? nil : newLabels
    try PlanningOutbox.save(entry)
    await settled()
    do {
      return .sent(try await deliver(&entry))
    } catch APIError.server(let message) {
      PlanningOutbox.remove(entry, keepingFiles: true)
      throw APIError.server(message)
    } catch APIError.transport {
      reload()
      return .queued(entry)
    } catch {
      reload()
      throw error
    }
  }

  /// Sends what waits, new items first (oldest first) and then edits, and stops at the first that gets no answer. One the
  /// server refuses keeps the reason, which a new item's card shows, and is tried again next time.
  func drain() {
    guard run == nil, !session.token.isEmpty else { return }
    run = Task {
      await sendAll()
      run = nil
    }
  }

  /// Waits for a run in progress, so an edit or a delete never races the upload of the same item.
  func settled() async { await run?.value }

  private func sendAll() async {
    reload()
    var changed = false
    var answered = true
    outbox: for id in pending.map(\.id) where !sending.contains(id) {
      guard var entry = PlanningOutbox.load(id) else { continue }
      do {
        _ = try await deliver(&entry)
      } catch {
        switch error {
        case APIError.transport, APIError.unauthorized, APIError.cancelled: answered = false; break outbox
        default:
          entry.error = error.localizedDescription
          try? PlanningOutbox.save(entry)
        }
      }
      changed = true
    }
    // An edit goes after the new items, since it may name one (an epic) that was waiting too.
    if answered {
      edits: for edit in edits.values.sorted(by: { $0.itemId < $1.itemId }) {
        do {
          try await deliver(edit)
        } catch {
          switch error {
          case APIError.transport, APIError.unauthorized, APIError.cancelled: break edits
          default:
            var refused = edit
            refused.error = error.localizedDescription
            try? PlanningOutbox.save(refused)
          }
        }
        changed = true
      }
    }
    reload()
    if changed { revision += 1 }
  }

  private func deliver(_ entry: inout PendingItem) async throws -> BoardItem {
    struct Created: Decodable, Sendable { let item: BoardItem }
    guard sending.insert(entry.id).inserted else { throw APIError.cancelled }
    defer { sending.remove(entry.id) }
    let session = session
    let projectId = entry.projectId
    let created: Created = try await PlanningOutbox.deliver(&entry, ensureLabels: { labels in
      try await Self.ensureLabels(labels, projectId: projectId, session: session)
    }, upload: { file, name, mime in
      try await upload(file, name: name, mime: mime, projectId: projectId)
    }, create: { body in
      try await session.send("/v1/admin/board-items?project=\(projectId)", body: body)
    })
    uploaded[entry.id] = created.item.id
    PlanningOutbox.replace(entry.id, with: created.item.id)
    reload()
    return created.item
  }

  /// A waiting edit: the files it added go up, then the PATCH. It leaves the outbox once the server has it, unless it was
  /// changed meanwhile, when the newer one goes next time.
  private func deliver(_ edit: PendingEdit) async throws {
    let fields = try await uploadingFiles(edit.fields, projectId: edit.projectId)
    let _: EmptyBody = try await session.send("/v1/admin/board-items/\(edit.itemId)", method: "PATCH", body: fields)
    if PlanningOutbox.edit(edit.itemId)?.fields == edit.fields { PlanningOutbox.removeEdit(edit.itemId) }
  }

  /// Labels typed while offline join the board's labels (the lists saved whole, as BoardStore.addLabel does); one that
  /// is there already is left as it is.
  private static func ensureLabels(_ wanted: [PendingItem.NewLabel], projectId: String, session: SessionStore) async throws {
    struct Row: Decodable, Sendable { let id: String; let board: BoardConfig? }
    struct Rows: Decodable, Sendable { let projects: [Row] }
    struct Lists: Encodable, Sendable { let statuses: [FeedbackStatusDefinition]; let labels: [FeedbackTagDefinition] }
    struct Patch: Encodable, Sendable { let board: Lists }
    let rows: Rows = try await session.get("/v1/admin/projects")
    guard let board = rows.projects.first(where: { $0.id == projectId })?.board else { return }
    let missing = wanted.filter { new in !board.labels.contains { $0.key == new.key } }
    guard !missing.isEmpty else { return }
    let labels = board.labels + missing.map { FeedbackTagDefinition(key: $0.key, label: $0.label, color: "neutral") }
    let _: EmptyBody = try await session.send("/v1/admin/projects/\(projectId)", method: "PATCH", body: Patch(board: Lists(statuses: board.statuses, labels: labels)))
  }

  private func upload(_ file: URL, name: String, mime: String, projectId: String) async throws -> JSONValue {
    // Mapped, so a 100 MB video is read from disk as it is sent.
    let data = try Data(contentsOf: file, options: .mappedIfSafe)
    let attachment: ItemAttachment = try await session.upload("/v1/feedback/attachments?project=\(projectId)", file: data, filename: name, mimeType: mime)
    sentFiles[file.lastPathComponent] = attachment.asJSON
    return attachment.asJSON
  }

  /// An edit to an item already on the server that still names files on this device (its editor was open while it
  /// went up): the copies uploaded meanwhile stand in, and the rest are uploaded now.
  func uploadingFiles(_ fields: [String: JSONValue], projectId: String) async throws -> [String: JSONValue] {
    guard let list = fields["attachments"]?.array, !PlanningOutbox.localFiles(fields).isEmpty else { return fields }
    var files: [JSONValue] = []
    for value in list {
      guard let file = value.object, let local = file["url"]?.string.flatMap(PlanningOutbox.fileURL) else { files.append(value); continue }
      if let sent = sentFiles[local.lastPathComponent] {
        files.append(sent)
      } else if FileManager.default.fileExists(atPath: local.path) {
        files.append(try await upload(local, name: file["name"]?.string ?? local.lastPathComponent, mime: file["mime"]?.string ?? "application/octet-stream", projectId: projectId))
        try? FileManager.default.removeItem(at: local)
      }
    }
    var next = fields
    next["attachments"] = .array(files)
    return next
  }

  /// An edit to an item still waiting, merged into what will be sent (`.null` clears a field); files it no longer
  /// carries are deleted. nil when it is not waiting any more.
  func amend(_ id: String, _ patch: [String: JSONValue]) throws -> PendingItem? {
    guard var entry = PlanningOutbox.load(id) else { return nil }
    let before = Set(PlanningOutbox.localFiles(entry.fields))
    for (key, value) in patch { entry.fields[key] = value == .null ? nil : value }
    entry.error = nil
    try PlanningOutbox.save(entry)
    before.subtracting(PlanningOutbox.localFiles(entry.fields)).forEach { try? FileManager.default.removeItem(at: $0) }
    reload()
    return entry
  }

  /// An edit to an item on the server that could not be sent, merged into the one already waiting for it; files it no
  /// longer carries are deleted. The caller drains, so it goes at once when the server answers.
  func queueEdit(_ itemId: String, projectId: String, _ patch: [String: JSONValue]) throws {
    var edit = PlanningOutbox.edit(itemId) ?? PendingEdit(itemId: itemId, endpoint: session.endpoint, workspaceId: session.workspaceId, projectId: projectId, fields: [:])
    let before = Set(PlanningOutbox.localFiles(edit.fields))
    edit.fields.merge(patch) { $1 }
    edit.error = nil
    try PlanningOutbox.save(edit)
    before.subtracting(PlanningOutbox.localFiles(edit.fields)).forEach { try? FileManager.default.removeItem(at: $0) }
    reload()
  }

  /// The item as it will be once its waiting edit is sent; nil when none waits.
  func overlay(_ item: BoardItem) -> BoardItem? {
    guard let edit = edits[item.id], let data = try? JSONEncoder().encode(item), case .object(let fields)? = try? JSONDecoder().decode(JSONValue.self, from: data) else { return nil }
    return JSONValue.object(fields.merging(edit.fields) { $1 }).decoded(BoardItem.self)
  }

  /// The item is gone from the server: its waiting edit is dropped, with the files it carried.
  func discardEdit(_ itemId: String) {
    guard let edit = PlanningOutbox.edit(itemId) else { return }
    PlanningOutbox.localFiles(edit.fields).forEach { try? FileManager.default.removeItem(at: $0) }
    PlanningOutbox.removeEdit(itemId)
    reload()
  }

  /// Why the server refused an item's waiting edit, if it did.
  func editError(_ itemId: String) -> String? { edits[itemId]?.error }

  #if os(iOS)
  /// The background refresh that sends what waits while the app is closed (BGTaskSchedulerPermittedIdentifiers).
  static let refreshTask = "com.helpbites.operator.outbox"

  /// Asks the system to wake the app in a while, for what waits now or what the share sheet keeps meanwhile.
  static func scheduleRefresh() {
    let request = BGAppRefreshTaskRequest(identifier: refreshTask)
    request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
    try? BGTaskScheduler.shared.submit(request)
  }

  /// The background refresh: what waits goes up, with the session the app keeps on disk; another refresh is asked for
  /// while something still waits.
  static func sendInBackground() async {
    let session = SessionStore()
    guard !session.token.isEmpty else { return }
    await session.api.setWorkspace(session.workspaceId)
    let sync = PlanningSync(session: session)
    guard !sync.pending.isEmpty || !sync.edits.isEmpty else { return }
    sync.drain()
    await sync.settled()
    if !sync.pending.isEmpty || !sync.edits.isEmpty { scheduleRefresh() }
  }
  #endif

  /// Deleting a waiting item: it never goes up, and its files go.
  func discard(_ id: String) {
    if let entry = PlanningOutbox.load(id) { PlanningOutbox.remove(entry) }
    reload()
  }
}
