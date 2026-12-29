import Foundation

/// Where this copy of the app keeps its designs and where its service listens. A practice copy has its own, so it never touches yours: see build.sh.
enum Place {
  private static var info: [String: Any] { Bundle.main.infoDictionary ?? [:] }
  /// What the service is started with. The practice copy also sends the agents' settings somewhere else.
  static let env = info["TackboardEnvironment"] as? [String: String] ?? [:]
  static let home = env["TACKBOARD_HOME"].map { URL(fileURLWithPath: $0) } ?? FileManager.default.homeDirectoryForCurrentUser.appending(path: "Library/Application Support/Tackboard")
  static let port = env["TACKBOARD_PORT"].flatMap(Int.init) ?? 4519
  static let local = URL(string: "http://127.0.0.1:\(port)")!
  static let agent = info["TackboardAgent"] as? String ?? "dev.abyssinia.tackboard"
  static let scheme = info["TackboardScheme"] as? String ?? "tackboard"
  static let build = info["TackboardBuild"] as? String ?? ""
  static let program = Bundle.main.bundleURL.appending(path: "Contents/Helpers/tackboard")
}
