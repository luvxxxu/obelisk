import Foundation

// Port of the app helpers in packages/core/src/fit.ts (역산 플래닝, the Scope Dial). The search itself
// runs on the server; the apps turn the dial through its ladder and apply what it offers.

/// The confidences offered next to the target date.
let FIT_CONFIDENCES: [Double] = [0.7, 0.8, 0.85, 0.9, 0.95]
let DEFAULT_FIT_CONFIDENCE = 0.85

/// The changes the dial at `position` stands for (steps 1…position).
func fitDialChanges(_ report: FitReport, _ position: Int) -> [FitChange] {
    fitSteps(report, position).flatMap(\.changes)
}

/// The tasks the dial at `position` drops.
func fitDialDropped(_ report: FitReport, _ position: Int) -> Set<String> {
    Set(fitSteps(report, position).flatMap(\.taskIds))
}

/// ladder[1…position], clamped (`slice(1, max(1, position + 1))`).
private func fitSteps(_ report: FitReport, _ position: Int) -> ArraySlice<FitStep> {
    let end = min(report.ladder.count, max(1, position + 1))
    guard end > 1 else { return [] }
    return report.ladder[1 ..< end]
}

/// Read the odds of another date off a step's curve (days from today).
func fitOddsAt(_ curve: [Double], _ offset: Double) -> Double {
    if curve.isEmpty { return 1 }
    var k = 0
    while k < curve.count, curve[k] <= offset { k += 1 }
    return Double(k) / Double(curve.count)
}

/// The changes that put an applied set back (실행 취소).
func reverseFitChanges(_ changes: [FitChange]) -> [FitChange] {
    changes.map(\.reversed)
}

/// The tasks a set of changes touches, in order, each once.
func fitChangedTaskIds(_ changes: [FitChange]) -> [String] {
    var seen = Set<String>()
    return changes.map(\.taskId).filter { seen.insert($0).inserted }
}

/// The target the sheet opens on: the latest due date among the project's open tasks when it is
/// today or later, else a week from today.
func fitDefaultTarget(_ dueDates: [ISODate?], _ today: ISODate) -> ISODate {
    if let last = dueDates.compactMap({ $0 }).max(), last >= today { return last }
    return addDays(today, 7)
}

/// "12/8" (no weekday), for the dial's "12/8까지" and the defer detail "12/5 → 12/9".
func monthDayKo(_ date: ISODate) -> String {
    let p = date.split(separator: "-").compactMap { Int($0) }
    return p.count == 3 ? "\(p[1])/\(p[2])" : date
}

/// VoiceOver value of the dial: "그대로 · 43%", "3단계 · 86%".
func fitDialValueText(_ position: Int, _ probability: Double) -> String {
    "\(position == 0 ? "그대로" : "\(position)단계") · \(percentKo(probability))"
}

// MARK: - words (packages/core FIT_OPTION_LABEL_KO, FIT_ROLE_LABEL_KO)

extension FitOptionKind {
    var labelKo: String {
        switch self {
        case .drop: "빼기"
        case .defer: "미루기"
        case .assign: "담당자 바꾸기"
        case .date: "목표일 옮기기"
        }
    }
}

extension FitTaskRole {
    var labelKo: String {
        switch self {
        case .droppable: "뺄 수 있음"
        case .high: "우선순위 높음"
        case .fixed: "고정"
        case .locked: "보기 전용"
        case .needed: "꼭 필요한 작업이 기다림"
        case .event: "일정"
        }
    }
}
