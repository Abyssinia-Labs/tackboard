import AppKit
import WebKit

/// The web view remembers the last press, since moving the window by the page has to start from it.
final class Web: WKWebView {
  private(set) var pressed: NSEvent?
  override func mouseDown(with e: NSEvent) { pressed = e; super.mouseDown(with: e) }
}

/// A window with one of Tackboard's own pages in it.
@MainActor final class Page: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, NSWindowDelegate {
  let window: NSWindow, web: Web, path: String
  private var base: URL?, waiting: String?
  private let answer: ([String: Any]) async -> Any?

  init(path: String, title: String, size: NSSize, least: NSSize?, name: String, answer: @escaping ([String: Any]) async -> Any?) {
    self.path = path; self.answer = answer
    let c = WKWebViewConfiguration(); c.applicationNameForUserAgent = "Tackboard"
    web = Web(frame: NSRect(origin: .zero, size: size), configuration: c)
    window = NSWindow(contentRect: web.frame, styleMask: least == nil ? [.titled, .closable, .miniaturizable, .fullSizeContentView] : [.titled, .closable, .miniaturizable, .fullSizeContentView, .resizable], backing: .buffered, defer: false)
    super.init()
    // Said before anything on the page runs, and only to the page itself: what is in a board's frame never gets it.
    c.userContentController.addUserScript(WKUserScript(source: "document.documentElement.classList.add('app')", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "tackboard")
    web.navigationDelegate = self; web.uiDelegate = self; web.allowsBackForwardNavigationGestures = least != nil; web.isInspectable = true
    web.underPageBackgroundColor = Page.ground
    window.title = title; window.titleVisibility = .hidden; window.titlebarAppearsTransparent = true; window.isReleasedWhenClosed = false; window.backgroundColor = Page.ground; window.tabbingMode = .disallowed; window.delegate = self
    if let least { window.minSize = least; window.titlebarSeparatorStyle = .none; window.toolbarStyle = .unified; slim(false) }
    window.contentView = web; window.center(); window.setFrameAutosaveName(name)
  }
  static let ground = NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(red: 0.137, green: 0.153, blue: 0.145, alpha: 1) : NSColor(red: 0.776, green: 0.792, blue: 0.780, alpha: 1) }

  func open(_ at: URL, _ query: String = "") { base = at; window.contentView = web; web.load(URLRequest(url: URL(string: (waiting ?? path) + query, relativeTo: at)!)); waiting = nil }
  func bring() { NSApp.activate(); window.makeKeyAndOrderFront(nil) }
  /// Goes there without loading again, so nothing on the page is lost.
  func go(_ to: String) {
    guard web.url != nil, base != nil else { waiting = to; return }
    web.callAsyncJavaScript("history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate'))", arguments: ["to": to], in: nil, in: .page)
  }
  func run(_ js: String) { web.evaluateJavaScript(js) }
  /// In place of the page, for when there is none.
  func say(_ title: String, _ why: String, _ button: String, _ does: @escaping () -> Void) {
    let t = NSTextField(labelWithString: title), w = NSTextField(wrappingLabelWithString: why), b = Press(button, does), s = NSStackView(views: [t, w, b])
    t.font = .systemFont(ofSize: 26, weight: .bold); w.font = .systemFont(ofSize: 15); w.textColor = .secondaryLabelColor; w.preferredMaxLayoutWidth = 440; b.keyEquivalent = "\r"; b.controlSize = .large
    s.orientation = .vertical; s.alignment = .leading; s.spacing = 12; s.translatesAutoresizingMaskIntoConstraints = false
    let v = NSView(); v.addSubview(s); window.contentView = v; NSLayoutConstraint.activate([s.centerXAnchor.constraint(equalTo: v.centerXAnchor), s.centerYAnchor.constraint(equalTo: v.centerYAnchor), w.widthAnchor.constraint(lessThanOrEqualToConstant: 440)])
  }

  /* ---- where a page may go ---- */
  private func mine(_ u: URL) -> Bool { u.scheme == base?.scheme && u.host() == base?.host() && u.port == base?.port }
  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard let u = a.request.url else { return .cancel }
    if mine(u) { return .allow }
    // A board that is used runs its own scripts. Its frame stays where it is.
    if let f = a.targetFrame, !f.isMainFrame { return ["about", "blob", "data"].contains(u.scheme) ? .allow : .cancel }
    out(u); return .cancel
  }
  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? { if a.sourceFrame.isMainFrame, let u = a.request.url { out(u) }; return nil }
  private func out(_ u: URL) { if u.scheme == "https" || u.scheme == "http" { NSWorkspace.shared.open(u) } }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

  /* ---- what the page asks for ---- */
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) async -> (Any?, String?) {
    let o = m.frameInfo.securityOrigin
    guard m.frameInfo.isMainFrame, let base, o.host == base.host(), o.port == base.port ?? 80, let ask = m.body as? [String: Any] else { return (nil, "Only Tackboard's own page can ask for this.") }
    if let s = ask["copy"] as? String { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(s, forType: .string); return (nil, nil) }
    if ask["drag"] != nil { if let e = web.pressed, NSEvent.pressedMouseButtons & 1 == 1 { window.performDrag(with: e) }; return (nil, nil) }
    if ask["zoom"] != nil { switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") { case "None": break; case "Minimize": window.performMiniaturize(nil); default: window.performZoom(nil) }; return (nil, nil) }
    if ask["close"] != nil { window.performClose(nil); return (nil, nil) }
    if let tall = ask["tall"] as? Double, !window.styleMask.contains(.resizable) { fit(tall); return (nil, nil) }
    return (await answer(ask), nil)
  }
  /// As tall as what is in it, as far as the screen allows. The top stays where it is.
  private func fit(_ tall: Double) {
    let most = window.screen?.visibleFrame ?? window.frame, h = min(max(tall, 200), most.height); guard abs(h - window.frame.height) >= 1 else { return }
    window.setFrame(NSRect(x: window.frame.minX, y: max(most.minY, window.frame.maxY - h), width: window.frame.width, height: h), display: true)
  }
  /// It is put away and not gone, and a page can have something to end then.
  func windowWillClose(_ n: Notification) { run("dispatchEvent(new Event('shut'))") }
  /// The page goes up to the edge there too. Otherwise macOS keeps an empty bar over the top of it. It comes with the menu bar, when the pointer is at the top.
  func window(_ w: NSWindow, willUseFullScreenPresentationOptions o: NSApplication.PresentationOptions) -> NSApplication.PresentationOptions { [.fullScreen, .autoHideMenuBar, .autoHideDock, .autoHideToolbar] }
  /// The empty toolbar gives the three buttons their place beside the page. In full screen it would only make the bar that comes with the menu bar twice as tall, so there it is an ordinary one, with the name.
  private func slim(_ on: Bool) { window.toolbar = on ? nil : NSToolbar(); window.titleVisibility = on ? .visible : .hidden }
  func windowWillEnterFullScreen(_ n: Notification) { slim(true) }
  func windowDidFailToEnterFullScreen(_ w: NSWindow) { slim(false) }
  func windowDidEnterFullScreen(_ n: Notification) { run("document.documentElement.classList.add('whole')") }
  /// Only now: given back any earlier, the toolbar leaves the buttons where full screen had them.
  func windowDidExitFullScreen(_ n: Notification) { slim(false); run("document.documentElement.classList.remove('whole')") }
}

final class Press: NSButton {
  private let does: () -> Void
  init(_ title: String, _ does: @escaping () -> Void) { self.does = does; super.init(frame: .zero); self.title = title; bezelStyle = .rounded; target = self; action = #selector(go) }
  required init?(coder: NSCoder) { nil }
  @objc private func go() { does() }
}
