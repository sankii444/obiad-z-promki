import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        AppViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Tło aplikacji od pierwszej klatki, także w trybie ciemnym (bez białego błysku przed wczytaniem strony).
final class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        let color = UIColor(named: "Tlo")
        view.backgroundColor = color
        webView?.isOpaque = false
        webView?.backgroundColor = color
        webView?.scrollView.backgroundColor = color
    }
}
