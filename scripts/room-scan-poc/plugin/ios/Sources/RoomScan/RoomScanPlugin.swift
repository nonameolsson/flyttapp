import AVFoundation
import Capacitor
import RoomPlan
import UIKit

/// What the web page can ask for: whether this phone can scan, and one scan.
/// `npx cap sync` finds the class by its @objc name.
@objc(RoomScanPlugin)
public class RoomScanPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RoomScanPlugin"
    public let jsName = "RoomScan"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise)
    ]

    @objc func isSupported(_ call: CAPPluginCall) {
        call.resolve(["supported": RoomCaptureSession.isSupported])
    }

    @objc func scan(_ call: CAPPluginCall) {
        guard RoomCaptureSession.isSupported else {
            call.reject("This phone has no LiDAR scanner", "unsupported")
            return
        }
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async {
                guard granted else {
                    call.reject("The camera is not allowed", "no_camera")
                    return
                }
                self.openScanner(for: call)
            }
        }
    }

    @MainActor private func openScanner(for call: CAPPluginCall) {
        guard let page = bridge?.viewController, page.presentedViewController == nil else {
            call.reject("The scanner could not be opened", "busy")
            return
        }
        let scanner = ScanViewController()
        scanner.modalPresentationStyle = .fullScreen
        scanner.onFinish = { outcome in
            page.dismiss(animated: true) {
                switch outcome {
                case .room(let room):
                    call.resolve(RoomJSON.from(room))
                case .cancelled:
                    call.reject("Cancelled", "cancelled")
                case .failed(let error):
                    call.reject(error.localizedDescription, "failed", error)
                }
            }
        }
        page.present(scanner, animated: true)
    }
}
