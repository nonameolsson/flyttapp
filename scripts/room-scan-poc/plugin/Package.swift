// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "RoomScan",
    platforms: [.iOS(.v17)],
    products: [.library(name: "RoomScan", targets: ["RoomScan"])],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.7.2")
    ],
    targets: [
        .target(
            name: "RoomScan",
            dependencies: [.product(name: "Capacitor", package: "capacitor-swift-pm")],
            path: "ios/Sources/RoomScan"
        )
    ]
)
