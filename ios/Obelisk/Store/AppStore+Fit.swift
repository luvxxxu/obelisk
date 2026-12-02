import Foundation

/// 역산 플래닝 (날짜에 맞추기) on the store: the report for a project, a target date and a confidence,
/// and applying what it offers (a dial position or an option) as one undoable change. Applying moves due
/// dates past the target (never cancels) or replaces assignee lists; the server refuses a change whose
/// `from` no longer matches (409).
extension AppStore {
    /// The undo history's label, as on the web: "실행 취소함 · 날짜에 맞추기 · 작업 6개".
    static func fitUndoLabel(_ count: Int) -> String { "날짜에 맞추기 · 작업 \(count)개" }
    static let fitChangedMessage = "그 사이 작업이 바뀌었어요. 다시 계산했어요."

    /// GET /api/projects/:id/fit. Throws APIError (400 date before today, 404 unknown project).
    func fitReport(projectId: String, date: ISODate, confidence: Double) async throws -> FitReport {
        let r: FitResponse = try await API.shared.get(
            "/api/projects/\(projectId)/fit",
            query: ["date": date, "confidence": String(confidence)]
        )
        return r.report
    }

    /// Apply changes exactly as offered, merge the tasks that come back, record one undo entry and say
    /// so ("작업 N개에 적용했어요" with 실행 취소). Throws for the sheet to show inline (409: someone changed a
    /// task meanwhile; 403: view-only). Returns how many tasks it changed.
    @discardableResult
    func applyFit(projectId: String, date: ISODate, confidence: Double, changes: [FitChange]) async throws -> Int {
        guard !changes.isEmpty else { return 0 }
        let forward = FitApplyInput(date: date, confidence: confidence, changes: changes, undo: nil)
        let back = FitApplyInput(date: date, confidence: confidence, changes: reverseFitChanges(changes), undo: true)
        try await sendFit(projectId, forward)
        let count = fitChangedTaskIds(changes).count
        let entry = history.push(Self.fitUndoLabel(count), undo: { [weak self] in
            await self?.replayFit(projectId, back) ?? false
        }, redo: { [weak self] in
            await self?.replayFit(projectId, forward) ?? false
        })
        Haptics.success()
        history.notify("작업 \(count)개에 적용했어요", entry)
        return count
    }

    private func sendFit(_ projectId: String, _ input: FitApplyInput) async throws {
        let r: TasksResponse = try await API.shared.send(.post, "/api/projects/\(projectId)/fit/apply", body: input)
        upsert(r.tasks)
        // The finish-date odds read the same tasks.
        odds = nil
    }

    /// Undo and redo from the history: errors go to a toast (the sheet may be closed by then).
    private func replayFit(_ projectId: String, _ input: FitApplyInput) async -> Bool {
        let undoing = input.undo == true
        do {
            try await sendFit(projectId, input)
            return true
        } catch let e as APIError where e.status == 409 {
            toasts.error(undoing ? "그 사이 작업이 바뀌어서 되돌리지 못했어요" : "그 사이 작업이 바뀌어서 다시 적용하지 못했어요")
            return false
        } catch {
            report(error)
            return false
        }
    }
}
