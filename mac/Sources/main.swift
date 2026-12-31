import AppKit

@MainActor final class App: NSObject, NSApplicationDelegate {
  private let service = Service()
  private lazy var watch = Watch(service, looking: { [unowned self] in NSApp.isActive && page.window.isVisible && !page.window.isMiniaturized }, show: { [unowned self] in show($0) }, gone: { [unowned self] in await again(after: service.at) })
  private lazy var page = Page(path: "/", title: "Tackboard", size: NSSize(width: 1280, height: 800), least: NSSize(width: 480, height: 420), name: "Main") { [unowned self] in await answer($0) }
  private lazy var prefs = Page(path: "/-/settings", title: "Settings", size: NSSize(width: 640, height: updates?.on == nil ? 938 : 1002), least: nil, name: "Settings") { [unowned self] in await answer($0) }
  private lazy var devices = Page(path: "/-/devices", title: "Your other devices", size: NSSize(width: 640, height: 480), least: nil, name: "Devices") { [unowned self] in await answer($0) }
  private lazy var near = Near(service) { [unowned self] in connect("") }
  private var ready = false, updates: Updates?

  func applicationDidFinishLaunching(_ n: Notification) { updates = Updates(); NSApp.mainMenu = menu(); page.bring(); Task { await begin() } }
  private func begin() async {
    do {
      try await service.start(); ready = true; page.open(service.at); watch.changed = { [weak self] in self?.near.check() }; watch.start(); if near.on { near.start() }; await watch.refresh()
      try? Bundle.main.bundlePath.write(to: Place.home.appending(path: "app"), atomically: true, encoding: .utf8)
    } catch { page.say("Tackboard didn’t start", error.localizedDescription, "Try again") { [weak self] in Task { await self?.begin() } } }
  }
  /// The service was away for a while and is started again. It can be at another address then.
  private func again(after was: URL) async {
    guard (try? await service.start()) != nil, service.at != was else { return }
    page.open(service.at); if prefs.web.url != nil { prefs.open(service.at) }; if devices.web.url != nil { devices.open(service.at) }
  }
  /// A window that closes is only put away, so it is there at once when you want it again.
  func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { false }
  func applicationShouldHandleReopen(_ a: NSApplication, hasVisibleWindows v: Bool) -> Bool { if !v { page.bring() }; return true }
  func applicationDidBecomeActive(_ n: Notification) { if ready { watch.seen(); Task { await watch.refresh() } } }
  func applicationShouldTerminate(_ a: NSApplication) -> NSApplication.TerminateReply { Task { await service.quit(); a.reply(toApplicationShouldTerminate: true) }; return .terminateLater }

  /// tackboard://open/loaf/order-page/basket: the same place as in the browser, in here.
  func application(_ a: NSApplication, open urls: [URL]) {
    guard let u = urls.last, u.scheme == Place.scheme, u.host() == "open", u.path().wholeMatch(of: /(\/[a-z0-9-]+){0,3}\/?/) != nil, !u.path().hasPrefix("/-") else { return }
    show((u.path().isEmpty ? "/" : u.path()) + (u.query().map { "?\($0)" } ?? ""))
  }
  private func show(_ path: String) { page.go(path); page.bring() }

  /// The window for other devices. `what` is what to connect there, and nothing when it is only shown.
  private func connect(_ what: String) {
    if devices.web.url == nil { devices.open(service.at, what.isEmpty ? "" : "?for=\(what)") } else { devices.run("dispatchEvent(new CustomEvent('shown', { detail: '\(what)' }))") }; devices.bring()
  }
  private func answer(_ ask: [String: Any]) async -> Any? {
    switch ask["show"] as? String {
    case "folder": NSWorkspace.shared.activateFileViewerSelecting([Place.home])
    case "login": service.openLoginItems()
    case "devices": connect(["phone", "mac"].first { $0 == ask["for"] as? String } ?? "")
    case "network": NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork")!)
    case "update": updates?.check()
    case "notifications": NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=\(Bundle.main.bundleIdentifier ?? "")")!)
    default: break
    }
    if ask["near"] != nil { near.start() }
    if ask["connected"] != nil { Task { await watch.allow() } }
    guard let p = ask["prefs"] as? [String: Any] else { return nil }
    if let on = p["stay"] as? Bool { try? await service.set(stay: on) }
    if let on = p["notify"] as? Bool { watch.on = on; if on { await watch.allow() } }
    if let on = p["updates"] as? Bool { updates?.set(on: on) }
    await watch.refresh()
    return ["stay": service.stay, "others": service.others, "blocked": service.blocked, "notify": watch.on, "muted": watch.muted, "updates": updates?.on.map { $0 as Any } ?? NSNull()]
  }

  @objc private func settings() { if ready, prefs.web.url == nil { prefs.open(service.at) }; if ready { prefs.bring() } }
  @objc private func check() { updates?.check() }
  @objc private func home() { page.bring() }
  @objc private func again() { (NSApp.keyWindow === prefs.window ? prefs : NSApp.keyWindow === devices.window ? devices : page).web.reload() }
  @objc private func back() { page.web.goBack() }
  @objc private func forward() { page.web.goForward() }
  @objc private func keys() { page.bring(); page.run("dispatchEvent(new Event('keys'))") }

  private func menu() -> NSMenu {
    func item(_ t: String, _ a: Selector?, _ k: String = "", _ m: NSEvent.ModifierFlags = .command, mine: Bool = false) -> NSMenuItem { let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = m; if mine { i.target = self }; return i }
    func sub(_ t: String, _ items: [NSMenuItem]) -> NSMenuItem { let i = NSMenuItem(), m = NSMenu(title: t); m.items = items; i.submenu = m; return i }
    let line = NSMenuItem.separator, window = sub("Window", [item("Minimize", #selector(NSWindow.performMiniaturize), "m"), item("Zoom", #selector(NSWindow.performZoom)), line(), item("Tackboard", #selector(home), "0", mine: true)])
    let help = sub("Help", [item("Keys", #selector(keys), mine: true)]), main = NSMenu()
    main.items = [
      sub("Tackboard", [item("About Tackboard", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))] + (updates?.on == nil ? [] : [item("Check for Updates…", #selector(check), mine: true)]) + [line(), item("Settings…", #selector(settings), ",", mine: true), line(), item("Hide Tackboard", #selector(NSApplication.hide), "h"), item("Hide Others", #selector(NSApplication.hideOtherApplications), "h", [.command, .option]), line(), item("Quit Tackboard", #selector(NSApplication.terminate), "q")]),
      sub("File", [item("Close Window", #selector(NSWindow.performClose), "w")]),
      sub("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), line(), item("Cut", #selector(NSText.cut), "x"), item("Copy", #selector(NSText.copy), "c"), item("Paste", #selector(NSText.paste), "v"), item("Select All", #selector(NSText.selectAll), "a")]),
      sub("View", [item("Back", #selector(back), "[", mine: true), item("Forward", #selector(forward), "]", mine: true), item("Reload", #selector(again), "r", mine: true), line(), item("Enter Full Screen", #selector(NSWindow.toggleFullScreen), "f", [.command, .control])]),
      window, help]
    NSApp.windowsMenu = window.submenu; NSApp.helpMenu = help.submenu; return main
  }
}
let app = NSApplication.shared, delegate = App()
app.delegate = delegate; app.setActivationPolicy(.regular); app.run()
