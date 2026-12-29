import AppKit
import Sparkle

/// New versions of the app. Sparkle looks for one once a day, says what it found, and puts it in place when you agree. It takes only what was signed with Tackboard's own key.
///
/// Only a released copy does this. One you made yourself has no address to look at, or it would be replaced by one you didn't make.
@MainActor final class Updates {
  private let sparkle = Bundle.main.object(forInfoDictionaryKey: "SUFeedURL") == nil ? nil : SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil)
  /// Nothing when this copy doesn't look at all.
  var on: Bool? { sparkle?.updater.automaticallyChecksForUpdates }
  func set(on want: Bool) { sparkle?.updater.automaticallyChecksForUpdates = want }
  func check() { NSApp.activate(); sparkle?.checkForUpdates(nil) }
}
