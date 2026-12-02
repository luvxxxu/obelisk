import Foundation

// Port of the backward-planning types in packages/core/src/fit.ts (역산 플래닝, the Scope Dial):
// GET /api/projects/:id/fit answers "what has to give for this project to be done by that date?",
// POST /api/projects/:id/fit/apply applies a set of changes exactly as offered.

/// One change an option or a dial position stands for.
///
/// drop / defer move a task's due date past the target (`from`/`to` are due dates; nil = undated, and
/// `to` is nil only when undoing). assign replaces the whole assignee list (`fromIds`/`toIds`).
struct FitChange: Codable, Hashable, Sendable {
    enum Kind: String, Codable, Hashable, Sendable {
        case drop
        case `defer`
        case assign
    }

    var kind: Kind
    var taskId: String
    /// drop / defer: the due date before and after.
    var from: ISODate?
    var to: ISODate?
    /// assign: the assignee user ids before and after.
    var fromIds: [String] = []
    var toIds: [String] = []

    init(kind: Kind, taskId: String, from: ISODate?, to: ISODate?) {
        self.kind = kind
        self.taskId = taskId
        self.from = from
        self.to = to
    }

    init(assign taskId: String, from: [String], to: [String]) {
        kind = .assign
        self.taskId = taskId
        fromIds = from
        toIds = to
    }

    /// The change that puts this one back (실행 취소): from and to swapped.
    var reversed: FitChange {
        var r = self
        swap(&r.from, &r.to)
        swap(&r.fromIds, &r.toIds)
        return r
    }

    private enum CodingKeys: String, CodingKey { case kind, taskId, from, to }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decode(Kind.self, forKey: .kind)
        taskId = try c.decode(String.self, forKey: .taskId)
        if kind == .assign {
            fromIds = try c.decodeIfPresent([String].self, forKey: .from) ?? []
            toIds = try c.decodeIfPresent([String].self, forKey: .to) ?? []
        } else {
            from = try c.decodeIfPresent(String.self, forKey: .from)
            to = try c.decodeIfPresent(String.self, forKey: .to)
        }
    }

    /// The server's shape: dates as a string or null (never left out), people as arrays.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(kind, forKey: .kind)
        try c.encode(taskId, forKey: .taskId)
        if kind == .assign {
            try c.encode(fromIds, forKey: .from)
            try c.encode(toIds, forKey: .to)
        } else {
            if let from { try c.encode(from, forKey: .from) } else { try c.encodeNil(forKey: .from) }
            if let to { try c.encode(to, forKey: .to) } else { try c.encodeNil(forKey: .to) }
        }
    }
}

enum FitOptionKind: String, Codable, Hashable, Sendable {
    case drop
    case `defer`
    case assign
    case date
}

/// Why a scope task stays put (or that it may go).
enum FitTaskRole: String, Codable, Hashable, Sendable {
    case droppable, high, fixed, locked, needed, event
}

/// Other work that gets noticeably less likely to be on time (late) or more likely to conflict.
struct FitHarm: Codable, Hashable, Sendable {
    enum Kind: String, Codable, Hashable, Sendable { case late, conflict }
    var taskId: String
    var kind: Kind
    var before: Double
    var after: Double
}

struct FitOption: Codable, Hashable, Identifiable, Sendable {
    /// Stable for the same changes.
    var id: String
    var kind: FitOptionKind
    /// Empty for `.date`.
    var changes: [FitChange]
    /// `.date`: the earliest date that reaches the confidence.
    var date: ISODate?
    /// Chance the scope is done by the target with this change (by `date` for `.date`).
    var probability: Double
    var reaches: Bool
    var finish: DateOdds
    var harmed: [FitHarm]
    var cost: Double
}

/// One click of the dial: what it adds to the drop, and the odds after it.
struct FitStep: Codable, Hashable, Sendable {
    /// Tasks this step drops (one task and the scope work waiting on it). Empty for step 0, as is.
    var taskIds: [String]
    /// This step's changes; position k applies steps 1…k (`fitDialChanges`).
    var changes: [FitChange]
    var probability: Double
    var finish: DateOdds
    /// Finish quantiles in days from today (0, 1/40, …, 1).
    var curve: [Double]
}

struct FitTask: Codable, Hashable, Sendable {
    var taskId: String
    var priority: Priority
    var role: FitTaskRole
    /// Chance it is still open after the target, as things are.
    var late: Double
    var p85: ISODate?
    var remainingMinutes: Int
    /// The dial position that drops it (1-based), nil when the dial never does.
    var dropAt: Int?
}

struct FitScope: Codable, Hashable, Sendable {
    /// Open work in scope (dated by the target or undated).
    var open: Int
    var done: Int
    /// Open project work dated after the target: out of scope.
    var later: Int
    var estimated: Int
    var remainingMinutes: Int
}

struct FitReport: Codable, Hashable, Sendable {
    var today: ISODate
    var projectId: String
    var target: ISODate
    var confidence: Double
    var runs: Int
    var scope: FitScope
    var laterIds: [String]
    /// As things are.
    var probability: Double
    var finish: DateOdds
    /// Already at the confidence.
    var fits: Bool
    /// Earliest date the scope as it is reaches the confidence (nil: beyond the horizon).
    var earliest: ISODate?
    var tasks: [FitTask]
    /// The dial: step 0 is as is, each next step drops one more piece.
    var ladder: [FitStep]
    /// First dial position that reaches the confidence (0 = already), nil when none does.
    var enough: Int?
    /// At most one per kind, already sorted (the date last).
    var options: [FitOption]
}

/// GET /api/projects/:id/fit
struct FitResponse: Codable, Hashable, Sendable {
    var report: FitReport
}

/// POST /api/projects/:id/fit/apply
struct FitApplyInput: Codable, Hashable, Sendable {
    var date: ISODate
    var confidence: Double
    var changes: [FitChange]
    /// Putting an earlier apply back (실행 취소).
    var undo: Bool?
}
