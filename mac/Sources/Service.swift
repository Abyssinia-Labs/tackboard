import Foundation
import ServiceManagement

struct Health: Decodable { let app: String, home: String, build: String?, by: String? }
struct Failed: LocalizedError { let errorDescription: String? }

/// Tackboard itself runs beside this app, as a program of its own: agents need it while no window is open. This finds the one that runs, or starts it.
@MainActor final class Service {
  private(set) var at = Place.local
  /// Something else runs Tackboard for these designs, such as a copy of its source. That one stays, and says itself when it runs.
  private(set) var others = false
  private var child: Process?
  private let web = { let c = URLSessionConfiguration.ephemeral; c.timeoutIntervalForRequest = 2; c.connectionProxyDictionary = [:]; return URLSession(configuration: c) }()

  /// Agents can draw while the app is closed. It is on until you say otherwise.
  var stay: Bool { get { UserDefaults.standard.object(forKey: "stay") as? Bool ?? true } set { UserDefaults.standard.set(newValue, forKey: "stay") } }
  var blocked: Bool { stay && !others && SMAppService.statusForLegacyPlist(at: Login.file) == .requiresApproval }

  /// It has to be Tackboard, and for the same designs: another program, or a practice copy, can be at an address like it.
  private func health(_ u: URL) async -> Health? {
    guard let (d, _) = try? await web.data(from: u.appending(path: "health")), let h = try? JSONDecoder().decode(Health.self, from: d), h.app == "tackboard" else { return nil }
    return URL(fileURLWithPath: h.home).standardizedFileURL.path == Place.home.standardizedFileURL.path ? h : nil
  }
  /// The service leaves its address beside the designs, for when it isn't the usual one.
  private func find() async -> (URL, Health)? {
    var to = [Place.local]
    if let s = try? String(contentsOf: Place.home.appending(path: "address"), encoding: .utf8), let u = URL(string: s.trimmingCharacters(in: .whitespacesAndNewlines)), u.scheme == "http", let h = u.host(), h == "127.0.0.1" || h == "localhost" || h.hasSuffix(".localhost") { to.append(u) }
    for u in to { if let h = await health(u) { return (u, h) } }
    return nil
  }
  private func wait(_ seconds: Double, for up: Bool = true) async -> Bool {
    let end = Date.now.addingTimeInterval(seconds)
    repeat { if (await find() != nil) == up { return true }; try? await Task.sleep(for: .milliseconds(60)) } while Date.now < end
    return false
  }

  func start() async throws {
    if let (u, h) = await find() {
      at = u; others = h.by != "app"
      // This app was replaced by a newer one while its service went on.
      if !others, h.build != Place.build { await stop() } else { if !others, stay { await keep() }; return }
    }
    at = Place.local; others = false
    if stay, await keep() { if await wait(6) { return } }
    try open(); if await wait(10) { return }
    throw Failed(errorDescription: "The reason is at the end of service.log, beside your designs. Another program may be using port \(Place.port).")
  }
  @discardableResult private func keep() async -> Bool { if let why = await Login.keep() { note("macOS doesn't keep Tackboard ready: \(why)"); return false }; return true }
  /// Beside what the service itself says, so there is one place to look.
  private func note(_ s: String) {
    let log = Place.home.appending(path: "service.log"); try? FileManager.default.createDirectory(at: Place.home, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    if !FileManager.default.fileExists(atPath: log.path) { FileManager.default.createFile(atPath: log.path, contents: nil, attributes: [.posixPermissions: 0o600]) }
    if let h = try? FileHandle(forWritingTo: log) { _ = try? h.seekToEnd(); try? h.write(contentsOf: Data("\(Date.now.ISO8601Format()) app: \(s)\n".utf8)); try? h.close() }
  }
  /// Without macOS keeping it, it runs for as long as the app does.
  private func open() throws {
    try FileManager.default.createDirectory(at: Place.home, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let log = Place.home.appending(path: "service.log"); if !FileManager.default.fileExists(atPath: log.path) { FileManager.default.createFile(atPath: log.path, contents: nil, attributes: [.posixPermissions: 0o600]) }
    let p = Process(), out = try FileHandle(forWritingTo: log); try out.seekToEnd()
    p.executableURL = Place.program; p.arguments = ["serve", "--or-leave"]; p.currentDirectoryURL = Place.home; p.standardInput = FileHandle.nullDevice; p.standardOutput = out; p.standardError = out
    p.environment = ProcessInfo.processInfo.environment.merging(Place.env) { $1 }.merging(["TACKBOARD_BY": "app"]) { $1 }
    try p.run(); child = p
  }
  private func stop() async {
    var r = URLRequest(url: at.appending(path: "api/stop")); r.httpMethod = "POST"; r.httpBody = Data("{}".utf8); _ = try? await web.data(for: r); child = nil
    _ = await wait(5, for: false)
  }

  /// Hands it over between macOS and this app. Open pages lose it for a moment and come back by themselves.
  func set(stay want: Bool) async throws {
    guard !others, want != stay || blocked else { return }
    stay = want
    if !want { await Login.drop() }
    await stop(); try await start()
  }
  /// Quitting ends it only when nothing should stay.
  func quit() async { if !others, !(stay && !blocked && Login.kept) { await stop() } }
  func openLoginItems() { SMAppService.openSystemSettingsLoginItems() }

  func post(_ path: String, _ body: [String: Any]) async -> [String: Any]? {
    var r = URLRequest(url: at.appending(path: path)); r.httpMethod = "POST"; r.httpBody = try? JSONSerialization.data(withJSONObject: body)
    guard let (d, _) = try? await web.data(for: r) else { return nil }
    return try? JSONSerialization.jsonObject(with: d) as? [String: Any]
  }
  /// A line for each thing that changes. It ends when the service does.
  func changes() async throws -> AsyncLineSequence<URLSession.AsyncBytes> {
    var r = URLRequest(url: at.appending(path: "events")); r.timeoutInterval = 60; return try await web.bytes(for: r).0.lines
  }
}
