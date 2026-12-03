// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "JyHttpPlugin",
    platforms: [.iOS(.v13)],
    products: [
        .library(name: "JyHttpPlugin", targets: ["JyHttpPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "9.0.0")
    ],
    targets: [
        .target(
            name: "JyHttpPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm")
            ]
        )
    ]
)
