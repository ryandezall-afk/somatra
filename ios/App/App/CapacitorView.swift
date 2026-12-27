import SwiftUI
import UIKit
import WebKit
import Capacitor

/**
 * WKWebView subclass that strips horizontal `safeAreaInsets` (Dynamic Island / notch)
 * in landscape orientation.
 *
 * UIKit clamps/ignores negative `additionalSafeAreaInsets`, so overriding `safeAreaInsets`
 * directly on WKWebView is the only way to stop WebKit from propagating a 59pt Dynamic Island
 * offset into cross-origin child iframes (like YouTube's `youtube-nocookie.com/embed` player,
 * which lacks `viewport-fit=cover`).
 */
final class SomatraWKWebView: WKWebView {
    override var safeAreaInsets: UIEdgeInsets {
        let raw = super.safeAreaInsets
        if bounds.width > bounds.height {
            return UIEdgeInsets(top: raw.top, left: 0, bottom: raw.bottom, right: 0)
        }
        return raw
    }
}

/**
 * Custom CAPBridgeViewController hosting `SomatraWKWebView`.
 * Forwards the real window horizontal safe-area insets to CSS as `--native-safe-left`
 * and `--native-safe-right` so Somatra's HUD controls still clear the Dynamic Island
 * while the YouTube video renders dead-center with zero horizontal offset.
 */
public final class SomatraBridgeViewController: CAPBridgeViewController {
    private var lastAppliedNativeLeft: CGFloat = -1
    private var lastAppliedNativeRight: CGFloat = -1

    public override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        return SomatraWKWebView(frame: frame, configuration: configuration)
    }

    public override func viewDidLoad() {
        super.viewDidLoad()
        viewRespectsSystemMinimumLayoutMargins = false
        webView?.insetsLayoutMarginsFromSafeArea = false
        webView?.scrollView.insetsLayoutMarginsFromSafeArea = false
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
    }

    public override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        syncNativeSafeAreaCssVars(force: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
            self?.syncNativeSafeAreaCssVars(force: true)
        }
    }

    public override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        syncNativeSafeAreaCssVars(force: false)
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
        syncNativeSafeAreaCssVars(force: false)
    }

    public override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in
            self?.syncNativeSafeAreaCssVars(force: true)
        }
    }

    private func syncNativeSafeAreaCssVars(force: Bool) {
        guard let windowInsets = view.window?.safeAreaInsets else { return }
        let isLandscape = view.bounds.width > view.bounds.height
        let exposedLeft: CGFloat = isLandscape ? windowInsets.left : 0
        let exposedRight: CGFloat = isLandscape ? windowInsets.right : 0

        if !force && exposedLeft == lastAppliedNativeLeft && exposedRight == lastAppliedNativeRight {
            return
        }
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

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        SomatraBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
