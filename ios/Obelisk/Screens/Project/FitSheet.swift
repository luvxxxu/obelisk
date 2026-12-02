import SwiftUI

/// 날짜에 맞추기 (역산 플래닝, the Scope Dial; web FitDialog): for this project, a target date and a
/// confidence, what has to give for the work to be done by then. The dial turns through the server's
/// ladder (each click drops one more optional task past the target), the scope rows fade as they drop,
/// and 대안 lists the other ways (빼기 · 미루기 · 담당자 바꾸기 · 목표일 옮기기). Applying moves due dates past
/// the target (never cancels) or hands work over, as one change with 실행 취소.
struct FitSheet: View {
    var projectId: String

    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var target: ISODate = ""
    @State private var confidence = DEFAULT_FIT_CONFIDENCE
    @State private var report: FitReport?
    @State private var loading = false
    /// The report couldn't be loaded (cleared by the next one that loads).
    @State private var error: String?
    /// An apply was refused (409: a task changed meanwhile; 403: view-only). Stays until the next move.
    @State private var applyError: String?
    /// Dial position: 0 = as is, k = ladder[1…k] dropped.
    @State private var position = 0
    /// An option row being looked at: its tasks fade in the list like the dial's.
    @State private var previewId: String?
    @State private var busy = false
    @State private var pickingDate = false
    /// Bumped to fetch again although nothing in the request changed (after applying, 다시 시도).
    @State private var nonce = 0

    private var project: Project? { store.project(projectId) }
    private var canApply: Bool { (project?.access ?? .view) >= .edit }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: ObSpace.xl) {
                    inputs
                    if let applyError { errorCallout(applyError, retry: false) }
                    if let error { errorCallout(error, retry: report == nil) }
                    if let r = report {
                        dial(r)
                        scope(r)
                        if !r.options.isEmpty { options(r) }
                    } else if loading || error == nil {
                        LoadingView(label: "계산하는 중")
                    }
                }
                .padding(.horizontal, ObSpace.page)
                .padding(.top, ObSpace.sm)
                .padding(.bottom, ObSpace.xxxl)
            }
            .obPage()
            .navigationTitle("날짜에 맞추기")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("닫기") { dismiss() }
                }
            }
        }
        .onAppear(perform: setUp)
        .task(id: requestKey) { await fetch() }
        .onChange(of: target) { applyError = nil }
        .onChange(of: confidence) { applyError = nil }
        .sheet(isPresented: $pickingDate) {
            DateTimePickerSheet(
                title: "목표일",
                date: target,
                time: nil,
                today: store.today,
                allowsTime: false,
                clearable: false,
                minDate: store.today
            ) { d, _ in
                if let d { target = d }
            }
            .presentationDetents([.large])
            .presentationDragIndicator(.visible)
        }
    }

    // MARK: loading

    /// Anything in the space changed (an apply, its undo, another device): the odds may have moved.
    private var dataKey: String {
        var latest = ""
        for t in store.tasks.values where t.updatedAt > latest { latest = t.updatedAt }
        return "\(store.tasks.count)|\(latest)"
    }

    private var requestKey: String {
        "\(target)|\(confidence)|\(dataKey)|\(nonce)"
    }

    private func setUp() {
        guard target.isEmpty else { return }
        let open = store.taskList.filter { $0.projectId == projectId && $0.isActive }
        target = fitDefaultTarget(open.map(\.dueDate), store.today)
    }

    /// Keeps the last report on screen while the next one loads; date and confidence changes wait 250ms.
    private func fetch() async {
        guard !target.isEmpty else { return }
        loading = true
        if report != nil {
            try? await Task.sleep(for: .milliseconds(250))
        }
        guard !Task.isCancelled else { return }
        do {
            let r = try await store.fitReport(projectId: projectId, date: target, confidence: confidence)
            guard !Task.isCancelled else { return }
            took(r)
            error = nil
        } catch {
            guard !Task.isCancelled, !(error is CancellationError) else { return }
            if (error as? APIError)?.isUnauthorized == true {
                store.report(error)
            } else {
                self.error = (error as? LocalizedError)?.errorDescription ?? "계산하지 못했어요"
            }
        }
        loading = false
    }

    private func took(_ r: FitReport) {
        let sameLadder = report.map { $0.ladder.map(\.taskIds) == r.ladder.map(\.taskIds) } ?? false
        report = r
        if !sameLadder { position = 0 }
        position = min(position, max(0, r.ladder.count - 1))
        if let p = previewId, !r.options.contains(where: { $0.id == p }) { previewId = nil }
    }

    // MARK: inputs

    private var inputs: some View {
        VStack(spacing: 0) {
            Button {
                pickingDate = true
            } label: {
                HStack(spacing: ObSpace.sm) {
                    Text("목표일")
                        .foregroundStyle(Ob.text2)
                    Spacer(minLength: ObSpace.sm)
                    Text(target.isEmpty ? "" : formatRelativeKo(target, store.today))
                        .foregroundStyle(Ob.text)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Ob.text3)
                }
                .font(ObFont.body)
                .padding(.horizontal, ObSpace.md)
                .frame(minHeight: ObSize.row + 4)
                .contentShape(Rectangle())
            }
            .buttonStyle(.obRow)
            .accessibilityLabel("목표일 \(target.isEmpty ? "" : formatRelativeKo(target, store.today))")
            .accessibilityHint("날짜 고르기")

            Hairline()
                .padding(.leading, ObSpace.md)

            HStack(spacing: ObSpace.sm) {
                Text("확률")
                    .font(ObFont.body)
                    .foregroundStyle(Ob.text2)
                Spacer(minLength: ObSpace.sm)
                ObSegmented("확률", selection: $confidence, items: FIT_CONFIDENCES.map { ($0, percentKo($0)) }, small: true)
            }
            .padding(.horizontal, ObSpace.md)
            .frame(minHeight: ObSize.row + 4)
        }
        .obCard(padding: 0)
    }

    private func errorCallout(_ message: String, retry: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: ObSpace.sm) {
            Text(message)
                .font(ObFont.footnote)
                .foregroundStyle(Ob.dangerText)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: ObSpace.sm)
            if retry {
                Button("다시 시도") { nonce += 1 }
                    .font(ObFont.footnote.weight(.medium))
                    .foregroundStyle(Ob.text)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .obCallout(.danger)
    }

    // MARK: the dial

    private func dial(_ r: FitReport) -> some View {
        let steps = max(0, r.ladder.count - 1)
        let k = min(position, steps)
        let odds = r.ladder.indices.contains(k) ? r.ladder[k].probability : r.probability
        return HStack(alignment: .center, spacing: ObSpace.lg) {
            ObDial(
                value: k,
                max: steps,
                onChange: { next in
                    position = next
                    previewId = nil
                    applyError = nil
                },
                ticks: r.ladder.map { $0.probability >= r.confidence },
                mark: r.enough,
                label: "뺄 작업 수",
                valueText: { i in fitDialValueText(i, r.ladder.indices.contains(i) ? r.ladder[i].probability : r.probability) },
                disabled: steps == 0
            ) {
                // While the next report loads, the last one stays and its readout dims.
                Group {
                    Text(percentKo(odds))
                        .font(.system(size: 24, weight: .semibold).monospacedDigit())
                        .tracking(-0.48)
                        .foregroundStyle(Ob.text)
                        .lineLimit(1)
                    Text("\(monthDayKo(r.target))까지")
                        .font(ObFont.caption)
                        .foregroundStyle(Ob.text3)
                        .lineLimit(1)
                }
                .opacity(loading ? 0.6 : 1)
                .animation(ObMotion.standard, value: loading)
            }
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)

            VStack(alignment: .leading, spacing: ObSpace.sm) {
                dialText(r, k)
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func dialText(_ r: FitReport, _ k: Int) -> some View {
        if k == 0 {
            if r.fits {
                Text("그대로도 \(percentKo(r.probability))로 충분해요")
                    .font(ObFont.sub)
                    .foregroundStyle(Ob.text)
            } else {
                Text(asIsLine(r))
                    .font(ObFont.sub)
                    .foregroundStyle(Ob.text)
                if r.ladder.count <= 1 {
                    Text("뺄 수 있는 작업이 없어요. 우선순위가 높음이 아닌 작업만 뺄 수 있어요.")
                        .font(ObFont.footnote)
                        .foregroundStyle(Ob.text3)
                }
            }
        } else {
            Text("작업 \(fitDialDropped(r, k).count)개를 목표일 뒤로")
                .font(ObFont.sub)
                .foregroundStyle(Ob.text)
            if canApply {
                Button {
                    Task { await apply(fitDialChanges(r, k), from: r) }
                } label: {
                    HStack(spacing: 6) {
                        if busy { ProgressView().controlSize(.small).tint(Ob.onPrimary) }
                        Text("이대로 적용")
                    }
                }
                .buttonStyle(.ob(.primary, size: .small))
                .disabled(busy || loading)
            }
        }
        if r.scope.later > 0 {
            Text("목표일 뒤로 잡힌 작업 \(r.scope.later)개는 제외")
                .font(ObFont.footnote)
                .foregroundStyle(Ob.text3)
        }
    }

    /// "그대로면 43% · 85% 확률로 끝나는 날 12월 10일 (목)"
    private func asIsLine(_ r: FitReport) -> String {
        let when = r.earliest.map { "끝나는 날 \(formatRelativeKo($0, store.today))" } ?? "끝나는 날은 6개월 안에 없어요"
        return "그대로면 \(percentKo(r.probability)) · \(percentKo(r.confidence)) 확률로 \(when)"
    }

    // MARK: scope

    /// Tasks the dial (or the option being looked at) moves past the target.
    private func dimmed(_ r: FitReport) -> Set<String> {
        if let id = previewId, let o = r.options.first(where: { $0.id == id }) {
            return Set(o.changes.filter { $0.kind != .assign }.map(\.taskId))
        }
        return fitDialDropped(r, position)
    }

    private func scope(_ r: FitReport) -> some View {
        let roles = Dictionary(r.tasks.map { ($0.taskId, $0) }, uniquingKeysWith: { a, _ in a })
        let rows = sortTasks(r.tasks.compactMap { store.task($0.taskId) })
        let faded = dimmed(r)
        return VStack(alignment: .leading, spacing: ObSpace.sm) {
            SectionLabel("목표일까지 할 작업", count: rows.count)
            if !rows.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(rows.enumerated()), id: \.element.id) { i, t in
                        if i > 0 { Hairline().padding(.leading, ObSpace.md) }
                        scopeRow(t, role: roles[t.id]?.role, dimmed: faded.contains(t.id))
                    }
                }
                .obCard(padding: 0)
            }
        }
    }

    private func scopeRow(_ t: TaskItem, role: FitTaskRole?, dimmed: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text("#\(t.number)")
                .font(ObFont.caption.monospacedDigit())
                .foregroundStyle(Ob.text3)
            Text(t.title)
                .font(ObFont.sub)
                .foregroundStyle(Ob.text)
                .lineLimit(1)
            Spacer(minLength: ObSpace.sm)
            if let role, role != .droppable {
                Text(role.labelKo)
                    .font(ObFont.caption)
                    .foregroundStyle(Ob.text3)
                    .lineLimit(1)
            }
        }
        .padding(.horizontal, ObSpace.md)
        .frame(minHeight: 40)
        // The web timeline's dimmed rows: only the opacity changes.
        .opacity(dimmed ? 0.32 : 1)
        .animation(ObMotion.mid, value: dimmed)
        .accessibilityElement(children: .combine)
        .accessibilityValue(dimmed ? "목표일 뒤로" : "")
    }

    // MARK: 대안

    private func options(_ r: FitReport) -> some View {
        let scopeIds = Set(r.tasks.map(\.taskId))
        return VStack(alignment: .leading, spacing: ObSpace.sm) {
            SectionLabel("대안")
            VStack(spacing: 0) {
                ForEach(Array(r.options.enumerated()), id: \.element.id) { i, o in
                    if i > 0 { Hairline() }
                    optionRow(o, r, previewable: o.changes.contains { $0.kind != .assign && scopeIds.contains($0.taskId) })
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: ObRadius.lg))
            .obCard(padding: 0)
        }
    }

    private func optionRow(_ o: FitOption, _ r: FitReport, previewable: Bool) -> some View {
        let selected = previewId == o.id
        return HStack(alignment: .center, spacing: ObSpace.md) {
            Button {
                guard previewable else { return }
                Haptics.select()
                previewId = selected ? nil : o.id
                applyError = nil
            } label: {
                optionContent(o)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .allowsHitTesting(previewable)
            .accessibilityAddTraits(selected ? .isSelected : [])
            .accessibilityHint(previewable ? "목록에서 미리 보기" : "")

            if o.kind == .date, let date = o.date {
                Button("이 날짜로 보기") {
                    Haptics.select()
                    previewId = nil
                    target = date
                }
                .buttonStyle(.ob(.outline, size: .small))
                .disabled(date == target)
            } else if canApply {
                Button("적용") {
                    Task { await apply(o.changes, from: r) }
                }
                .buttonStyle(.ob(.outline, size: .small))
                .disabled(busy || loading)
            }
        }
        .padding(.horizontal, ObSpace.md)
        .padding(.vertical, ObSpace.md)
        .background(selected ? Ob.surface3 : .clear)
        .animation(ObMotion.fast, value: selected)
    }

    private func optionContent(_ o: FitOption) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(o.kind.labelKo)
                    .font(ObFont.sub.weight(.semibold))
                    .foregroundStyle(Ob.text)
                Text(percentKo(o.probability))
                    .font(ObFont.sub.monospacedDigit())
                    .foregroundStyle(Ob.text)
                if !o.reaches {
                    Text("기준 미달")
                        .font(ObFont.caption)
                        .foregroundStyle(Ob.text3)
                }
            }
            Text(detail(o))
                .font(ObFont.footnote)
                .foregroundStyle(Ob.text2)
                .lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
            ForEach(o.harmed, id: \.taskId) { h in
                Text(harmLine(h))
                    .font(ObFont.caption)
                    .foregroundStyle(Ob.warnText)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// "#4 다크 모드", or what can be said about a task this space doesn't show.
    private func taskRef(_ id: String) -> String {
        store.task(id).map { "#\($0.number) \($0.title)" } ?? "볼 수 없는 작업"
    }

    private func people(_ ids: [String]) -> String {
        ids.isEmpty ? "담당자 없음" : ids.map { store.memberName($0) ?? "전 멤버" }.joined(separator: ", ")
    }

    /// drop "#4 다크 모드, #5 아이콘 정리" · defer "#9 서버 점검 · 12/5 → 12/9" · assign "#7 결제 연동 · Ann → Cat"
    /// (one line per task) · date "12월 10일 (목)"
    private func detail(_ o: FitOption) -> String {
        switch o.kind {
        case .drop:
            return o.changes.map { taskRef($0.taskId) }.joined(separator: ", ")
        case .defer:
            return o.changes.map { c in
                "\(taskRef(c.taskId)) · \(c.from.map(monthDayKo) ?? "날짜 없음") → \(c.to.map(monthDayKo) ?? "날짜 없음")"
            }.joined(separator: "\n")
        case .assign:
            return o.changes.map { c in "\(taskRef(c.taskId)) · \(people(c.fromIds)) → \(people(c.toIds))" }.joined(separator: "\n")
        case .date:
            return o.date.map { formatRelativeKo($0, store.today) } ?? ""
        }
    }

    /// "영향: #20 제목 · 제때 끝낼 확률 80% → 60%"
    private func harmLine(_ h: FitHarm) -> String {
        let what = h.kind == .conflict ? "충돌할 확률" : "제때 끝낼 확률"
        return "영향: \(taskRef(h.taskId)) · \(what) \(percentKo(h.before)) → \(percentKo(h.after))"
    }

    // MARK: apply

    private func apply(_ changes: [FitChange], from r: FitReport) async {
        guard !busy, !changes.isEmpty else { return }
        busy = true
        defer { busy = false }
        do {
            try await store.applyFit(projectId: projectId, date: r.target, confidence: r.confidence, changes: changes)
            restart()
        } catch let e as APIError where e.status == 409 {
            restart()
            applyError = AppStore.fitChangedMessage
        } catch let e as APIError where e.status == 403 {
            applyError = e.message.isEmpty ? AppStore.readOnlyMessage : e.message
        } catch {
            if (error as? APIError)?.isUnauthorized == true {
                store.report(error)
            } else if !(error is CancellationError) {
                applyError = (error as? LocalizedError)?.errorDescription ?? "적용하지 못했어요"
            }
        }
    }

    /// After an apply (or a refused one): the dial back to as is, and a fresh report.
    private func restart() {
        position = 0
        previewId = nil
        applyError = nil
        nonce += 1
    }
}
