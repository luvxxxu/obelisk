import SwiftUI

/// ChatGPT-style sidebar (web components/Sidebar.tsx): search · pages with counts · 프로젝트 ·
/// 다가오는 일정 · account. Plain 44pt rows with a quiet selected fill; counts are muted numbers
/// (red when something is overdue, orange when slipping).
struct SidebarView: View {
    @Environment(AppStore.self) private var store
    @Environment(Router.self) private var router
    @State private var addingProject = false
    @State private var projectName = ""
    @FocusState private var projectFieldFocused: Bool
    @State private var accountOpen = false

    var body: some View {
        let counts = store.sidebarCounts
        VStack(spacing: 0) {
            top
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    pages(counts)
                        .padding(.top, ObSpace.sm)
                    projects(counts)
                        .padding(.top, ObSpace.xl)
                    if !counts.events.isEmpty {
                        events(counts)
                            .padding(.top, ObSpace.xl)
                    }
                }
                .padding(.horizontal, ObSpace.sm)
                .padding(.bottom, ObSpace.xl)
            }
            .scrollIndicators(.hidden)
            account
        }
        .frame(maxHeight: .infinity)
        .background(Ob.bg.ignoresSafeArea())
        .overlayPreferenceValue(AccountAnchorKey.self) { accountPopover($0) }
        // Closing the sidebar leaves the new-project field like the web's blur does (it saves the name):
        // otherwise the keyboard stays up and typing goes into a field off screen.
        .onChange(of: router.sidebarOpen) { _, open in
            if !open, projectFieldFocused { projectFieldFocused = false }
            if !open { accountOpen = false }
        }
    }

    // MARK: top: search capsule + new task

    private var top: some View {
        HStack(spacing: ObSpace.sm) {
            Button {
                // The drawer slides shut (web --dur-mid --ease-out) as the sheet comes up.
                withAnimation(ObMotion.enter) { router.sidebarOpen = false }
                router.present(.init(id: "search", detents: [.large]) { SearchSheet() })
            } label: {
                HStack(spacing: ObSpace.sm) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(Ob.text3)
                    Text("검색")
                        .foregroundStyle(Ob.text3)
                    Spacer()
                }
                .font(ObFont.body)
                .padding(.horizontal, ObSpace.md)
                .frame(height: 40)
                .background(Ob.surface2, in: Capsule())
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("검색")

            Button {
                // The drawer slides shut (web --dur-mid --ease-out) as the sheet comes up.
                withAnimation(ObMotion.enter) { router.sidebarOpen = false }
                router.present(.init(id: "new-task", detents: [.medium, .large]) { NewTaskSheet(prefill: router.newTaskPrefill) })
            } label: {
                Image(systemName: "square.and.pencil")
                    .font(.system(size: 17, weight: .medium))
                    .foregroundStyle(Ob.text)
                    .frame(width: 40, height: 40)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("새 작업")
        }
        .padding(.horizontal, ObSpace.md)
        .padding(.top, ObSpace.sm)
        .padding(.bottom, ObSpace.xs)
    }

    // MARK: pages

    private func pages(_ c: SidebarCounts) -> some View {
        VStack(spacing: 0) {
            row(.home)
            // 모아보기 gathers every space, so it only earns a place once there is more than one.
            if store.workspaces.count > 1 { row(.overview) }
            row(.inbox, count: c.inbox)
            row(.today, count: c.today, tone: c.overdue > 0 ? .danger : .neutral)
            row(.upcoming)
            if store.isOrg { row(.mine, count: c.mine) }
            row(.all)
            row(.forecast, count: c.risk, tone: c.conflicts > 0 ? .danger : (c.risk > 0 ? .warn : .neutral))
            row(.logbook)
            row(.trash)
        }
    }

    private func row(_ page: Page, count: Int = 0, tone: Tone = .neutral) -> some View {
        let active = router.page == page && router.path.isEmpty
        return Button {
            Haptics.select()
            router.open(page)
        } label: {
            HStack(spacing: ObSpace.md) {
                Image(systemName: page.symbol)
                    .font(.system(size: 17))
                    .frame(width: 24)
                    .foregroundStyle(Ob.text2)
                Text(page.label)
                    .font(ObFont.body)
                    .foregroundStyle(Ob.text)
                Spacer(minLength: ObSpace.sm)
                if count > 0 { CountText(count: count, tone: tone) }
            }
            .padding(.horizontal, ObSpace.md)
            .frame(height: ObSize.row)
        }
        .buttonStyle(.obRow(selected: active))
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    // MARK: projects

    private func projects(_ c: SidebarCounts) -> some View {
        let list = store.openProjects
        let canCreate = store.workspace?.canCreateProjects ?? true
        return VStack(alignment: .leading, spacing: 0) {
            SectionLabel("프로젝트") {
                if canCreate {
                    Button {
                        addingProject = true
                        projectFieldFocused = true
                    } label: {
                        Image(systemName: "plus")
                            .font(.system(size: 15, weight: .medium))
                            .foregroundStyle(Ob.text3)
                            .frame(width: 32, height: 32)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("프로젝트 추가")
                }
            }
            .padding(.horizontal, ObSpace.md)
            .padding(.bottom, ObSpace.xs)

            ForEach(list) { p in
                let active = router.page == .project(p.id) && router.path.isEmpty
                Button {
                    Haptics.select()
                    router.open(.project(p.id))
                } label: {
                    HStack(spacing: ObSpace.md) {
                        ProjectSwatch(color: p.color)
                            .frame(width: 24)
                        Text(p.name)
                            .font(ObFont.body)
                            .foregroundStyle(Ob.text)
                            .lineLimit(1)
                        if store.isOrg, p.access == .view {
                            Image(systemName: "eye")
                                .font(.system(size: 13))
                                .foregroundStyle(Ob.text3)
                                .accessibilityLabel("보기 전용")
                        }
                        Spacer(minLength: ObSpace.sm)
                        if let n = c.byProject[p.id], n > 0 { CountText(count: n) }
                    }
                    .padding(.horizontal, ObSpace.md)
                    .frame(height: ObSize.row)
                }
                .buttonStyle(.obRow(selected: active))
            }

            if addingProject {
                HStack(spacing: ObSpace.md) {
                    ProjectSwatch(color: nil).frame(width: 24)
                    TextField("프로젝트 이름", text: $projectName)
                        .font(ObFont.body)
                        .focused($projectFieldFocused)
                        .submitLabel(.done)
                        .onSubmit { submitProject() }
                        .onChange(of: projectFieldFocused) { _, focused in
                            if !focused { submitProject() }
                        }
                }
                .padding(.horizontal, ObSpace.md)
                .frame(height: ObSize.row)
                .background(Ob.surface2, in: RoundedRectangle(cornerRadius: ObRadius.md))
            } else if list.isEmpty {
                if canCreate {
                    Button {
                        addingProject = true
                        projectFieldFocused = true
                    } label: {
                        HStack(spacing: ObSpace.md) {
                            Image(systemName: "plus").frame(width: 24)
                            Text("첫 프로젝트 만들기")
                            Spacer()
                        }
                        .font(ObFont.body)
                        .foregroundStyle(Ob.text3)
                        .padding(.horizontal, ObSpace.md)
                        .frame(height: ObSize.row)
                    }
                    .buttonStyle(.obRow)
                } else {
                    Text("아직 볼 수 있는 프로젝트가 없어요. 관리자에게 공유를 요청하세요.")
                        .font(ObFont.footnote)
                        .foregroundStyle(Ob.text3)
                        .padding(.horizontal, ObSpace.md)
                        .padding(.vertical, ObSpace.sm)
                }
            }
        }
    }

    private func submitProject() {
        let name = projectName.trimmingCharacters(in: .whitespacesAndNewlines)
        addingProject = false
        projectName = ""
        guard !name.isEmpty else { return }
        let color = ProjectColor.allCases[(store.openProjects.count + 6) % ProjectColor.allCases.count]
        Task {
            if let p = await store.createProject(name: name, color: color) {
                router.open(.project(p.id))
            }
        }
    }

    // MARK: upcoming fixed commitments

    private func events(_ c: SidebarCounts) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionLabel("다가오는 일정")
                .padding(.horizontal, ObSpace.md)
                .padding(.bottom, ObSpace.xs)
            ForEach(c.events.prefix(SidebarCounts.eventCap), id: \.task.id) { e in
                Button {
                    withAnimation(ObMotion.enter) { router.sidebarOpen = false }
                    router.openTask(e.task.id)
                } label: {
                    HStack(spacing: ObSpace.md) {
                        Text(e.task.title)
                            .font(ObFont.body)
                            .foregroundStyle(Ob.text)
                            .lineLimit(1)
                        Spacer(minLength: ObSpace.sm)
                        Text(e.label)
                            .font(ObFont.footnote)
                            .foregroundStyle(Ob.text3)
                    }
                    .padding(.horizontal, ObSpace.md)
                    .frame(height: ObSize.row)
                }
                .buttonStyle(.obRow)
            }
            if c.events.count > SidebarCounts.eventCap {
                Button {
                    router.open(.upcoming)
                } label: {
                    Text("외 \(c.events.count - SidebarCounts.eventCap)개 더 보기")
                        .font(ObFont.body)
                        .foregroundStyle(Ob.text3)
                        .padding(.horizontal, ObSpace.md)
                        .frame(maxWidth: .infinity, minHeight: ObSize.row, alignment: .leading)
                }
                .buttonStyle(.obRow)
            }
        }
    }

    // MARK: account

    @AppStorage("obelisk-theme", store: AppGroup.defaults) private var theme: ThemePref = .system

    /// The account row (web Sidebar footer): opens the account popover above it.
    private var account: some View {
        VStack(spacing: 0) {
            Hairline()
            Button {
                accountOpen.toggle()
            } label: {
                HStack(spacing: ObSpace.md) {
                    Avatar(name: store.user?.name ?? "?", size: 32)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(store.user?.name ?? "계정")
                            .font(ObFont.body.weight(.medium))
                            .foregroundStyle(Ob.text)
                            .lineLimit(1)
                        Text(store.user?.email ?? "")
                            .font(ObFont.footnote)
                            .foregroundStyle(Ob.text3)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "ellipsis")
                        .foregroundStyle(Ob.text3)
                }
                .padding(.horizontal, ObSpace.sm)
                .frame(height: 48)
                // Filled while its popover is open (web aria-expanded).
                .background(accountOpen ? Ob.surface2 : .clear, in: RoundedRectangle(cornerRadius: ObRadius.md, style: .continuous))
                .animation(ObMotion.fast, value: accountOpen)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .padding(ObSpace.sm)
            .anchorPreference(key: AccountAnchorKey.self, value: .bounds) { $0 }
            .accessibilityLabel("계정 메뉴")
            .accessibilityAddTraits(accountOpen ? .isSelected : [])
        }
    }

    /// The account popover (web Popover width 260 under the account button, flipped above it): 설정 · AI 연결
    /// · 서버 관리, the theme, 로그아웃. Pops in (opacity 0 → 1, 4pt down, --dur --ease-out) and goes at once.
    @ViewBuilder
    private func accountPopover(_ anchor: Anchor<CGRect>?) -> some View {
        if accountOpen, let anchor {
            GeometryReader { proxy in
                let row = proxy[anchor]
                ZStack(alignment: .bottomLeading) {
                    // A tap anywhere else closes it.
                    Color.clear
                        .contentShape(Rectangle())
                        .onTapGesture { accountOpen = false }
                        .accessibilityHidden(true)
                    AccountMenu(
                        theme: theme,
                        admin: store.user?.isAdmin == true,
                        pick: { pick in
                            switch pick {
                            case .settings:
                                accountOpen = false
                                router.openSettings()
                            case .ai:
                                accountOpen = false
                                router.openSettings(.ai)
                            case .admin:
                                accountOpen = false
                                router.openSettings(.admin)
                            case let .theme(t):
                                ThemeSwitch.apply(t)
                            case .logout:
                                accountOpen = false
                                Task { await store.logout() }
                            }
                        }
                    )
                    .frame(width: min(260, proxy.size.width - 16))
                    .padding(.leading, max(8, row.minX + ObSpace.sm))
                    .padding(.bottom, proxy.size.height - row.minY + 6)
                    .obEntrance(y: -4, ObMotion.pop)
                }
            }
        }
    }
}

private struct AccountAnchorKey: PreferenceKey {
    static let defaultValue: Anchor<CGRect>? = nil
    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) {
        value = nextValue() ?? value
    }
}

/// The account popover's items (web Sidebar account Popover).
private struct AccountMenu: View {
    enum Pick { case settings, ai, admin, theme(ThemePref), logout }

    var theme: ThemePref
    var admin: Bool
    var pick: (Pick) -> Void

    var body: some View {
        VStack(spacing: 0) {
            item("설정", "gearshape") { pick(.settings) }
            item("AI 연결", "link") { pick(.ai) }
            if admin { item("서버 관리", "shield") { pick(.admin) } }
            separator
            ThemeSegments(theme: theme) { pick(.theme($0)) }
                .padding(.horizontal, 4)
                .padding(.vertical, 2)
            separator
            item("로그아웃", "rectangle.portrait.and.arrow.right") { pick(.logout) }
        }
        .padding(6)
        .background(Ob.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        // --shadow-md: a hairline ring and a soft drop shadow (it floats).
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Ob.borderStrong, lineWidth: 1))
        .shadow(color: Color(lightRGBA: (0, 0, 0, 0.14), darkRGBA: (0, 0, 0, 0.9)), radius: 12, y: 8)
    }

    private var separator: some View {
        Rectangle()
            .fill(Ob.border)
            .frame(height: 1)
            .padding(.vertical, 6)
            .padding(.horizontal, 10)
    }

    private func item(_ title: String, _ symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: symbol)
                    .font(.system(size: 16))
                    .foregroundStyle(Ob.text2)
                    .frame(width: 22)
                Text(title)
                    .font(ObFont.body)
                    .foregroundStyle(Ob.text)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 10)
            .frame(minHeight: ObSize.control)
            .contentShape(Rectangle())
        }
        .buttonStyle(AccountItemStyle())
    }
}

/// Menu item press: the row fills with --surface-2 (web :hover / :active), --dur-fast.
private struct AccountItemStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? Ob.surface2 : .clear, in: RoundedRectangle(cornerRadius: ObRadius.md, style: .continuous))
            .animation(ObMotion.fast, value: configuration.isPressed)
    }
}

/// 라이트 · 다크 · 시스템 (web SegmentedControl full with an icon per theme): icon + label in each segment; the
/// picked one is a raised white (dark: 14% white) capsule with a hairline ring. Colours change over --dur-fast;
/// nothing slides. The account popover lists them light first, 설정 › 일반 system first, as on the web.
struct ThemeSegments: View {
    var theme: ThemePref
    var options: [ThemePref] = [.light, .dark, .system]
    var height: CGFloat = 34
    var choose: (ThemePref) -> Void

    private static let segmentBg = Color(lightRGBA: (255, 255, 255, 1), darkRGBA: (255, 255, 255, 0.14))

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options) { t in
                let on = t == theme
                Button {
                    Haptics.select()
                    choose(t)
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: t == .system ? "display" : t.symbol)
                            .font(.system(size: 13, weight: .medium))
                        Text(t.label)
                            .font(.system(size: 13, weight: .medium))
                            .lineLimit(1)
                    }
                    .foregroundStyle(on ? Ob.text : Ob.text2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background {
                        if on {
                            Capsule()
                                .fill(Self.segmentBg)
                                .overlay(Capsule().strokeBorder(Ob.border, lineWidth: 1))
                                .shadow(color: Color(lightRGBA: (0, 0, 0, 0.06), darkRGBA: (0, 0, 0, 0.4)), radius: 1, y: 1)
                        }
                    }
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t.label)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(3)
        .frame(height: height)
        .background(Ob.surface2, in: Capsule())
        .animation(ObMotion.fast, value: theme)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("테마")
    }
}
