import UIKit

/// Dissolve (web noon-ui lib/dissolve.ts): what is on screen inside a rect breaks into dust that drifts off,
/// left to right, then its slot folds shut. Obelisk's one flourish, for a permanent delete in 휴지통.
///
///   1. paint   the window's pixels inside each rect, read before anything moves;
///   2. sample  every 2pt with ink in it (anything that isn't the page's own black or white) is a particle;
///   3. drift   particles let go in a sweep from the left edge, rising and spreading as they fade, on one
///              overlay above the app; ahead of the sweep the row's own picture still shows;
///   4. fold    `run` returns once most of the dust has let go: remove the rows then, with ObMotion.mid.
///
/// Rects off screen skip the dust. With Reduce Motion the caller's rows just fade (`hide`) before the fold.
@MainActor
enum Dissolve {
    /// - Parameters:
    ///   - rects: the rows, in window (SwiftUI `.global`) coordinates.
    ///   - hide: called with each rect's index when its dust takes over: hide that row (no animation).
    static func run(_ rects: [CGRect], duration: Double = 0.9, stagger: Double = 0.045, hide: @escaping (Int) -> Void) async {
        guard !rects.isEmpty else { return }
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        guard let window = windows.first(where: \.isKeyWindow) ?? windows.first else {
            rects.indices.forEach(hide)
            return
        }
        if UIAccessibility.isReduceMotionEnabled {
            rects.indices.forEach(hide)
            try? await Task.sleep(for: .seconds(ObMotion.Dur.fast))
            return
        }

        // Read every picture first, while all of them are still on screen.
        let dark = window.traitCollection.userInterfaceStyle == .dark
        let sets = rects.map { DustField.sample(window: window, rect: $0, dark: dark, duration: duration) }
        let field = DustField.shared(in: window)
        let t0 = CACurrentMediaTime()
        let spread = min(stagger * Double(rects.count - 1), duration * 0.5)
        let gap = rects.count > 1 ? spread / Double(rects.count - 1) : 0

        for i in rects.indices {
            if i > 0, gap > 0 { try? await Task.sleep(for: .seconds(gap)) }
            if let set = sets[i] { field.launch(set, at: t0 + Double(i) * gap) }
            hide(i)
        }
        // Fold once most of the dust has let go.
        try? await Task.sleep(for: .seconds(duration * 0.45))
    }
}

/// One overlay view over the window that draws every dissolve in flight (web: one canvas for the page).
@MainActor
private final class DustField: UIView {
    struct Particle {
        var x: CGFloat
        var y: CGFloat
        var size: CGFloat
        var r: CGFloat
        var g: CGFloat
        var b: CGFloat
        var alpha: CGFloat
        /// seconds after the start when it lets go
        var delay: Double
        /// seconds it takes to fade out once moving
        var life: Double
        /// pt travelled over its life
        var dx: CGFloat
        var dy: CGFloat
        /// sideways flutter
        var wobble: CGFloat
        var phase: CGFloat
    }

    /// One rect's dust and its picture.
    struct Dust {
        var particles: [Particle]
        var picture: UIImage
        var rect: CGRect
        /// The sweep crosses the rect, left edge to right, in this many seconds.
        var sweep: Double
    }

    private struct Batch {
        var start: CFTimeInterval
        var set: Dust
        var end: CFTimeInterval
    }

    private static weak var current: DustField?
    private static let maxParticles = 7000

    private var batches: [Batch] = []
    private var link: CADisplayLink?

    static func shared(in window: UIWindow) -> DustField {
        if let f = current, f.window === window {
            window.bringSubviewToFront(f)
            return f
        }
        let f = DustField(frame: window.bounds)
        f.isOpaque = false
        f.backgroundColor = .clear
        f.isUserInteractionEnabled = false
        f.accessibilityElementsHidden = true
        f.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(f)
        current = f
        return f
    }

    /// The window's pixels in `rect`, sampled into particles (nil when nothing of it is on screen).
    static func sample(window: UIWindow, rect: CGRect, dark: Bool, duration: Double) -> Dust? {
        let vis = rect.intersection(window.bounds)
        guard !vis.isNull, vis.width >= 1, vis.height >= 1 else { return nil }

        let format = UIGraphicsImageRendererFormat()
        format.scale = window.traitCollection.displayScale
        format.opaque = true
        let picture = UIGraphicsImageRenderer(size: vis.size, format: format).image { _ in
            window.drawHierarchy(in: CGRect(origin: CGPoint(x: -vis.minX, y: -vis.minY), size: window.bounds.size), afterScreenUpdates: false)
        }
        guard let cg = picture.cgImage else { return nil }

        // Read it back as RGBA bytes, one pixel per point (the particles are 2pt and up anyway).
        let w = Int(vis.width.rounded(.up)), h = Int(vis.height.rounded(.up))
        var bytes = [UInt8](repeating: 0, count: w * h * 4)
        let drawn: Bool = bytes.withUnsafeMutableBytes { buf in
            guard let ctx = CGContext(
                data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return false }
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        guard drawn else { return nil }

        // Ink: anything that differs from the page's own base (pure black or white) by more than a hairline.
        let base: Int = dark ? 0 : 255
        func inked(_ x: Int, _ y: Int) -> Bool {
            let k = (y * w + x) * 4
            return max(abs(Int(bytes[k]) - base), abs(Int(bytes[k + 1]) - base), abs(Int(bytes[k + 2]) - base)) > 40
        }

        // 2pt per particle; coarser when the rect is large.
        var cell = 2
        func count() -> Int {
            var n = 0
            for y in stride(from: 0, to: h, by: cell) { for x in stride(from: 0, to: w, by: cell) where inked(x, y) { n += 1 } }
            return n
        }
        while count() > maxParticles, cell < 8 { cell += 1 }

        let sweep = duration * 0.42
        var out: [Particle] = []
        for y in stride(from: 0, to: h, by: cell) {
            for x in stride(from: 0, to: w, by: cell) where inked(x, y) {
                let k = (y * w + x) * 4
                let px = vis.minX + CGFloat(x)
                let along = Double((px - rect.minX) / max(1, rect.width))
                out.append(Particle(
                    x: px,
                    y: vis.minY + CGFloat(y),
                    size: CGFloat(cell),
                    r: CGFloat(bytes[k]) / 255, g: CGFloat(bytes[k + 1]) / 255, b: CGFloat(bytes[k + 2]) / 255,
                    alpha: 1,
                    delay: along * sweep + Double.random(in: 0 ..< 1) * duration * 0.06,
                    life: duration * (0.38 + Double.random(in: 0 ..< 1) * 0.24),
                    // up and away, leaning right, some scatter
                    dx: (CGFloat.random(in: 0 ..< 1) * 1.6 - 0.35) * 46,
                    dy: -(14 + CGFloat.random(in: 0 ..< 1) * 52),
                    wobble: 2 + CGFloat.random(in: 0 ..< 1) * 5,
                    phase: CGFloat.random(in: 0 ..< 1) * .pi * 2
                ))
            }
        }
        return Dust(particles: out, picture: picture, rect: vis, sweep: sweep)
    }

    func launch(_ set: Dust, at start: CFTimeInterval) {
        var last = set.sweep
        for p in set.particles { last = max(last, p.delay + p.life) }
        batches.append(Batch(start: start, set: set, end: start + last + 0.032))
        // The picture is on screen before the row hides.
        setNeedsDisplay()
        if link == nil {
            let l = CADisplayLink(target: self, selector: #selector(tick))
            l.add(to: .main, forMode: .common)
            link = l
        }
    }

    @objc private func tick() {
        let now = CACurrentMediaTime()
        batches.removeAll { now >= $0.end }
        if batches.isEmpty {
            link?.invalidate()
            link = nil
            removeFromSuperview()
            return
        }
        setNeedsDisplay()
    }

    override func draw(_ dirty: CGRect) {
        guard let ctx = UIGraphicsGetCurrentContext() else { return }
        let now = CACurrentMediaTime()
        for b in batches {
            let t = now - b.start
            let s = b.set
            // Ahead of the sweep the row is still whole: draw its own crisp picture there.
            let front = s.rect.minX + CGFloat(max(0, t) / s.sweep) * s.rect.width
            let from = max(s.rect.minX, front)
            if from < s.rect.maxX {
                ctx.saveGState()
                ctx.clip(to: CGRect(x: from, y: s.rect.minY, width: s.rect.maxX - from, height: s.rect.height))
                s.picture.draw(in: s.rect)
                ctx.restoreGState()
            }
            for p in s.particles {
                let u = (t - p.delay) / p.life
                if u >= 1 { continue }
                if u <= 0 {
                    // not let go yet: the picture covers it, unless the sweep already passed (its jitter)
                    if p.x >= front { continue }
                    ctx.setFillColor(red: p.r, green: p.g, blue: p.b, alpha: p.alpha)
                    ctx.fill(CGRect(x: p.x, y: p.y, width: p.size, height: p.size))
                    continue
                }
                let uu = CGFloat(u)
                let go = 1 - (1 - uu) * (1 - uu)  // ease-out
                let x = p.x + p.dx * go + sin(p.phase + uu * 6) * p.wobble * uu
                let y = p.y + p.dy * go
                let size = p.size * (1 - uu * 0.55)
                ctx.setFillColor(red: p.r, green: p.g, blue: p.b, alpha: p.alpha * (1 - uu) * (1 - uu * 0.4))
                ctx.fill(CGRect(x: x, y: y, width: size, height: size))
            }
        }
    }
}
