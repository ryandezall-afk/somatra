import SwiftUI
import UIKit
import WebKit
import Capacitor

/**
 * WKWebView subclass that strips horizontal `safeAreaInsets` (Dynamic Island / notch)
 * in landscape orientation so cross-origin iframes (like YouTube's embed player) never
 * receive a Dynamic Island horizontal offset.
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
 *
 * SwiftUI's `UIViewControllerRepresentable` inside `WindowGroup` can inset the hosted
 * controller's frame by ~59pt on the Dynamic Island side in landscape even with
 * `.ignoresSafeArea()`. Pinning `view.frame` to `window.bounds` (converted into
 * `superview` coordinates) forces the WKWebView edge-to-edge `(0, 0, fullWidth, fullHeight)`
 * across every orientation while forwarding the real horizontal safe-area insets to CSS
 * as `--native-safe-left` and `--native-safe-right` for Somatra's HUD controls.
 */
public final class SomatraBridgeViewController: CAPBridgeViewController {
    private var lastAppliedNativeLeft: CGFloat = -1
    private var lastAppliedNativeRight: CGFloat = -1
    private var isKeyboardVisible = false
    private var keyboardObservers: [NSObjectProtocol] = []

    deinit {
        for observer in keyboardObservers {
            NotificationCenter.default.removeObserver(observer)
        }
        keyboardObservers.removeAll()
    }

    public override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        return SomatraWKWebView(frame: frame, configuration: configuration)
    }

    public override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(SomatraWatchPlugin())
    }

    public override func viewDidLoad() {
        super.viewDidLoad()
        viewRespectsSystemMinimumLayoutMargins = false
        webView?.insetsLayoutMarginsFromSafeArea = false
        webView?.scrollView.insetsLayoutMarginsFromSafeArea = false
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
        registerKeyboardObservers()
    }

    private func registerKeyboardObservers() {
        let center = NotificationCenter.default
        let showObserver = center.addObserver(
            forName: UIResponder.keyboardWillShowNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let self else { return }
            let kbFrame = (notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
            let kbHeight = kbFrame.map { max(0, Int(round($0.height))) } ?? 320
            self.isKeyboardVisible = kbHeight > 0
            self.syncKeyboardCssState(heightPx: kbHeight)
        }

        let hideObserver = center.addObserver(
            forName: UIResponder.keyboardWillHideNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            self.isKeyboardVisible = false
            self.syncKeyboardCssState(heightPx: 0)
        }

        keyboardObservers = [showObserver, hideObserver]
    }

    private func syncKeyboardCssState(heightPx: Int) {
        let openAction = heightPx > 0
            ? "if (document.body) document.body.classList.add('keyboard-open');"
            : "if (document.body) document.body.classList.remove('keyboard-open');"
        let js = """
        (function(){
          var r = document.documentElement;
          if (r) r.style.setProperty('--keyboard-height', '\(heightPx)px');
          \(openAction)
        })();
        """
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    public override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if !isKeyboardVisible {
            pinWebViewToFullWindowBounds()
        }
        syncNativeSafeAreaCssVars(force: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
            guard let self else { return }
            if !self.isKeyboardVisible {
                self.pinWebViewToFullWindowBounds()
            }
            self.syncNativeSafeAreaCssVars(force: true)
        }
    }

    public override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if !isKeyboardVisible {
            pinWebViewToFullWindowBounds()
        }
        syncNativeSafeAreaCssVars(force: false)
        if !isKeyboardVisible, let scrollView = webView?.scrollView {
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
        if !isKeyboardVisible {
            pinWebViewToFullWindowBounds()
        }
        syncNativeSafeAreaCssVars(force: false)
    }

    public override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: { [weak self] _ in
            self?.pinWebViewToFullWindowBounds()
        }) { [weak self] _ in
            self?.pinWebViewToFullWindowBounds()
            self?.syncNativeSafeAreaCssVars(force: true)
        }
    }

    private func pinWebViewToFullWindowBounds() {
        guard let window = view.window, let superview = view.superview else { return }
        // Walk up any SwiftUI hosting wrappers so none clip our edge-to-edge frame
        var ancestor: UIView? = superview
        while let current = ancestor, current !== window {
            if current.clipsToBounds {
                current.clipsToBounds = false
            }
            ancestor = current.superview
        }

        let targetFrame = superview.convert(window.bounds, from: window)
        if !view.frame.equalTo(targetFrame) {
            view.frame = targetFrame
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

        if let w = view.window, let wv = webView {
            CAPLog.print("[SomatraLayout] win=\(w.bounds) view=\(view.frame) offset=\(wv.scrollView.contentOffset) wvSafe=\(wv.safeAreaInsets) winSafe=\(w.safeAreaInsets)")
        }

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
