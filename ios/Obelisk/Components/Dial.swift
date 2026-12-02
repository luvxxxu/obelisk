import SwiftUI

/// A rotary knob with detents (noon-ui Dial, packages/ui/src/components/Dial): same geometry, same
/// motion. Drag around it or tap a tick; every position is a detent, the knob never rests between two.
/// The value arc and the indicator follow at `ObMotion.standard` (--dur, --ease); the readout changes
/// at once (no count-up). One selection haptic per detent.
///
///     ObDial(value: k, max: ladder.count - 1, onChange: { k = $0 }, ticks: ladder.map { $0.probability >= 0.85 },
///            mark: enough, label: "뺄 작업 수", valueText: { "\($0)단계" }) {
///         Text("86%")
///     }
struct ObDial<Readout: View>: View {
    /// Current position, 0…max.
    var value: Int
    /// Last position. 0 = nothing to turn to (one tick, the knob stays put).
    var max: Int
    var onChange: (Int) -> Void
    /// One per position: true = ink (reached), false = faint grey.
    var ticks: [Bool] = []
    /// A position to stress with a longer tick (the first that reaches the target).
    var mark: Int?
    /// Diameter (web default 148).
    var size: CGFloat = 148
    /// What it turns, for VoiceOver ("뺄 작업 수").
    var label: String
    /// Spoken value ("3단계 · 86%").
    var valueText: ((Int) -> String)?
    var disabled = false
    /// Centred over the knob.
    @ViewBuilder var readout: () -> Readout

    /// The position the current drag last set, so the gap at the bottom can stick to the nearer end
    /// before the parent's new value arrives.
    @State private var dragLast: Int?

    /// The arc runs from 7:30 to 4:30, clockwise (degrees clockwise from 12 o'clock).
    private static var sweep: Double { 270 }
    private static var start: Double { -135 }

    private var steps: Int { Swift.max(0, max) }
    private var position: Int { Swift.min(steps, Swift.max(0, value)) }
    private var c: CGFloat { size / 2 }
    private var track: CGFloat { c - 14 }
    private var tickOuter: CGFloat { c - 2 }
    private var tickInner: CGFloat { c - 8 }
    private var knob: CGFloat { track - 9 }

    private func angle(_ k: Int) -> Double {
        steps > 0 ? Self.start + Self.sweep * Double(k) / Double(steps) : Self.start
    }

    var body: some View {
        let v = position
        ZStack {
            // The track and how far it is turned; both start at 7:30.
            Circle()
                .trim(from: 0, to: 0.75)
                .stroke(Ob.border, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                .rotationEffect(.degrees(135))
                .frame(width: track * 2, height: track * 2)
            Circle()
                .trim(from: 0, to: steps > 0 ? 0.75 * Double(v) / Double(steps) : 0)
                .stroke(Ob.text, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                .rotationEffect(.degrees(135))
                .frame(width: track * 2, height: track * 2)
                .animation(ObMotion.standard, value: v)
                // Empty: no round-cap dot at the start (outside the animation, like the web's data-empty).
                .opacity(v == 0 ? 0 : 1)

            ForEach(0 ... steps, id: \.self) { k in
                let long = mark == k
                DialTick(
                    center: c,
                    outer: tickOuter + (long ? 1 : 0),
                    inner: tickInner - (long ? 3 : 0),
                    degrees: angle(k)
                )
                .stroke(ticks.indices.contains(k) && ticks[k] ? Ob.text : Ob.text4, style: StrokeStyle(lineWidth: long ? 2 : 1.5, lineCap: .round))
                .animation(ObMotion.fast, value: ticks.indices.contains(k) && ticks[k])
            }

            Circle()
                .fill(Ob.surface)
                .overlay(Circle().stroke(Ob.borderStrong, lineWidth: 1))
                .frame(width: knob * 2, height: knob * 2)

            DialIndicator(center: c, knob: knob)
                .stroke(Ob.text, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                .rotationEffect(.degrees(angle(v)))
                .animation(ObMotion.standard, value: v)

            VStack(spacing: 2) { readout() }
                .multilineTextAlignment(.center)
                .allowsHitTesting(false)
        }
        .frame(width: size, height: size)
        .contentShape(Circle())
        .gesture(turn)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(valueText?(v) ?? "\(v)")
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: set(v + 1)
            case .decrement: set(v - 1)
            @unknown default: break
            }
        }
    }

    /// Press anywhere (a tick included) jumps there; dragging around the centre snaps to the nearest detent.
    private var turn: some Gesture {
        DragGesture(minimumDistance: 0, coordinateSpace: .local)
            .onChanged { g in
                guard !disabled, steps > 0 else { return }
                let k = detent(at: g.location)
                set(k)
                dragLast = Swift.min(steps, Swift.max(0, k))
            }
            .onEnded { _ in dragLast = nil }
    }

    private func detent(at p: CGPoint) -> Int {
        let dx = Double(p.x - c)
        let dy = Double(p.y - c)
        var deg = atan2(dx, -dy) * 180 / .pi // clockwise from 12 o'clock
        // The gap at the bottom belongs to whichever end the knob is nearer.
        if deg > -Self.start || deg < Self.start {
            let current = dragLast ?? position
            deg = Double(current) > Double(steps) / 2 ? -Self.start : Self.start
        }
        return Int(((deg - Self.start) / Self.sweep * Double(steps)).rounded())
    }

    private func set(_ k: Int) {
        let next = Swift.min(steps, Swift.max(0, k))
        guard !disabled, next != (dragLast ?? position) else { return }
        Haptics.select()
        onChange(next)
    }
}

/// One tick on the ring, from `outer` to `inner` at `degrees` clockwise from 12 o'clock.
private struct DialTick: Shape {
    var center: CGFloat
    var outer: CGFloat
    var inner: CGFloat
    var degrees: Double

    func path(in _: CGRect) -> Path {
        let a = degrees * .pi / 180
        func polar(_ r: CGFloat) -> CGPoint {
            CGPoint(x: center + r * CGFloat(sin(a)), y: center - r * CGFloat(cos(a)))
        }
        var p = Path()
        p.move(to: polar(outer))
        p.addLine(to: polar(inner))
        return p
    }
}

/// The knob's indicator at 12 o'clock (rotated into place): from 6 to 16 inside the knob's edge.
private struct DialIndicator: Shape {
    var center: CGFloat
    var knob: CGFloat

    func path(in _: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: center, y: center - knob + 6))
        p.addLine(to: CGPoint(x: center, y: center - knob + 16))
        return p
    }
}
