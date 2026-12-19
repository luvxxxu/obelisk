import SwiftUI
import UIKit

/*
 Obelisk design tokens for iOS: a 1:1 port of packages/ui/src/styles/tokens.css (noon-ui).

 Light base #ffffff, dark base #000000, everywhere content lives (pages, sidebar, cards, sheets' content).
 Surfaces are separated by hairlines and faint alpha fills, never by grey bases.
 Neutral ink only. Colour means something or it is not used:
 danger = overdue/conflict · warn = slipping · ok = done/on track · info = in progress · project hue = identity.
 Primary is monochrome (black on light, white on dark).

 Liquid Glass is for system chrome and things that float above content (top-bar buttons, the composer,
 toasts, menus). Cards, rows and pages stay pure. See ios/README.md for the house rules.
 */

// MARK: - Colour helpers

extension UIColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: alpha
        )
    }
}

extension Color {
    /// A light/dark pair, like CSS `light-dark()`.
    init(light: UIColor, dark: UIColor) {
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? dark : light })
    }

    init(light: UInt32, dark: UInt32) {
        self.init(light: UIColor(hex: light), dark: UIColor(hex: dark))
    }

    /// rgba pairs: `Color(lightRGBA: (0, 0, 0, 0.08), darkRGBA: (255, 255, 255, 0.1))`
    init(lightRGBA l: (Int, Int, Int, Double), darkRGBA d: (Int, Int, Int, Double)) {
        self.init(
            light: UIColor(red: CGFloat(l.0) / 255, green: CGFloat(l.1) / 255, blue: CGFloat(l.2) / 255, alpha: l.3),
            dark: UIColor(red: CGFloat(d.0) / 255, green: CGFloat(d.1) / 255, blue: CGFloat(d.2) / 255, alpha: d.3)
        )
    }
}

// MARK: - Colour tokens

enum Ob {
    // surfaces: pure
    static let bg = Color(light: 0xFFFFFF, dark: 0x000000)
    /// popover / dialog / panel content
    static let surface = bg
    /// hover · muted fill
    static let surface2 = Color(lightRGBA: (0, 0, 0, 0.045), darkRGBA: (255, 255, 255, 0.075))
    /// pressed · selected row
    static let surface3 = Color(lightRGBA: (0, 0, 0, 0.075), darkRGBA: (255, 255, 255, 0.12))
    /// board columns, wells, callouts
    static let tint = Color(lightRGBA: (0, 0, 0, 0.025), darkRGBA: (255, 255, 255, 0.04))
    static let overlay = Color(lightRGBA: (0, 0, 0, 0.36), darkRGBA: (0, 0, 0, 0.7))

    // lines
    static let border = Color(lightRGBA: (0, 0, 0, 0.08), darkRGBA: (255, 255, 255, 0.1))
    static let borderStrong = Color(lightRGBA: (0, 0, 0, 0.14), darkRGBA: (255, 255, 255, 0.18))
    static let input = Color(lightRGBA: (0, 0, 0, 0.13), darkRGBA: (255, 255, 255, 0.16))

    // text: neutral (text3 stays >= 4.5:1 on its base)
    static let text = Color(light: 0x0D0D0D, dark: 0xF3F3F3)
    static let text2 = Color(light: 0x4F4F4F, dark: 0xB4B4B4)
    static let text3 = Color(light: 0x767676, dark: 0x8C8C8C)
    /// placeholders / disabled only
    static let text4 = Color(light: 0xC2C2C2, dark: 0x404040)

    // primary: monochrome
    static let primary = Color(light: 0x0D0D0D, dark: 0xF3F3F3)
    static let primaryHover = Color(light: 0x333333, dark: 0xD4D4D4)
    static let onPrimary = Color(light: 0xFFFFFF, dark: 0x000000)
    static let accentSoft = Color(lightRGBA: (0, 0, 0, 0.05), darkRGBA: (255, 255, 255, 0.08))
    /// the chosen segment of a segmented control (--segment-bg) and its 1px lift
    static let segmentBg = Color(lightRGBA: (255, 255, 255, 1), darkRGBA: (255, 255, 255, 0.14))
    static let segmentShadow = Color(lightRGBA: (0, 0, 0, 0.06), darkRGBA: (0, 0, 0, 0.4))

    // semantic — vivid inks (≥3:1 on the base, for dots, icons, bars); -Text stays ≥4.5:1 on its own tint
    static let info = Color(light: 0x0A6CFF, dark: 0x0A84FF)
    static let infoText = Color(light: 0x0051D6, dark: 0x7CBCFF)
    static let infoSoft = Color(lightRGBA: (10, 108, 255, 0.08), darkRGBA: (10, 132, 255, 0.16))
    static let danger = Color(light: 0xF0233B, dark: 0xFF453A)
    static let dangerText = Color(light: 0xC8102E, dark: 0xFF8A82)
    static let dangerSoft = Color(lightRGBA: (240, 35, 59, 0.07), darkRGBA: (255, 69, 58, 0.15))
    static let dangerSolid = Color(light: 0xE0162F, dark: 0xE0162F)
    static let warn = Color(light: 0xF76300, dark: 0xFF9500)
    static let warnText = Color(light: 0xB84200, dark: 0xFFBB5C)
    static let warnSoft = Color(lightRGBA: (247, 99, 0, 0.08), darkRGBA: (255, 149, 0, 0.14))
    static let ok = Color(light: 0x17A94A, dark: 0x30D158)
    static let okText = Color(light: 0x0B7A33, dark: 0x7AE895)
    static let okSoft = Color(lightRGBA: (23, 169, 74, 0.08), darkRGBA: (48, 209, 88, 0.14))

    static let selection = Color(lightRGBA: (10, 108, 255, 0.18), darkRGBA: (10, 132, 255, 0.38))
}

// MARK: - Semantic tones

enum Tone: String, Codable, CaseIterable {
    case neutral, danger, warn, ok, info

    var ink: Color {
        switch self {
        case .neutral: Ob.text2
        case .danger: Ob.danger
        case .warn: Ob.warn
        case .ok: Ob.ok
        case .info: Ob.info
        }
    }

    var text: Color {
        switch self {
        case .neutral: Ob.text2
        case .danger: Ob.dangerText
        case .warn: Ob.warnText
        case .ok: Ob.okText
        case .info: Ob.infoText
        }
    }

    var soft: Color {
        switch self {
        case .neutral: Ob.tint
        case .danger: Ob.dangerSoft
        case .warn: Ob.warnSoft
        case .ok: Ob.okSoft
        case .info: Ob.infoSoft
        }
    }
}

// MARK: - Project colours (ink · tag background · tag text · faint block tint)

struct ProjectPalette {
    let ink: Color
    let bg: Color
    let text: Color
    let soft: Color
}

extension ProjectColor {
    var palette: ProjectPalette {
        switch self {
        case .slate:
            ProjectPalette(ink: Color(light: 0x6B6B78, dark: 0x9D9DAA),
                           bg: Color(lightRGBA: (107, 107, 120, 0.12), darkRGBA: (157, 157, 170, 0.2)),
                           text: Color(light: 0x3B3B45, dark: 0xDADAE2), soft: Ob.tint)
        case .red:
            ProjectPalette(ink: Color(light: 0xF0233B, dark: 0xFF453A),
                           bg: Color(lightRGBA: (240, 35, 59, 0.12), darkRGBA: (255, 69, 58, 0.2)),
                           text: Color(light: 0xC8102E, dark: 0xFF8A82), soft: Ob.dangerSoft)
        case .orange:
            ProjectPalette(ink: Color(light: 0xF76300, dark: 0xFF9500),
                           bg: Color(lightRGBA: (247, 99, 0, 0.12), darkRGBA: (255, 149, 0, 0.2)),
                           text: Color(light: 0xB84200, dark: 0xFFBB5C), soft: Ob.warnSoft)
        case .amber:
            ProjectPalette(ink: Color(light: 0xD99400, dark: 0xFFCC00),
                           bg: Color(lightRGBA: (217, 148, 0, 0.16), darkRGBA: (255, 204, 0, 0.18)),
                           text: Color(light: 0x8F5C00, dark: 0xFFDC5C),
                           soft: Color(lightRGBA: (217, 148, 0, 0.07), darkRGBA: (255, 204, 0, 0.13)))
        case .green:
            ProjectPalette(ink: Color(light: 0x17A94A, dark: 0x30D158),
                           bg: Color(lightRGBA: (23, 169, 74, 0.12), darkRGBA: (48, 209, 88, 0.2)),
                           text: Color(light: 0x0B7A33, dark: 0x7AE895), soft: Ob.okSoft)
        case .teal:
            ProjectPalette(ink: Color(light: 0x00A4A0, dark: 0x40D9D0),
                           bg: Color(lightRGBA: (0, 164, 160, 0.12), darkRGBA: (64, 217, 208, 0.18)),
                           text: Color(light: 0x00716D, dark: 0x86F0EA),
                           soft: Color(lightRGBA: (0, 164, 160, 0.07), darkRGBA: (64, 217, 208, 0.13)))
        case .blue:
            ProjectPalette(ink: Color(light: 0x0A6CFF, dark: 0x0A84FF),
                           bg: Color(lightRGBA: (10, 108, 255, 0.12), darkRGBA: (10, 132, 255, 0.24)),
                           text: Color(light: 0x0051D6, dark: 0x7CBCFF), soft: Ob.infoSoft)
        case .indigo:
            ProjectPalette(ink: Color(light: 0x5747FF, dark: 0x6E6BFF),
                           bg: Color(lightRGBA: (87, 71, 255, 0.12), darkRGBA: (110, 107, 255, 0.24)),
                           text: Color(light: 0x3F2FE0, dark: 0xB0AEFF),
                           soft: Color(lightRGBA: (87, 71, 255, 0.07), darkRGBA: (110, 107, 255, 0.13)))
        case .violet:
            ProjectPalette(ink: Color(light: 0x9B3DF5, dark: 0xBF5AF2),
                           bg: Color(lightRGBA: (155, 61, 245, 0.12), darkRGBA: (191, 90, 242, 0.22)),
                           text: Color(light: 0x7A1FD0, dark: 0xDCA6FF),
                           soft: Color(lightRGBA: (155, 61, 245, 0.07), darkRGBA: (191, 90, 242, 0.13)))
        case .pink:
            ProjectPalette(ink: Color(light: 0xF02D8C, dark: 0xFF4FA3),
                           bg: Color(lightRGBA: (240, 45, 140, 0.12), darkRGBA: (255, 79, 163, 0.2)),
                           text: Color(light: 0xC4106A, dark: 0xFFA3CF),
                           soft: Color(lightRGBA: (240, 45, 140, 0.07), darkRGBA: (255, 79, 163, 0.13)))
        }
    }
}

// MARK: - Type scale

/*
 Web px → iOS text style. The web's 14px base reads like iOS 17pt body on a phone, so the scale is
 shifted to the platform's own sizes and follows Dynamic Type. Weights stay 400 / 500 / 600.

   web 2xs 11 → caption2      web base 14 → body (17)        web 2xl 20 → title3 (20)
   web xs 12  → caption (12)  web md 15  → body semibold     web 3xl 24 → title2 (22)
   web sm 13  → footnote (13) web lg 16  → callout (16)      web display 28 → largeTitle (34) / title (28)
   web       → subheadline 15 for secondary rows             web xl 18 → headline-ish title3
 */
enum ObFont {
    /// 12, counts, kbd-like hints
    static let micro = Font.caption2
    /// meta, captions, tags
    static let caption = Font.caption
    /// secondary UI, dense meta
    static let footnote = Font.footnote
    /// secondary rows, subtitles
    static let sub = Font.subheadline
    /// body, task titles, controls, sidebar rows
    static let body = Font.body
    /// emphasised line, card / block titles
    static let bodyStrong = Font.body.weight(.semibold)
    static let callout = Font.callout
    /// dialog titles, workspace title
    static let title3 = Font.title3.weight(.semibold)
    /// page sections
    static let title2 = Font.title2.weight(.semibold)
    /// page title
    static let title = Font.title.weight(.semibold)
    /// figures (numbers on dashboards): tabular digits
    static let figure = Font.title2.weight(.semibold).monospacedDigit()
    static let mono = Font.system(.footnote, design: .monospaced)
}

// MARK: - Shape, size, spacing

enum ObRadius {
    /// tags, kbd
    static let xs: CGFloat = 6
    /// small controls
    static let sm: CGFloat = 8
    /// rows, inputs, menu items
    static let md: CGFloat = 10
    /// cards, popovers
    static let lg: CGFloat = 16
    /// dialogs, sheets
    static let xl: CGFloat = 20
}

enum ObSize {
    /// minimum touch target / standard row
    static let row: CGFloat = 44
    static let controlSm: CGFloat = 32
    static let control: CGFloat = 40
    static let controlLg: CGFloat = 48
    static let topBar: CGFloat = 52
    /// floating glass buttons in the top bar
    static let glassButton: CGFloat = 44
    static let sidebarWidth: CGFloat = 300
}

/// 2pt grid below 16, 4pt grid from 16 up.
enum ObSpace {
    static let xxs: CGFloat = 2
    static let xs: CGFloat = 4
    static let sm: CGFloat = 8
    static let md: CGFloat = 12
    static let lg: CGFloat = 16
    static let xl: CGFloat = 20
    static let xxl: CGFloat = 24
    static let xxxl: CGFloat = 32
    /// page side padding on phones (web --page-pad at <=640px)
    static let page: CGFloat = 16
}

// MARK: - Motion: calm, no overshoot (no springs, bounces, count-ups or loops)

enum ObMotion {
    /// hover, press, colour (web --dur-fast 0.12s, --ease)
    static let fast = Animation.timingCurve(0.2, 0, 0, 1, duration: 0.12)
    /// menus, toggles, small moves (--dur 0.18s)
    static let standard = Animation.timingCurve(0.2, 0, 0, 1, duration: 0.18)
    /// panels, layout shifts (--dur-mid 0.26s)
    static let mid = Animation.timingCurve(0.2, 0, 0, 1, duration: 0.26)
    /// page entrance (--dur-slow 0.36s, --ease-out)
    static let slow = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.36)
    /// entrances (--ease-out)
    static let enter = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.26)
    /// menus, popovers and small entrances (--dur 0.18s, --ease-out): Popover pop, SelectionBar barIn,
    /// QuickAdd in, home slot-in / fade-in
    static let pop = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.18)
    /// tooltips, the date picker's pop (--dur-fast 0.12s, --ease-out)
    static let popFast = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.12)
    /// a slow state change (--dur-slow 0.36s, --ease): a completed title greying out
    static let slowState = Animation.timingCurve(0.2, 0, 0, 1, duration: 0.36)
    /// the completion strike drawing across the words (--dur-slow 0.36s, --ease-in-out)
    static let draw = Animation.timingCurve(0.65, 0, 0.35, 1, duration: 0.36)

    /// web TASK_ROW_COMPLETE_MS: a completing row stays in place this long before it moves to the done list.
    static let completeMs = 600

    /// Seconds, for delays (`.delay(ObMotion.Dur.standard)`).
    enum Dur {
        static let fast = 0.12
        static let standard = 0.18
        static let mid = 0.26
        static let slow = 0.36
    }
}

/// A CSS `animation:` on mount: the view starts from `opacity`/`offset`/`scale` and settles to rest once,
/// when it first appears (web keyframes such as `route-in`, `pop`, `rise`, `toastIn`). With Reduce Motion
/// it only fades.
struct ObEntrance: ViewModifier {
    var opacity: Double = 0
    var x: CGFloat = 0
    var y: CGFloat = 0
    var scale: CGFloat = 1
    var anchor: UnitPoint = .center
    var animation: Animation = ObMotion.pop
    var delay: Double = 0

    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : opacity)
            .offset(x: shown || reduce ? 0 : x, y: shown || reduce ? 0 : y)
            .scaleEffect(shown || reduce ? 1 : scale, anchor: anchor)
            .onAppear {
                guard !shown else { return }
                withAnimation(animation.delay(delay)) { shown = true }
            }
    }
}

extension View {
    /// See `ObEntrance`. Defaults to a plain fade (web `fade-in`, --dur --ease-out).
    func obEntrance(
        opacity: Double = 0, x: CGFloat = 0, y: CGFloat = 0, scale: CGFloat = 1, anchor: UnitPoint = .center,
        _ animation: Animation = ObMotion.pop, delay: Double = 0
    ) -> some View {
        modifier(ObEntrance(opacity: opacity, x: x, y: y, scale: scale, anchor: anchor, animation: animation, delay: delay))
    }
}

// MARK: - Theme preference (라이트 · 다크 · 시스템)

enum ThemePref: String, CaseIterable, Identifiable, Codable {
    case light, dark, system
    var id: String { rawValue }

    var label: String {
        switch self {
        case .light: "라이트"
        case .dark: "다크"
        case .system: "시스템"
        }
    }

    var symbol: String {
        switch self {
        case .light: "sun.max"
        case .dark: "moon"
        case .system: "circle.lefthalf.filled"
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .light: .light
        case .dark: .dark
        case .system: nil
        }
    }
}
