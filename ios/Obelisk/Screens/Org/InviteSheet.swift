import SwiftUI

/// An organization invite link (web app/invite/[token]): who invites you where and with which role,
/// then join. Expired, revoked and used-up links say so; if you're already in, it just opens it.
struct InviteSheet: View {
    var token: String

    @Environment(AppStore.self) private var store
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss
    @State private var invite: InvitePreview?
    /// A claim link (obr_…) of an imported organization: the reserved place it joins as.
    @State private var reservation: Reservation?
    @State private var error: String?
    @State private var busy = false

    private struct Reservation: Decodable, Hashable {
        var name: String
        var email: String
    }

    /// `invite.reservation` is read here too (InvitePreview doesn't carry it).
    private struct Response: Decodable {
        var invite: InvitePreview
        var reservation: Reservation?

        private enum Keys: String, CodingKey { case invite }
        private enum InviteKeys: String, CodingKey { case reservation }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            invite = try c.decode(InvitePreview.self, forKey: .invite)
            reservation = try c.nestedContainer(keyedBy: InviteKeys.self, forKey: .invite)
                .decodeIfPresent(Reservation.self, forKey: .reservation)
        }
    }

    private struct Accepted: Decodable { var workspaceId: String }

    private var path: String {
        "/api/invites/\(token.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(["/"])) ?? token)"
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                Group {
                    if let invite {
                        content(invite)
                    } else if let error {
                        failure(error)
                    } else {
                        ObSpinner()
                            .frame(maxWidth: .infinity, minHeight: 240)
                    }
                }
                .padding(.horizontal, ObSpace.xl)
                .padding(.top, ObSpace.xl)
                .padding(.bottom, ObSpace.xxl)
            }
            .obPage()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("닫기") { dismiss() }
                }
            }
        }
        .task(id: token) { await load() }
    }

    // MARK: states

    private func failure(_ message: String) -> some View {
        VStack(spacing: ObSpace.lg) {
            LogoMark(size: 28)
            VStack(spacing: ObSpace.sm) {
                Text("초대 링크를 열 수 없어요")
                    .font(ObFont.title3)
                    .foregroundStyle(Ob.text)
                Text(message)
                    .font(ObFont.sub)
                    .foregroundStyle(Ob.text3)
                    .multilineTextAlignment(.center)
            }
            Button("Obelisk로 가기") { dismiss() }
                .buttonStyle(.ob(.outline, size: .large, fullWidth: true))
                .padding(.top, ObSpace.sm)
        }
        .frame(maxWidth: .infinity)
    }

    private func content(_ inv: InvitePreview) -> some View {
        VStack(spacing: ObSpace.xl) {
            VStack(spacing: ObSpace.md) {
                OrgSpaceMark(kind: .org, name: inv.workspace.name, size: 52)
                VStack(spacing: ObSpace.xs) {
                    Text(inv.invitedBy.map { "\($0)님의 초대" } ?? "조직 초대")
                        .font(ObFont.footnote.weight(.medium))
                        .foregroundStyle(Ob.text3)
                    Text(inv.workspace.name)
                        .font(ObFont.title2)
                        .foregroundStyle(Ob.text)
                        .multilineTextAlignment(.center)
                        .accessibilityAddTraits(.isHeader)
                    Text("멤버 \(inv.workspace.memberCount)명 · \(inv.role.labelKo)로 참여해요")
                        .font(ObFont.sub)
                        .foregroundStyle(Ob.text2)
                    if let r = reservation {
                        Text(verbatim: "\(r.name)(\(r.email)) 자리로 합류해요. 맡던 작업과 프로젝트 권한을 그대로 이어받아요.")
                            .font(ObFont.footnote)
                            .foregroundStyle(Ob.text2)
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.top, ObSpace.xs)
                    }
                }
            }

            if let error {
                VStack(alignment: .leading, spacing: 2) {
                    Label("참여하지 못했어요", systemImage: "exclamationmark.circle")
                        .font(ObFont.sub.weight(.semibold))
                        .foregroundStyle(Ob.dangerText)
                    Text(error)
                        .font(ObFont.footnote)
                        .foregroundStyle(Ob.dangerText)
                        .padding(.leading, 26)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .obCallout(.danger)
            }

            action(inv)

            OrgNotes(lines: (reservation == nil ? [] : [
                inv.alreadyMember == true
                    ? "이미 이 조직의 멤버예요. 지금 역할은 그대로 두고 이 자리의 작업과 권한만 이어받아요. 링크는 한 번만 쓸 수 있어요."
                    : "이 링크는 한 번만 쓸 수 있어요. 지금 로그인한 계정으로 자리를 채워요.",
            ]) + [
                "공유받은 프로젝트만 볼 수 있어요. 내 개인 공간은 그대로 나만 봐요.",
                "연결한 AI도 이 조직에서 내 권한만큼만 일해요.",
            ])
            .padding(.top, ObSpace.sm)
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder
    private func action(_ inv: InvitePreview) -> some View {
        // A claim link still hands its place over to someone already in (their tasks and grants).
        let takeOver = reservation != nil && inv.alreadyMember == true
        if inv.alreadyMember == true, reservation == nil {
            Button("이미 멤버예요 · 열기") { open(inv.workspace.id) }
                .buttonStyle(.ob(.primary, size: .large, fullWidth: true))
        } else if !inv.valid {
            VStack(alignment: .leading, spacing: 2) {
                Label(reason(inv.reason), systemImage: "lock")
                    .font(ObFont.sub.weight(.semibold))
                    .foregroundStyle(Ob.warnText)
                Text("조직 관리자에게 새 링크를 요청하세요.")
                    .font(ObFont.footnote)
                    .foregroundStyle(Ob.warnText)
                    .padding(.leading, 26)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .obCallout(.warn)
        } else {
            Button {
                Task { await join() }
            } label: {
                if busy {
                    HStack(spacing: ObSpace.sm) {
                        ObSpinner().foregroundStyle(Ob.onPrimary)
                        Text(takeOver ? "이어받는 중…" : "참여하는 중…")
                    }
                } else {
                    Text(takeOver ? "이 자리 이어받기" : "\(inv.workspace.name)에 참여하기")
                }
            }
            .buttonStyle(.ob(.primary, size: .large, fullWidth: true))
            .disabled(busy)
        }
    }

    /// web REASON.
    private func reason(_ r: String?) -> String {
        switch r {
        case "expired": "기한이 지난 초대 링크예요."
        case "revoked": "관리자가 취소한 초대 링크예요."
        case "used_up": "사용 횟수가 모두 끝난 초대 링크예요."
        default: "사용할 수 없는 초대 링크예요."
        }
    }

    // MARK: actions

    private func load() async {
        // Another link opened while this sheet is up arrives as a new token in the same sheet.
        invite = nil
        reservation = nil
        error = nil
        busy = false
        do {
            let r: Response = try await API.shared.get(path)
            reservation = r.reservation
            invite = r.invite
        } catch is CancellationError {
            return
        } catch {
            self.error = (error as? LocalizedError)?.errorDescription ?? "초대 링크를 열 수 없어요"
        }
    }

    private func join() async {
        busy = true
        error = nil
        do {
            let r: Accepted = try await API.shared.send(.post, "\(path)/accept")
            Haptics.success()
            open(r.workspaceId)
        } catch {
            if let e = error as? APIError, e.isUnauthorized {
                store.report(e)
                return
            }
            self.error = (error as? LocalizedError)?.errorDescription ?? "참여하지 못했어요"
            busy = false
        }
    }

    /// Opening another workspace replaces the shell, so the sheet goes first.
    private func open(_ workspaceId: String) {
        router.dismissSheet()
        router.path = NavigationPath()
        router.open(.home)
        Task { @MainActor in
            // Taking over a place in the open organization: switching would do nothing, so reload.
            if store.workspace?.id == workspaceId { await store.refresh() } else { await store.switchWorkspace(workspaceId) }
        }
    }
}
