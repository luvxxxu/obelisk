/**
 * Smoke test for backward planning (역산 플래닝, the Scope Dial).
 *   bun scripts/fit-smoke.ts [baseUrl]
 * Signs up throwaway accounts (needs SIGNUP_MODE=open): a personal space, then an organization with
 * a view-only and an editing teammate. Covers the REST API, applying and undoing, stale changes,
 * permissions, handing work over, and the MCP tool.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { describeActivity } from '@obelisk/core';

const BASE = (process.argv[2] ?? 'http://localhost:4000').replace(/\/$/, '');
let failures = 0;

function check(cond: unknown, label: string) {
  if (cond) console.log(`  ✓ ${label}`);
  else {
    failures++;
    console.log(`  ✗ ${label}`);
  }
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: any,
  ) {
    super(`${status} ${JSON.stringify(body)}`);
  }
}

class Browser {
  cookie = '';
  workspace?: string;
  async api(method: string, path: string, body?: unknown) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(this.cookie ? { cookie: this.cookie, 'x-obelisk-client': 'web' } : {}),
        ...(this.workspace ? { 'x-obelisk-workspace': this.workspace } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {}
    if (!res.ok) throw new HttpError(res.status, json ?? text);
    return json;
  }
  async status(method: string, path: string, body?: unknown) {
    try {
      await this.api(method, path, body);
      return 200;
    } catch (e) {
      if (e instanceof HttpError) return e.status;
      throw e;
    }
  }
}

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const stamp = Date.now();
const reverse = (changes: any[]) => changes.map((c) => ({ ...c, from: c.to, to: c.from }));

console.log(`backward planning smoke → ${BASE}`);

// ───────────────────────────── personal space

console.log('personal space');
const me = new Browser();
await me.api('POST', '/api/auth/signup', { email: `fit-${stamp}@example.test`, password: 'fit-smoke-1234', name: '역산 테스트', timezone: 'Asia/Seoul' });
// Every day 9–18, so the run doesn't depend on the weekday or the hour it starts.
await me.api('PUT', '/api/auth/me/work-hours', { days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:55', breaks: [], focus: 0.5, defaultEstimate: 60 });
const today: string = (await me.api('GET', '/api/bootstrap')).today;
const target = addDays(today, 4);
const launch = (await me.api('POST', '/api/projects', { name: '출시' })).project;
const other = (await me.api('POST', '/api/projects', { name: '운영' })).project;
// About ten days of work due in four: four must-haves, four low, four none.
const prios = [3, 3, 3, 3, 1, 1, 1, 1, 0, 0, 0, 0];
const made: any[] = [];
for (const [i, priority] of prios.entries()) {
  made.push((await me.api('POST', '/api/tasks', { title: `출시 작업 ${i + 1}`, projectId: launch.id, dueDate: target, estimateMinutes: 480, priority })).task);
}
const later = (await me.api('POST', '/api/tasks', { title: '출시 뒤 회고', projectId: launch.id, dueDate: addDays(target, 10), estimateMinutes: 60 })).task;
const undated = (await me.api('POST', '/api/tasks', { title: '릴리스 노트', projectId: launch.id, estimateMinutes: 60, priority: 2 })).task;
const ops = (await me.api('POST', '/api/tasks', { title: '운영 점검', projectId: other.id, dueDate: addDays(today, 1), estimateMinutes: 600 })).task;
const prio = new Map(made.map((t) => [t.id, t.priority]));

const q = `/api/projects/${launch.id}/fit?date=${target}&confidence=0.85`;
const t0 = performance.now();
let r = (await me.api('GET', q)).report;
console.log(`    (${Math.round(performance.now() - t0)}ms, P ${r.probability} → ${r.ladder.at(-1).probability}, ${r.ladder.length - 1} steps, ${r.options.map((o: any) => o.kind).join('/')})`);
check(r.target === target && r.confidence === 0.85, 'answers for the asked date and confidence');
check(r.scope.open === 13 && r.laterIds.includes(later.id), 'scope: work dated by the target and undated; later work out');
check(r.tasks.some((t: any) => t.taskId === undated.id), 'undated work counts toward the target');
check(!r.fits && r.probability < 0.85, 'ten days of work in four does not fit');
const tiers = r.ladder.slice(1).map((s: any) => Math.max(...s.taskIds.map((id: string) => prio.get(id) ?? 2)));
check(r.ladder.length > 2 && tiers.every((t: number, i: number) => i === 0 || t >= tiers[i - 1]), 'the dial drops none, then low, then medium');
check(r.ladder.every((s: any) => s.taskIds.every((id: string) => prio.get(id) !== 3)), 'high priority never drops');
check(r.tasks.filter((t: any) => prio.get(t.taskId) === 3).every((t: any) => t.role === 'high'), 'high priority work is marked as staying');
const drop = r.options.find((o: any) => o.kind === 'drop');
const date = r.options.find((o: any) => o.kind === 'date');
check(drop && drop.changes.every((c: any) => c.to > target && (c.from === target || c.from === null)), 'drop option moves due dates past the target');
check(date && date.date > target && date.probability >= 0.85, 'date option: the earliest date that reaches 85%');
const defer = r.options.find((o: any) => o.kind === 'defer');
check(!defer || defer.changes.every((c: any) => c.taskId === ops.id), 'defer only touches other projects’ work');
check(!r.options.some((o: any) => o.kind === 'assign'), 'no hand-over in a personal space');
const again = (await me.api('GET', q)).report;
check(JSON.stringify(again.ladder.map((s: any) => s.taskIds)) === JSON.stringify(r.ladder.map((s: any) => s.taskIds)), 'same day, same dial');

check((await me.status('GET', `/api/projects/${launch.id}/fit?date=${addDays(today, -1)}`)) === 400, 'a past date is refused');
check((await me.status('GET', `/api/projects/${launch.id}/fit?date=${target}&confidence=1.5`)) === 400, 'a confidence above 99% is refused');
check((await me.status('GET', `/api/projects/00000000-0000-4000-8000-000000000000/fit?date=${target}`)) === 404, 'an unknown project is 404');

console.log('applying');
const dial = r.enough ?? r.ladder.length - 1;
const dialChanges = r.ladder.slice(1, dial + 1).flatMap((s: any) => s.changes);
const applied = await me.api('POST', `/api/projects/${launch.id}/fit/apply`, { date: target, confidence: 0.85, changes: dialChanges });
check(applied.tasks.length === dialChanges.length && applied.tasks.every((t: any) => t.dueDate > target), 'the dial’s drops move past the target');
check(applied.tasks.every((t: any) => t.postponedCount === 0), 'a planned move does not count as a postponement');
const log = (await me.api('GET', `/api/tasks/${dialChanges[0].taskId}/activity`)).activity;
check(log.some((e: any) => describeActivity(e).includes('역산 플래닝')), 'the activity log says backward planning moved it');
r = (await me.api('GET', q)).report;
check(dialChanges.every((c: any) => r.laterIds.includes(c.taskId)), 'dropped work reads as out of scope next time');
check(r.probability >= (again.ladder[dial].probability - 0.1), 'the odds after applying match the dial');
check((await me.status('POST', `/api/projects/${launch.id}/fit/apply`, { date: target, confidence: 0.85, changes: dialChanges })) === 409, 'applying the same changes twice is a conflict');
check(
  (await me.status('POST', `/api/projects/${launch.id}/fit/apply`, { date: target, confidence: 0.85, changes: [{ kind: 'drop', taskId: ops.id, from: ops.dueDate, to: addDays(target, 1) }] })) === 400,
  'drop is only for the project’s own work',
);
const undo = await me.api('POST', `/api/projects/${launch.id}/fit/apply`, { date: target, confidence: 0.85, changes: reverse(dialChanges), undo: true });
check(undo.tasks.every((t: any) => t.dueDate === (t.id === undated.id ? null : target)), 'undo puts every date back');
const log2 = (await me.api('GET', `/api/tasks/${dialChanges[0].taskId}/activity`)).activity;
check(log2.some((e: any) => describeActivity(e).includes('되돌림')), 'and the log says so');

// ───────────────────────────── organization

console.log('organization');
const ann = new Browser();
const bob = new Browser();
const cat = new Browser();
await ann.api('POST', '/api/auth/signup', { email: `fit-ann-${stamp}@example.test`, password: 'correct-horse', name: 'Ann', timezone: 'Asia/Seoul' });
await ann.api('PUT', '/api/auth/me/work-hours', { days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:55', breaks: [], focus: 0.5, defaultEstimate: 60 });
const { workspace: org } = await ann.api('POST', '/api/workspaces', { name: `역산 ${stamp}` });
ann.workspace = org.id;
const inv = await ann.api('POST', `/api/workspaces/${org.id}/invites`, { role: 'member', expiresInDays: 7, maxUses: 2 });
const token = inv.url.split('/invite/')[1];
const bobUser = (await bob.api('POST', '/api/auth/signup', { email: `fit-bob-${stamp}@example.test`, password: 'correct-horse', name: 'Bob', inviteToken: token, timezone: 'Asia/Seoul' })).user;
const catUser = (await cat.api('POST', '/api/auth/signup', { email: `fit-cat-${stamp}@example.test`, password: 'correct-horse', name: 'Cat', inviteToken: token, timezone: 'Asia/Seoul' })).user;
for (const b of [bob, cat]) {
  b.workspace = org.id;
  await b.api('PUT', '/api/auth/me/work-hours', { days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:55', breaks: [], focus: 0.5, defaultEstimate: 60 });
}
const annId = (await ann.api('GET', '/api/bootstrap')).user.id;
const proj = (await ann.api('POST', '/api/projects', { name: '팀 출시' })).project;
await ann.api('PUT', `/api/projects/${proj.id}/access`, { members: [{ userId: bobUser.id, level: 'view' }, { userId: catUser.id, level: 'edit' }] });
for (let i = 0; i < 6; i++) {
  await ann.api('POST', '/api/tasks', { title: `팀 작업 ${i + 1}`, projectId: proj.id, dueDate: target, estimateMinutes: 480, priority: 3, assigneeIds: [annId] });
}
const oq = `/api/projects/${proj.id}/fit?date=${target}`;
const ar = (await ann.api('GET', oq)).report;
const assign = ar.options.find((o: any) => o.kind === 'assign');
check(!ar.fits && assign, 'an overloaded owner gets a hand-over option');
check(assign?.changes.every((c: any) => c.to.length === 1 && c.to[0] === catUser.id), 'work goes to the teammate who can edit, not the viewer');
check(assign && assign.probability > ar.probability, 'handing over raises the odds');
const br = (await bob.api('GET', oq)).report;
check(br.tasks.every((t: any) => t.role === 'locked') && !br.options.some((o: any) => o.kind !== 'date'), 'a viewer sees the odds but nothing to change');
check((await bob.status('POST', `/api/projects/${proj.id}/fit/apply`, { date: target, confidence: 0.85, changes: assign.changes })) === 403, 'a viewer cannot apply');
const handed = await ann.api('POST', `/api/projects/${proj.id}/fit/apply`, { date: target, confidence: 0.85, changes: assign.changes });
check(handed.tasks.every((t: any) => t.assigneeIds.includes(catUser.id)), 'applying hands the work over');
check((await ann.api('GET', oq)).report.probability > ar.probability, 'and the odds go up');

// ───────────────────────────── MCP

console.log('MCP');
const tok = (await me.api('POST', '/api/tokens', { name: 'fit smoke' })).token as string;
const mcp = new Client({ name: 'fit-smoke', version: '1.0.0' });
await mcp.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { authorization: `Bearer ${tok}` } } }));
const tools = (await mcp.listTools()).tools.map((t) => t.name);
check(tools.includes('fit_to_date'), 'fit_to_date is listed');
const text = (res: any) => (res.content as any[]).map((c) => c.text ?? '').join('\n');
const f1 = await mcp.callTool({ name: 'fit_to_date', arguments: { project: '출시', date: target, confidence: 0.85 } });
const f1t = text(f1);
check(!f1.isError && f1t.includes('출시') && f1t.includes('85%'), 'fit_to_date answers for a project by name');
const sc = (f1 as any).structuredContent;
const mdrop = sc?.options?.find((o: any) => o.kind === 'drop');
check(mdrop && /#\d+/.test(f1t), 'options come with task refs and ids');
const f2 = await mcp.callTool({ name: 'fit_to_date', arguments: { project: '출시', date: target, confidence: 0.85, apply: mdrop.id } });
check(!f2.isError && text(f2).includes('적용'), 'apply by option id');
const after = (await me.api('GET', q)).report;
check(mdrop.changes.every((c: any) => after.laterIds.includes(c.taskId)), 'the applied option moved the work out');
const f3 = await mcp.callTool({ name: 'fit_to_date', arguments: { project: '출시', date: target, apply: 'drop-00000000' } });
check(f3.isError && text(f3).includes('다시'), 'an unknown option id asks to recompute');
const f4 = await mcp.callTool({ name: 'fit_to_date', arguments: { project: '출시', date: addDays(today, -3) } });
check(f4.isError, 'a past date is an error');
const f5 = await mcp.callTool({ name: 'fit_to_date', arguments: { project: '출시', date: 'friday' } });
check(!f5.isError, 'natural dates work ("friday")');
await mcp.close();

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
