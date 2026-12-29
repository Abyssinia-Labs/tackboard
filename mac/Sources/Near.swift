import dnssd
import Foundation
import Network

/// Other Macs with Tackboard on the same network. Each announces a name and a random number and nothing else, and no port is opened for it: the two meet at the relay.
/// macOS asks the person once whether Tackboard may look, so this starts when they want to connect a Mac, and from then on with the app.
@MainActor final class Near {
  private let service: Service, asked: () -> Void
  private var browser: NWBrowser?, said: DNSServiceRef?, name = "", text = Data(), seen: [[String: String]] = [], blocked = false, was = false, soon: Task<Void, Never>?, beat: Task<Void, Never>?
  private static let type = Bundle.main.object(forInfoDictionaryKey: "TackboardNear") as? String ?? "_tackboard._tcp"
  var on: Bool { UserDefaults.standard.bool(forKey: "near") }

  /// `asked` is called when another Mac wants to connect to this one.
  init(_ service: Service, asked: @escaping () -> Void) { self.service = service; self.asked = asked }
  func start() {
    UserDefaults.standard.set(true, forKey: "near"); guard browser == nil else { return check() }
    let b = NWBrowser(for: .bonjourWithTXTRecord(type: Self.type, domain: nil), using: .tcp); browser = b
    b.stateUpdateHandler = { [weak self] s in MainActor.assumeIsolated { self?.state(s) } }
    b.browseResultsChangedHandler = { [weak self] all, _ in let found = all.compactMap(Self.read); MainActor.assumeIsolated { self?.seen = found; self?.check() } }
    b.start(queue: .main)
    beat = Task { [weak self] in while !Task.isCancelled { self?.check(); try? await Task.sleep(for: .seconds(15)) } }
  }
  private func state(_ s: NWBrowser.State) {
    switch s {
    case .ready: blocked = false
    case .waiting(let e): if case .dns(let code) = e, code == DNSServiceErrorType(kDNSServiceErr_PolicyDenied) { blocked = true }
    case .failed: browser?.cancel(); browser = nil; beat?.cancel(); seen = []; Task { try? await Task.sleep(for: .seconds(5)); start() }
    default: return
    }
    check()
  }
  nonisolated private static func read(_ r: NWBrowser.Result) -> [String: String]? {
    guard case .bonjour(let t) = r.metadata, let id = t["id"], let name = t["name"] else { return nil }
    return ["id": id, "name": name].merging(t["to"].map { ["to": $0] } ?? [:]) { $1 }
  }
  /// Tells the service what is there, and announces what it answers. Several things that happen together are one.
  func check() {
    guard browser != nil, soon == nil else { return }
    soon = Task { try? await Task.sleep(for: .milliseconds(150)); soon = nil; await tell() }
  }
  private func tell() async {
    guard let r = await service.post("api/near", ["seen": seen, "blocked": blocked]), let id = r["id"] as? String, let name = r["name"] as? String else { return }
    announce(id, ["id": id, "name": name].merging((r["to"] as? String).map { ["to": $0] } ?? [:]) { $1 })
    let now = r["asked"] as? Bool ?? false; if now, !was { asked() }; was = now
  }
  private func announce(_ id: String, _ all: [String: String]) {
    let t = all.sorted { $0.key < $1.key }.reduce(into: Data()) { d, x in let b = Data("\(x.key)=\(x.value)".utf8).prefix(255); d.append(UInt8(b.count)); d.append(b) }
    guard id != name || t != text else { return }
    if id == name, let said { text = t; _ = t.withUnsafeBytes { DNSServiceUpdateRecord(said, nil, 0, UInt16(t.count), $0.baseAddress, 0) }; return }
    if let said { DNSServiceRefDeallocate(said) }; said = nil; var new: DNSServiceRef?
    // Nothing listens at this port. Bonjour only wants a number there.
    let e = t.withUnsafeBytes { DNSServiceRegister(&new, 0, 0, id, Self.type, nil, nil, UInt16(9).bigEndian, UInt16(t.count), $0.baseAddress, nil, nil) }
    if e == kDNSServiceErr_NoError { said = new; name = id; text = t }
  }
}
