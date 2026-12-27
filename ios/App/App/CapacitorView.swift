import SwiftUI
import UIKit
import Capacitor

/**
 * Custom CAPBridgeViewController that zeroes horizontal `safeAreaInsets` on WKWebView
 * in landscape orientation so cross-origin iframes (like YouTube's embed player, which
 * lacks `viewport-fit=cover`) never receive a Dynamic Island / notch horizontal offset.
 *
 * The true window horizontal safe-area insets are forwarded to CSS as `--native-safe-left`
 * and `--native-safe-right` so Somatra's HUD controls still clear the Dynamic Island.
 */
public final class SomatraBridgeViewController: CAPBridgeViewController {
    private var lastAppliedNativeLeft: CGFloat = -1
    private var lastAppliedNativeRight: CGFloat = -1

    public override func viewDidLoad() {
        super.viewDidLoad()
        viewRespectsSystemMinimumLayoutMargins = false
        webView?.insetsLayoutMarginsFromSafeArea = false
        webView?.scrollView.insetsLayoutMarginsFromSafeArea = false
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
    }

    public override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        syncLandscapeSafeAreaNeutralization()
    }

    public override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        syncLandscapeSafeAreaNeutralization()
        if let scrollView = webView?.scrollView {
            if scrollView.contentInset != .zero {
                scrollView.contentInset = .zero
            }
            if scrollView.scrollIndicatorInsets != .zero {
                scrollView.scrollIndicatorInsets = .zero
            }
            if scrollView.contentOffset != .zero {
                scrollView.contentOffset = .zero
            }
        }
    }

    public override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        syncLandscapeSafeAreaNeutralization()
    }

    public override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in
            self?.syncLandscapeSafeAreaNeutralization()
        }
    }

    private func syncLandscapeSafeAreaNeutralization() {
        guard let windowInsets = view.window?.safeAreaInsets else { return }
        let isLandscape = view.bounds.width > view.bounds.height

        let targetAdditional: UIEdgeInsets
        let exposedLeft: CGFloat
        let exposedRight: CGFloat

        if isLandscape {
            // Cancel UIKit's horizontal safeAreaInsets on WKWebView so YouTube's iframe
            // never shifts away from the Dynamic Island in landscape.
            targetAdditional = UIEdgeInsets(
                top: 0,
                left: -windowInsets.left,
                bottom: 0,
                right: -windowInsets.right
            )
            exposedLeft = windowInsets.left
            exposedRight = windowInsets.right
        } else {
            targetAdditional = .zero
            exposedLeft = 0
            exposedRight = 0
        }

        if additionalSafeAreaInsets != targetAdditional {
            additionalSafeAreaInsets = targetAdditional
        }

        if exposedLeft != lastAppliedNativeLeft || exposedRight != lastAppliedNativeRight {
            lastAppliedNativeLeft = exposedLeft
            lastAppliedNativeRight = exposedRight
            let js = """
            (function(){
              var r = document.documentElement;
              if (!r) return;
              r.style.setProperty('--native-safe-left', '\(Int(round(exposedLeft)))px');
              r.style.setProperty('--native-safe-right', '\(Int(round(exposedRight)))px');
            })();
            """
            webView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        SomatraBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
