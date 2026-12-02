import UIKit

/// Switching 라이트 · 다크 · 시스템 (web applyThemePref): the old look crossfades into the new one over
/// --dur-mid with --ease, like the web's View Transition on the root. With Reduce Motion it swaps at once.
@MainActor
enum ThemeSwitch {
    static func apply(_ pref: ThemePref) {
        let key = "obelisk-theme"
        guard AppGroup.defaults.string(forKey: key) != pref.rawValue else { return }
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        let window = windows.first(where: \.isKeyWindow) ?? windows.first
        guard !UIAccessibility.isReduceMotionEnabled, let window, let old = window.snapshotView(afterScreenUpdates: false) else {
            AppGroup.defaults.set(pref.rawValue, forKey: key)
            return
        }
        old.frame = window.bounds
        old.isUserInteractionEnabled = false
        window.addSubview(old)
        AppGroup.defaults.set(pref.rawValue, forKey: key)
        // The new theme renders under the picture of the old one, which then fades away.
        let fade = UIViewPropertyAnimator(
            duration: ObMotion.Dur.mid,
            timingParameters: UICubicTimingParameters(controlPoint1: CGPoint(x: 0.2, y: 0), controlPoint2: CGPoint(x: 0, y: 1))
        )
        fade.addAnimations { old.alpha = 0 }
        fade.addCompletion { _ in old.removeFromSuperview() }
        DispatchQueue.main.async { fade.startAnimation() }
    }
}
