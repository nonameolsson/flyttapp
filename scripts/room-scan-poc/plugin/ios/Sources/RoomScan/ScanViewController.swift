import RoomPlan
import UIKit

enum ScanOutcome {
    case room(CapturedRoom)
    case cancelled
    case failed(Error)
}

/// Apple's own scanning view with two buttons. "Klar" ends the scan, Apple's view
/// then shows the room as a small model, and "Använd" hands it to the page.
final class ScanViewController: UIViewController, RoomCaptureViewDelegate {
    var onFinish: ((ScanOutcome) -> Void)?

    private var captureView: RoomCaptureView!
    private var room: CapturedRoom?
    private let cancelButton = UIButton(configuration: .gray())
    private let doneButton = UIButton(configuration: .filled())

    override func viewDidLoad() {
        super.viewDidLoad()
        captureView = RoomCaptureView(frame: view.bounds)
        captureView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        captureView.delegate = self
        view.addSubview(captureView)

        cancelButton.configuration?.title = "Avbryt"
        cancelButton.addTarget(self, action: #selector(cancel), for: .touchUpInside)
        doneButton.configuration?.title = "Klar"
        doneButton.addTarget(self, action: #selector(done), for: .touchUpInside)

        let bar = UIStackView(arrangedSubviews: [cancelButton, UIView(), doneButton])
        bar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
            bar.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            bar.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
            bar.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        UIApplication.shared.isIdleTimerDisabled = true
        captureView.captureSession.run(configuration: RoomCaptureSession.Configuration())
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = false
    }

    @objc private func cancel() {
        captureView.captureSession.stop()
        finish(.cancelled)
    }

    /// The first tap ends the scan, the second one uses the room.
    @objc private func done() {
        if let room {
            finish(.room(room))
            return
        }
        doneButton.isEnabled = false
        doneButton.configuration?.showsActivityIndicator = true
        captureView.captureSession.stop()
    }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
        true
    }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        if let error {
            finish(.failed(error))
            return
        }
        room = processedResult
        doneButton.configuration?.showsActivityIndicator = false
        doneButton.configuration?.title = "Använd"
        doneButton.isEnabled = true
    }

    /// Answers once: a cancelled scan can still be reported by the delegate afterwards.
    private func finish(_ outcome: ScanOutcome) {
        let answer = onFinish
        onFinish = nil
        answer?(outcome)
    }
}
