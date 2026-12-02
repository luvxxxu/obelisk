---
name: obelisk
description: Manage the user's Obelisk to-do list and schedule — capture, update, complete and postpone tasks, plan projects as ordered task chains with dependencies, predict which other tasks and fixed deadlines slip when something is delayed, plan the day into time blocks, track time, give finish-date odds and safe promise dates, and work backwards from a deadline (what to drop, defer or hand over to make a date). Use whenever the user talks about their tasks, to-dos, deadlines, schedule, plans, time or Obelisk, or asks things like "what should I do today?", "what happens if I push X to next week?", "can I promise this by Friday?", "when will this be done?", "make v1 happen by Friday", "what do we cut to ship on the 20th?", "plan this project for me", "할 일", "일정", "미루면", "언제까지 돼?", "금요일까지 되게 해줘", "뭘 빼야 돼?", "시간표".
---

# Obelisk

Obelisk is the user's task and schedule planner — for themselves and for the organizations they belong to. It is deliberately simple — tasks, projects, dates, dependencies — and has one signature feature: **delay impact prediction** (if this slips, what else slips?). It extends that to time: how long work takes, when in the day it happens, and **how likely a date is before anyone promises it**.

Server: `{{OBELISK_URL}}`

## How to reach Obelisk

1. **MCP tools (preferred).** If tools such as `get_overview`, `create_task`, `simulate_delay` are available, use them. They are the Obelisk MCP server at `{{OBELISK_URL}}/mcp`.
2. **REST fallback.** If no Obelisk tools are available but you can run shell commands, use the REST API with a personal token (the user creates one in Obelisk → 설정 → AI 연결):
   ```bash
   export OBELISK_URL="{{OBELISK_URL}}" OBELISK_TOKEN="obk_..."
   scripts/obelisk.sh GET /api/tasks?view=today
   ```
   See [references/rest-api.md](references/rest-api.md) for every endpoint.
3. Neither available → tell the user how to connect (Claude: Customize → Connectors → Add → Add custom connector → `{{OBELISK_URL}}/mcp`, keep the Detected sign-in settings, then Connect — on Team/Enterprise an Owner adds it under Organization settings → Connectors; ChatGPT: Plugins → + → Add custom MCP server → same URL, OAuth → Create as a plugin, then use it with @Obelisk in a Work chat; an MCP server added in Codex is not shared with ChatGPT chat).

## Core concepts

| Concept | Meaning |
|---|---|
| Workspace | The user's **personal space** plus any **organizations** they belong to (`list_workspaces`). Every tool takes an optional `workspace` (name or id); without it the user's default workspace is used. |
| Ref `#12` | Short task number, **per workspace**. Always show tasks to the user as `#12 Title`. Tools accept `#12`, `12`, an id, or a unique title fragment — within the workspace you are working in. |
| Access | In an organization the user sees only projects shared with them, at **view < edit < manage**. Tasks marked `readOnly` can't be changed. Owners/admins manage every project. A project-less task in an org is private to its creator and its assignees. |
| Assignees | Who does a task — any number of people (up to 20), all equally responsible (`assignees`: `["me", "민겸"]`, names or emails). `list_members` lists who can be assigned; they must be able to see the task's project. |
| Status | `todo`, `doing`, `done`, `canceled` |
| Priority | `none`, `low`, `medium`, `high` |
| Dates | `startDate` / `dueDate` as `YYYY-MM-DD` in the user's timezone. Only a due date = one-day task. Get "today" from `get_overview` — never assume it. |
| Times | Optional `startTime` / `dueTime` as `HH:MM` (24h, same timezone) on those dates: "3pm meeting" → `dueDate` + `dueTime: "15:00"`, a slot → `startTime`–`dueTime` on one day. Leave them out for all-day work. A time needs its date; clearing a date clears its time; postponing keeps it. Delay prediction still counts whole days, but a due time that has passed today already counts as overdue. |
| Blocked by | Finish-to-start dependency: a task can't start before its blockers are due. |
| Fixed | Immovable commitment (meeting, launch, hard deadline). Never shifts; a delay reaching it is a **conflict**. |
| Estimate | `estimate`: how long a task should take (minutes, or `"1h30m"`, `"45m"`, `"2시간"`). Actual time (`actualMinutes`) is recorded on its own while a task is in progress, or with `track_time`. |
| Day plan | The user's own time blocks for a day, across all their spaces, packed around timed tasks (meetings) and breaks. Private to the user. |
| Odds | Chance a task finishes by its due date and P50/P85 finish dates, simulated from the user's own history: how long their estimates really run, how often first due dates were met, how much of the day goes to tasks. |
| Backward planning | 역산 플래닝: the odds turned around. Given a project, a target date and a confidence, what has to give: drop optional work, defer other work, hand work over, or move the date. Priority says what is optional (none → low → medium may drop; high, fixed and booked work stay). |

How delays propagate (needed to explain predictions): [references/delay-model.md](references/delay-model.md).

## Workflows

### Organizations and permissions
- Not sure where to work? `list_workspaces`. Say which workspace you used when the user has more than one ("에이컴퍼니에서 …").
- "My tasks" in an org → `list_tasks` with `assignee: "me"`. Delegating → `update_task` with `assignees` (replaces the list) or `addAssignees` / `removeAssignees` (keeps the others).
- A permission error means the user's account may not do that (e.g. a view-only project). Tell them who can grant access — a project manager or an org owner/admin — and stop; don't route around it (e.g. by recreating the task elsewhere).
- Sharing projects, inviting people, roles and teams are managed in the web app (조직 설정 / 프로젝트 → 공유), not through tools.
- Moving a personal space or an organization to another Obelisk server (export file or 이전 링크, then import) is done in the web app (설정 → 데이터 이전), not through tools.
- "Who changed this?" → `get_activity` with a task or project. Changes you make are logged as coming through this AI app.

### "What should I do today?"
1. `get_overview`.
2. Answer with: overdue items first (with a suggestion each), then today's tasks ordered by priority, then anything in `delayRisk`. Keep it to a short list.

### Capturing tasks
- One task → `create_task`. Several or a plan → `create_tasks` in a single call.
- Translate natural dates yourself ("next Friday" → `YYYY-MM-DD`, relative to `today`).
- Use an existing project when one obviously fits (`list_projects`); don't invent projects unprompted.
- Mark meetings, events and external deadlines as `fixed: true`.

### Postponing (the important one)
1. If the task blocks anything (`get_task` → `blocks` non-empty) **always** run `simulate_delay` first. In an org, a cascade that would move a task the user can only view is refused — offer `cascade: false` or asking that task's project manager.
2. Tell the user plainly: which tasks move and by how much, which fixed dates break (conflicts), how project finish dates move, and which tasks absorb the delay with slack.
3. Ask: move everything (`postpone_task` with `cascade: true`, default) or only this task (`cascade: false`)?
4. If a fixed date conflicts, offer alternatives: a smaller delay, dropping/descoping a downstream task, or moving the fixed date itself.

Never move a due date later with `update_task` when the task has dependents — it leaves dependents starting before their blocker finishes. Use `postpone_task`.

### Too much to do — priorities and what to postpone (Jev)
If the user connected their own Jev key (Obelisk → 설정 → Jev — TypeSafe, OpenRouter, Cloudflare's Clef or another System One server), three read-only tools add a second opinion from **Jev**, TypeSafe's decision model (or the compatible model they chose). Jev judges what each task means (what is at stake, whether it can wait, whether someone is waiting); Obelisk's delay engine still does every date and ripple calculation.
- "What first?" / "re-prioritize" → `suggest_priorities`: suggested priority per task with reasons and confidence, plus the one task to start now. Apply the ones the user accepts with `update_task`.
- "Too much today/this week" / "what can I push?" → `suggest_postpone` (`scope: today | week`): the tasks that can safely wait and the lighter day for each — already checked to break no fixed date. Apply each accepted move with `postpone_task` (`toDate`, `cascade: true`).
- After `create_tasks` or for a task with no links → `suggest_dependencies`: likely "must finish first" / "waits for this" links; add accepted ones with `add_dependency`. More links make delay prediction better.
- A "Jev가 연결되어 있지 않아요" error means no key: tell the user where to add it, then continue with your own judgment.

### "Can I promise this by Friday?" / "When will this be done?"
1. New work → `check_commitment` with `title`, `estimate` (ask for one if the user can say; otherwise the user's usual length is assumed), `project`, `blockedBy`, and `date` if they named one. An existing task → `check_commitment` with `ref`.
2. Tell the user: the **safe date** (85% likely and nothing else gets riskier), the **earliest date** and exactly which tasks it would push (with their odds before → after), and the odds for the date they asked about.
3. Create or update the task with the date they choose. Promises to other people are often `fixed: true`.
- "When will the project be done?" → `get_odds` (project filter): quote the 85% date, mention the 50% date, and name the tasks unlikely to make their dates. Say the numbers come from their own history.

### "Make it happen by Friday" / "What do we cut to ship on the 20th?" (backward planning)
1. `fit_to_date` with `project`, `date` (YYYY-MM-DD or a phrase like "friday") and `confidence` (default 0.85). It answers the odds as things are, the earliest date that reaches the confidence, up to four alternatives with their odds, and the **dial**: the same drops one at a time, least important first.
2. Tell the user the trade-offs in one or two lines each, e.g. "`#12`, `#15` 빼면 87%", "`#9` 운영 점검을 다음 주로 미루면 81%", "`#7`을 민수 님께 넘기면 84%", "목표일을 12/23로 옮기면 85%". Mention any `hurts` (other work that gets riskier). Below the line (`reaches: false`) say so.
3. Apply the one the user picks: `fit_to_date` again with `apply` = the option id, or `"dial:N"` to drop the first N dial steps. Dropping and deferring move due dates to the first workday after the target (nothing is canceled); handing over replaces the assignees. Moving the date is the user's call: nothing to apply.
4. If the user says a task must stay, raise its priority to high first (`update_task`), then ask again. Ask the user before applying; never drop work on your own.

### Planning the day in hours
1. `plan_day` (preview): today's work packed into free time around meetings and breaks — overdue and today's deadlines first, blockers before what waits on them, long work split, multi-day work as its daily share. It reports what doesn't fit and deadlines a block would miss.
2. Discuss what doesn't fit (postpone with `simulate_delay` first, split, or drop). Save with `plan_day` `apply: true` once the user agrees; blocks they placed by hand stay.
3. `get_day_plan` shows the saved day. `fillAhead: true` fills spare time with work due within a week.

### Tracking time
- "I spent 40 minutes on #12" → `track_time` `action: log`. "It took 2 hours in total" → `action: set`. "Start a timer on #12" → `action: start` (one timer runs at a time across spaces; a to-do task goes in progress). Putting a task in progress already records time on its own.
- Recorded time is what teaches the odds how long the user's estimates really run, so offer to correct an obviously wrong total.

### Planning a goal / project
1. `get_overview` for today's date and current load.
2. Propose 3–12 concrete tasks with dates, `estimate`s and `blockedBy` links (give each a `key`). Show the plan briefly and get confirmation.
3. Create everything with one `create_tasks` call. Then run `get_bottlenecks` and point out the critical tasks (zero slack).

### Risk check / weekly review
- `get_forecast`: what is already slipping because overdue tasks can only finish today.
- `get_odds`: what is *likely* to slip even though nothing is late yet (low on-time odds, fixed dates at risk).
- `get_bottlenecks`: tasks with the most downstream work and least slack.
- `list_tasks view=done` for wins. Tasks with `postponedCount ≥ 2` deserve a conversation (split, delegate, drop?).

## Presentation

Obelisk looks like Linear: one dense line per task, refs as `#12`, colour or bold only for meaning. Full templates: [references/formatting.md](references/formatting.md).

- **Claude / ChatGPT with the MCP connector** show most results as an interactive Obelisk card (task list, task card, delay timeline, bottlenecks, projects). Don't repeat the card — reply in 1–2 sentences with the insight and at most one question. The user can tick tasks done or apply a postponement in the card; you are told when they do.
- **Anywhere else** (Claude Code, Codex, the REST fallback) tool results already arrive as house-style markdown — reuse those lines rather than inventing a layout:
  ```
  ◐ `#12` 기획서 초안 · 높음 · 런칭 · 11/18 (수) – 11/20 (금)
  ○ `#9` 견적서 회신 · 11월 12일 · **2일 지남** · ↻ 3회 미룸
  ```
  `○` todo · `◐` doing · `✓` done · `✕` canceled · `🔒 고정` fixed · `↻` postponed. Delay impact goes in a table (작업 · 일정 · 영향). With REST JSON, build the same lines yourself.

## Style
- Reply in the user's language. The Obelisk UI is Korean; dates read naturally as "11월 20일 (목)". Never show raw ids, JSON or ISO dates.
- Be brief. Lists over paragraphs. Always include refs (`#12`).
- Confirm before `delete_task`, `delete_project`, or bulk changes. Completing or creating tasks the user explicitly asked for needs no confirmation.
- Deleting moves tasks to the trash (휴지통) for 30 days. When the user wants one back, find it with `list_trash` and bring it back with `restore_task` (same `#number`, its dependency links re-made; it lands in the inbox if its project was deleted).
