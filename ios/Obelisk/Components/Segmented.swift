import SwiftUI

/// noon-ui SegmentedControl + Segment (packages/ui/src/components/Segmented): a muted pill holding a few
/// choices; the chosen one sits on the segment surface with a hairline ring. Colours change at
/// `ObMotion.fast`; nothing slides. A custom view because the system segmented control draws differently.
///
///     ObSegmented("확률", selection: $confidence, items: FIT_CONFIDENCES.map { ($0, percentKo($0)) })
struct ObSegmented<Value: Hashable>: View {
    var label: String
    @Binding var selection: Value
    var items: [(value: Value, title: String)]
    /// 32pt instead of 40pt (web sm 30px / 36px).
    var small = false
    /// Stretch to the full width, segments sharing it equally.
    var full = false

    init(_ label: String, selection: Binding<Value>, items: [(Value, String)], small: Bool = false, full: Bool = false) {
        self.label = label
        _selection = selection
        self.items = items.map { (value: $0.0, title: $0.1) }
        self.small = small
        self.full = full
    }

    var body: some View {
        HStack(spacing: 2) {
            ForEach(items.indices, id: \.self) { i in
                segment(items[i])
            }
        }
        .padding(3)
        .frame(height: small ? ObSize.controlSm : ObSize.control)
        .background(Ob.surface2, in: Capsule())
        .accessibilityElement(children: .contain)
        .accessibilityLabel(label)
    }

    private func segment(_ item: (value: Value, title: String)) -> some View {
        let on = item.value == selection
        return Button {
            guard item.value != selection else { return }
            Haptics.select()
            selection = item.value
        } label: {
            Text(item.title)
                .font(ObFont.footnote.weight(.medium).monospacedDigit())
                .lineLimit(1)
                .foregroundStyle(on ? Ob.text : Ob.text2)
                .padding(.horizontal, 12)
                .frame(maxWidth: full ? .infinity : nil, maxHeight: .infinity)
                .background {
                    if on {
                        Capsule()
                            .fill(Ob.segmentBg)
                            .shadow(color: Ob.segmentShadow, radius: 1, y: 1)
                            .overlay(Capsule().stroke(Ob.border, lineWidth: 1))
                    }
                }
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .animation(ObMotion.fast, value: on)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
