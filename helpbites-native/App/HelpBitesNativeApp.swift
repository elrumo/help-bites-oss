import SwiftUI

@main struct HelpBitesNativeApp: App {
  #if os(iOS)
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
  #else
  @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
  #endif
  @State private var session = SessionStore()
  init() { URLCache.shared = URLCache(memoryCapacity: 16 << 20, diskCapacity: 128 << 20) }
  var body: some Scene {
    WindowGroup { RootView(session: session).task { await session.bootstrap() } }
      .commands { AppCommands(); TextSizeCommands() }
      #if os(iOS)
      // Planning items and edits made offline, in the app or the share sheet, go up while the app is closed.
      .backgroundTask(.appRefresh(PlanningSync.refreshTask)) { await PlanningSync.sendInBackground() }
      #endif
      #if os(macOS)
      .defaultSize(width: 1200, height: 800)
      #endif
  }
}
