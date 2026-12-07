// swift-tools-version:5.9
import PackageDescription

// Pure logic of the Apple Watch app: the wire format shared with the phone,
// how pending sets overlay the last pack, what the next set is, when rest
// starts. No UI, no WatchConnectivity — so it builds and tests on macOS with
// `swift test --package-path ios/WatchCore` (CI does this on every push).
let package = Package(
    name: "WatchCore",
    platforms: [.watchOS(.v10), .iOS(.v15), .macOS(.v13)],
    products: [
        .library(name: "WatchCore", targets: ["WatchCore"])
    ],
    targets: [
        .target(name: "WatchCore"),
        .testTarget(name: "WatchCoreTests", dependencies: ["WatchCore"])
    ]
)
