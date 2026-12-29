import Foundation

/// macOS starts the service when you log in and keeps it running. The app writes the file that says so, and takes it away again.
///
/// SMAppService is the newer way, but it holds on to the exact program that was registered. For a copy that is signed for one Mac only, each new build is another program, and macOS then refuses to run it.
enum Login {
  static let file = FileManager.default.homeDirectoryForCurrentUser.appending(path: "Library/LaunchAgents/\(Place.agent).plist")
  private static let domain = "gui/\(getuid())", name = "\(domain)/\(Place.agent)"
  static var kept: Bool { FileManager.default.fileExists(atPath: file.path) }

  private static var wanted: [String: Any] { [
    "Label": Place.agent, "ProgramArguments": [Place.program.path, "serve", "--or-leave"], "AssociatedBundleIdentifiers": [Bundle.main.bundleIdentifier ?? ""],
    "EnvironmentVariables": Place.env.merging(["TACKBOARD_BY": "app"]) { $1 }, "StandardErrorPath": Place.home.appending(path: "service.log").path,
    // Again after a crash, but not when it left by itself: another Tackboard runs already, or somebody stopped it.
    "RunAtLoad": true, "KeepAlive": ["SuccessfulExit": false], "ProcessType": "Interactive"] }

  /// Answers with what went wrong, if anything did.
  static func keep() async -> String? {
    // Opened straight from a download, macOS runs a copy of the app from a place that is gone the next time.
    if Place.program.path.contains("/AppTranslocation/") { return "Move Tackboard to the Applications folder first." }
    let same = (NSDictionary(contentsOf: file) as? [String: Any]).map { NSDictionary(dictionary: $0).isEqual(to: wanted) } ?? false
    if same, await launchctl("kickstart", name) == 0 { return nil }
    _ = await launchctl("bootout", name)
    do {
      for d in [file.deletingLastPathComponent(), Place.home] { try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true) }
      try PropertyListSerialization.data(fromPropertyList: wanted, format: .xml, options: 0).write(to: file, options: .atomic)
    } catch { return error.localizedDescription }
    // The one that just left can take a moment to be gone.
    var code: Int32 = 0
    for _ in 0..<20 { code = await launchctl("bootstrap", domain, file.path); if code == 0 { return nil }; try? await Task.sleep(for: .milliseconds(100)) }
    return "launchctl bootstrap answered \(code)."
  }
  static func drop() async { _ = await launchctl("bootout", name); try? FileManager.default.removeItem(at: file) }

  private static func launchctl(_ a: String...) async -> Int32 {
    await withCheckedContinuation { done in
      let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/launchctl"); p.arguments = a; p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
      p.terminationHandler = { done.resume(returning: $0.terminationStatus) }
      do { try p.run() } catch { p.terminationHandler = nil; done.resume(returning: -1) }
    }
  }
}
