// The key that new versions are signed with. The app has the public half and takes nothing that the private half didn't sign.
//   swift mac/key.swift new                prints a new private key: send it straight to where you keep secrets
//   swift mac/key.swift public <private    prints the public half of the key it reads, for mac/update-key.pub
import CryptoKit
import Foundation

func fail(_ s: String) -> Never { FileHandle.standardError.write(Data("\(s)\n".utf8)); exit(1) }
switch CommandLine.arguments.dropFirst().first {
case "new": print(Curve25519.Signing.PrivateKey().rawRepresentation.base64EncodedString())
case "public":
  guard let line = readLine(), let d = Data(base64Encoded: line), let k = try? Curve25519.Signing.PrivateKey(rawRepresentation: d) else { fail("That isn't a key made by this program.") }
  print(k.publicKey.rawRepresentation.base64EncodedString())
default: fail("Say new or public.")
}
