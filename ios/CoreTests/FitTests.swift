import Foundation

// 역산 플래닝 (Shared/Models/FitModels.swift, Shared/Core/Fit.swift): decoding a GET /api/projects/:id/fit
// answer (trimmed from a real one, plus an assign option), the dial helpers, and the apply body's shape.

private let FIT_SAMPLE = #"""
{
 "report": {
  "today": "2026-12-03",
  "projectId": "194c53d6-5e70-4d0f-b464-5e625c14588b",
  "target": "2026-12-22",
  "confidence": 0.85,
  "runs": 240,
  "scope": {
   "open": 11,
   "done": 0,
   "later": 1,
   "estimated": 11,
   "remainingMinutes": 3660
  },
  "laterIds": [
   "70104995-53a0-4707-a6d4-1e948e80e83f"
  ],
  "probability": 0.05,
  "finish": {
   "p50": "2026-12-28",
   "p85": "2026-12-31",
   "p95": "2027-01-04"
  },
  "fits": false,
  "earliest": "2026-12-31",
  "tasks": [
   {
    "taskId": "d99664c6-b3d1-4d2d-baa4-d722286d2129",
    "priority": 0,
    "role": "droppable",
    "late": 0.95,
    "p85": "2026-12-31",
    "remainingMinutes": 240,
    "dropAt": 2
   },
   {
    "taskId": "70104995-53a0-4707-a6d4-1e948e80e83f",
    "priority": 0,
    "role": "droppable",
    "late": 0.8791666666666667,
    "p85": "2026-12-30",
    "remainingMinutes": 300,
    "dropAt": 1
   },
   {
    "taskId": "ac86c2c9-3a8c-4f9f-b079-8874198365d7",
    "priority": 0,
    "role": "droppable",
    "late": 0.7166666666666667,
    "p85": "2026-12-29",
    "remainingMinutes": 240,
    "dropAt": 3
   }
  ],
  "ladder": [
   {
    "taskIds": [],
    "changes": [],
    "probability": 0.05,
    "finish": {
     "p50": "2026-12-28",
     "p85": "2026-12-31",
     "p95": "2027-01-04"
    },
    "curve": [
     15,
     19,
     20,
     20
    ]
   },
   {
    "taskIds": [
     "70104995-53a0-4707-a6d4-1e948e80e83f"
    ],
    "changes": [
     {
      "kind": "drop",
      "taskId": "70104995-53a0-4707-a6d4-1e948e80e83f",
      "from": "2026-12-08",
      "to": "2026-12-23"
     }
    ],
    "probability": 0.14583333333333334,
    "finish": {
     "p50": "2026-12-25",
     "p85": "2026-12-29",
     "p95": "2026-12-31"
    },
    "curve": [
     14,
     15,
     18,
     19
    ]
   },
   {
    "taskIds": [
     "d99664c6-b3d1-4d2d-baa4-d722286d2129"
    ],
    "changes": [
     {
      "kind": "drop",
      "taskId": "d99664c6-b3d1-4d2d-baa4-d722286d2129",
      "from": null,
      "to": "2026-12-23"
     }
    ],
    "probability": 0.2833333333333333,
    "finish": {
     "p50": "2026-12-24",
     "p85": "2026-12-29",
     "p95": "2026-12-31"
    },
    "curve": [
     13,
     15,
     15,
     18
    ]
   }
  ],
  "enough": 2,
  "options": [
   {
    "id": "drop-236cccea",
    "kind": "drop",
    "changes": [
     {
      "kind": "drop",
      "taskId": "da161324-8bd6-4e13-a1ed-5b9101fb1ec6",
      "from": "2026-12-08",
      "to": "2026-12-23"
     },
     {
      "kind": "drop",
      "taskId": "d99664c6-b3d1-4d2d-baa4-d722286d2129",
      "from": null,
      "to": "2026-12-23"
     }
    ],
    "date": null,
    "probability": 0.9166666666666666,
    "reaches": true,
    "finish": {
     "p50": "2026-12-18",
     "p85": "2026-12-22",
     "p95": "2026-12-23"
    },
    "harmed": [],
    "cost": 14.8
   },
   {
    "id": "defer-d270a41d",
    "kind": "defer",
    "changes": [
     {
      "kind": "defer",
      "taskId": "0b58e9c1-99e8-496e-a0da-4cb49f018594",
      "from": "2026-11-26",
      "to": "2026-12-23"
     }
    ],
    "date": null,
    "probability": 0.1125,
    "reaches": false,
    "finish": {
     "p50": "2026-12-25",
     "p85": "2026-12-30",
     "p95": "2027-01-01"
    },
    "harmed": [
     {
      "taskId": "0b58e9c1-99e8-496e-a0da-4cb49f018594",
      "kind": "late",
      "before": 0.8,
      "after": 0.6
     }
    ],
    "cost": 28.4
   },
   {
    "id": "assign-0f0f0f0f",
    "kind": "assign",
    "changes": [
     {
      "kind": "assign",
      "taskId": "d99664c6-b3d1-4d2d-baa4-d722286d2129",
      "from": [
       "4fdc53a8-1af8-43a1-acc7-a1c38b5fe7dc"
      ],
      "to": []
     }
    ],
    "date": null,
    "probability": 0.5,
    "reaches": false,
    "finish": {
     "p50": "2026-12-20",
     "p85": null,
     "p95": null
    },
    "harmed": [
     {
      "taskId": "70104995-53a0-4707-a6d4-1e948e80e83f",
      "kind": "conflict",
      "before": 0.1,
      "after": 0.3
     }
    ],
    "cost": 3
   },
   {
    "id": "date-1dce0ddc",
    "kind": "date",
    "changes": [],
    "date": "2026-12-31",
    "probability": 0.9,
    "reaches": true,
    "finish": {
     "p50": "2026-12-28",
     "p85": "2026-12-31",
     "p95": "2027-01-04"
    },
    "harmed": [],
    "cost": 15.5
   }
  ]
 }
}
"""#

func runFitTests() {
    describe("fit") {
        test("decodes a report") {
            let r = try JSONDecoder().decode(FitResponse.self, from: Data(FIT_SAMPLE.utf8)).report
            expectEqual(r.target, "2026-12-22")
            expectEqual(r.confidence, 0.85)
            expectEqual(r.scope.later, 1)
            expectEqual(r.laterIds.count, 1)
            expectFalse(r.fits)
            expectEqual(r.earliest, "2026-12-31")
            expectEqual(r.enough, 2)
            expectEqual(r.ladder.count, 3)
            expectEqual(r.ladder[0].taskIds, [])
            expectEqual(r.ladder[2].changes[0].from, nil)
            expectEqual(r.ladder[2].changes[0].to, "2026-12-23")
            expectEqual(r.tasks[0].role, .droppable)
            expectEqual(r.tasks[0].dropAt, 2)
            expectEqual(r.options.map(\.kind), [.drop, .defer, .assign, .date])
            expectEqual(r.options[1].harmed[0].kind, .late)
            expectEqual(r.options[2].changes[0].kind, .assign)
            expectEqual(r.options[2].changes[0].fromIds, ["4fdc53a8-1af8-43a1-acc7-a1c38b5fe7dc"])
            expectEqual(r.options[2].changes[0].toIds, [])
            expectEqual(r.options[2].finish.p85, nil)
            expectEqual(r.options[3].date, "2026-12-31")
            expectTrue(r.options[3].changes.isEmpty)
        }

        test("dial positions") {
            let r = try JSONDecoder().decode(FitResponse.self, from: Data(FIT_SAMPLE.utf8)).report
            expectTrue(fitDialChanges(r, 0).isEmpty)
            expectEqual(fitDialChanges(r, 1).map(\.taskId), ["70104995-53a0-4707-a6d4-1e948e80e83f"])
            expectEqual(fitDialChanges(r, 2).count, 2)
            expectEqual(fitDialChanges(r, 9).count, 2, "clamped to the ladder")
            expectEqual(fitDialDropped(r, 2), ["70104995-53a0-4707-a6d4-1e948e80e83f", "d99664c6-b3d1-4d2d-baa4-d722286d2129"])
            expectEqual(fitDialValueText(0, 0.43), "그대로 · 43%")
            expectEqual(fitDialValueText(3, 0.86), "3단계 · 86%")
        }

        test("undo swaps from and to; the body keeps nulls") {
            let drop = FitChange(kind: .drop, taskId: "a", from: nil, to: "2026-12-23")
            let assign = FitChange(assign: "b", from: ["u1"], to: ["u2", "u3"])
            let back = reverseFitChanges([drop, assign])
            expectEqual(back[0].from, "2026-12-23")
            expectEqual(back[0].to, nil)
            expectEqual(back[1].fromIds, ["u2", "u3"])
            expectEqual(back[1].toIds, ["u1"])
            let enc = JSONEncoder()
            enc.outputFormatting = .sortedKeys
            let body = FitApplyInput(date: "2026-12-22", confidence: 0.85, changes: back, undo: true)
            let json = String(decoding: try enc.encode(body), as: UTF8.self)
            expectContains(json, #"{"from":"2026-12-23","kind":"drop","taskId":"a","to":null}"#)
            expectContains(json, #"{"from":["u2","u3"],"kind":"assign","taskId":"b","to":["u1"]}"#)
            expectContains(json, #""undo":true"#)
            let again = try JSONDecoder().decode(FitApplyInput.self, from: Data(json.utf8))
            expectEqual(again.changes, back)
        }

        test("helpers") {
            expectEqual(fitDefaultTarget(["2026-12-08", nil, "2026-12-05"], "2026-12-03"), "2026-12-08")
            expectEqual(fitDefaultTarget(["2026-11-30"], "2026-12-03"), "2026-12-10")
            expectEqual(fitDefaultTarget([nil], "2026-12-03"), "2026-12-10")
            expectEqual(monthDayKo("2026-12-08"), "12/8")
            expectEqual(fitChangedTaskIds([
                FitChange(kind: .drop, taskId: "a", from: nil, to: "x"),
                FitChange(kind: .defer, taskId: "a", from: nil, to: "x"),
                FitChange(kind: .drop, taskId: "b", from: nil, to: "x"),
            ]), ["a", "b"])
            expectEqual(fitOddsAt([1, 2, 3, 4], 2), 0.5)
            expectEqual(FitOptionKind.assign.labelKo, "담당자 바꾸기")
            expectEqual(FIT_CONFIDENCES.map(percentKo), ["70%", "80%", "85%", "90%", "95%"])
        }
    }
}
