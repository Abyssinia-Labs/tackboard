import AppKit
import UserNotifications

/// The number on the Dock icon, and one notification for what came while you were looking at something else. The service says what it is; this keeps what was told, and what came since you last looked.
@MainActor final class Watch: NSObject, UNUserNotificationCenterDelegate {
  private let service: Service, show: (String) -> Void, looking: () -> Bool, gone: () async -> Void
  private var soon: Task<Void, Never>?, listening: Task<Void, Never>?
  private let center = UNUserNotificationCenter.current(), keep = UserDefaults.standard
  private(set) var muted = false
  /// Something is different in Tackboard.
  var changed: () -> Void = {}
  var on: Bool { get { keep.object(forKey: "notify") as? Bool ?? true } set { keep.set(newValue, forKey: "notify"); check() } }

  init(_ service: Service, looking: @escaping () -> Bool, show: @escaping (String) -> Void, gone: @escaping () async -> Void) {
    self.service = service; self.looking = looking; self.show = show; self.gone = gone; super.init(); center.delegate = self
  }
  func start() {
    guard listening == nil else { return }
    listening = Task {
      var last = Date.now
      while !Task.isCancelled {
        check(); do { let lines = try await service.changes(); defer { last = .now }; for try await l in lines where l.hasPrefix("data:") { check(); changed() } } catch {}
        try? await Task.sleep(for: .seconds(1))
        // An update takes a few seconds, and then it is back. After more than that, nobody is going to start it but this app.
        if Date.now.timeIntervalSince(last) > 15 { await gone(); last = .now }
      }
    }
  }
  /// Several things that happen together arrive as one.
  func check() {
    guard soon == nil else { return }
    soon = Task { try? await Task.sleep(for: .seconds(1)); soon = nil; await tell() }
  }
  private func tell() async {
    let here = looking(), had = keep.stringArray(forKey: "news") ?? []
    guard let r = await service.post("api/notice", ["told": keep.stringArray(forKey: "told") ?? NSNull(), "news": had, "looking": here]), let told = r["told"] as? [String], let n = r["count"] as? Int else { return }
    let news = r["news"] as? [String] ?? []
    NSApp.dockTile.badgeLabel = on && n > 0 ? "\(n)" : nil; keep.set(told, forKey: "told"); keep.set(looking() ? [] : news, forKey: "news")
    guard on, !looking() else { return }
    guard let x = r["notice"] as? [String: Any], let title = x["title"] as? String else { if !had.isEmpty { center.removeDeliveredNotifications(withIdentifiers: [Watch.one]) }; return }
    let fresh = r["fresh"] as? Bool ?? true, loud = r["loud"] as? Bool ?? true
    // Less is left than it says, because some of it was answered on another device. One that you cleared away doesn't come back for that.
    if !fresh { guard news != had, await center.deliveredNotifications().contains(where: { $0.request.identifier == Watch.one }) else { return } }
    let c = UNMutableNotificationContent(); c.title = title; c.body = x["body"] as? String ?? ""; if loud { c.sound = .default } else { c.interruptionLevel = .passive }
    c.userInfo = ["path": "/\(x["ref"] as? String ?? "")\((x["board"] as? String).map { $0.isEmpty ? "" : "/\($0)" } ?? "")"]
    try? await center.add(UNNotificationRequest(identifier: Watch.one, content: c, trigger: nil))
  }
  /// There is only ever one. A new one takes the place of the one before.
  private static let one = "news"
  /// macOS asks once. It is asked when agents are connected, since that is when there is something to tell.
  func allow() async { if on { _ = try? await center.requestAuthorization(options: [.alert, .badge, .sound]) }; await refresh() }
  func refresh() async { let may = await center.notificationSettings().authorizationStatus; muted = on && may == .denied }
  /// Once you are back, the window itself shows all of it.
  func seen() { center.removeAllDeliveredNotifications(); keep.set([String](), forKey: "news"); check() }

  nonisolated func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
    if let p = r.notification.request.content.userInfo["path"] as? String { await MainActor.run { show(p) } }
  }
}
