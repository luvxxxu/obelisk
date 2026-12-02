import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  atLeast,
  canEditTask,
  fitToDate,
  percentKo,
  type FitApplyInput,
  type FitQuery,
  type FitReport,
  type Task,
} from '@obelisk/core';
import { and, count, eq, inArray } from 'drizzle-orm';
import type { AuthContext } from '../auth/auth.service';
import { InjectDb, type Db } from '../db/db.module';
import { projects, tasks } from '../db/schema';
import { AccessService, type Access } from '../workspace/access.service';
import { WorkspacesService } from '../workspace/workspaces.service';
import { OddsService } from './odds.service';
import { TasksService } from './tasks.service';

export interface FitContext {
  report: FitReport;
  project: { id: string; name: string };
  /** The open work the report talks about (refs and titles for MCP). */
  tasks: Task[];
  /** Who the report can hand work to (names for MCP). */
  people: { id: string; name: string }[];
}

/**
 * Backward planning (역산 플래닝): how a project gets done by a date at a confidence. The search is
 * packages/core/src/fit.ts; this decides whose view of the space it runs on, what the caller may
 * change, and applies a chosen set of changes as one transaction.
 */
@Injectable()
export class FitService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly odds: OddsService,
    private readonly tasks: TasksService,
    private readonly access: AccessService,
    private readonly workspaces: WorkspacesService,
  ) {}

  private async project(a: Access, projectId: string) {
    const row = await this.db.query.projects.findFirst({ where: and(eq(projects.id, projectId), eq(projects.workspaceId, a.workspaceId)) });
    if (!row || !atLeast(a.projectLevel(projectId), 'view')) throw new NotFoundException('프로젝트를 찾을 수 없습니다');
    return row;
  }

  async fit(auth: AuthContext, a: Access, projectId: string, q: FitQuery): Promise<FitContext> {
    const project = await this.project(a, projectId);
    const { input, active } = await this.odds.input(auth, a);
    if (q.date < input.today) throw new BadRequestException('목표일은 오늘이나 그 뒤로 정해 주세요');
    const [[done], members] = await Promise.all([
      this.db
        .select({ n: count() })
        .from(tasks)
        .where(and(eq(tasks.workspaceId, a.workspaceId), eq(tasks.projectId, projectId), eq(tasks.status, 'done'))),
      a.kind === 'org' ? this.workspaces.members(a.workspaceId) : Promise.resolve([]),
    ]);
    const locked = new Set(active.filter((t) => !canEditTask(t, a)).map((t) => t.id));
    // Organizations: anyone who can edit the project's work could take some of it.
    let assignable: string[] = [];
    if (a.kind === 'org') {
      const levels = await Promise.all(members.map(async (m) => [m.id, await this.access.levelsFor(a.workspaceId, m.id, m.role)] as const));
      assignable = levels.filter(([, l]) => atLeast(l.get(projectId) ?? null, 'edit')).map(([id]) => id);
      await this.odds.addPeople(input, assignable, a);
    }
    const report = fitToDate({
      odds: input,
      projectId,
      target: q.date,
      confidence: q.confidence,
      done: Number(done?.n ?? 0),
      locked,
      assignable,
    });
    return {
      report,
      project: { id: project.id, name: project.name },
      tasks: active,
      people: members.filter((m) => assignable.includes(m.id)).map((m) => ({ id: m.id, name: m.name })),
    };
  }

  /**
   * Apply changes exactly as offered (or put an earlier apply back). Every `from` must still hold:
   * if a task moved on in between, nothing is written and the caller recomputes.
   */
  async apply(a: Access, projectId: string, body: FitApplyInput): Promise<{ tasks: Task[] }> {
    await this.project(a, projectId);
    const ids = [...new Set(body.changes.map((c) => c.taskId))];
    if (ids.length !== body.changes.length) throw new BadRequestException('한 작업에는 변경을 하나만 적용할 수 있어요');
    const [m, d] = body.date.split('-').slice(1).map(Number);
    const note = { fit: body.undo ? '되돌림' : `${m}/${d}까지 ${percentKo(body.confidence)}`, fitProjectId: projectId };
    return this.db.transaction(async (tx) => {
      const rows = await tx.select().from(tasks).where(and(inArray(tasks.id, ids), eq(tasks.workspaceId, a.workspaceId)));
      const byId = new Map(rows.map((r) => [r.id, r]));
      const stale = () => new ConflictException('그 사이 작업이 바뀌었어요. 다시 계산한 결과를 확인해 주세요');
      for (const c of body.changes) {
        const row = byId.get(c.taskId);
        if (!row || (row.status !== 'todo' && row.status !== 'doing')) throw stale();
        if (c.kind === 'drop' && row.projectId !== projectId) throw new BadRequestException('빼기는 이 프로젝트의 작업에만 적용할 수 있어요');
        if (c.kind === 'assign') {
          const same = row.assigneeIds.length === c.from.length && row.assigneeIds.every((x) => c.from.includes(x));
          if (!same) throw stale();
        } else if (row.dueDate !== c.from) {
          throw stale();
        }
      }
      const out: Task[] = [];
      for (const c of body.changes) {
        if (c.kind === 'assign') {
          out.push(await this.tasks.update(a, c.taskId, { assigneeIds: c.to }, tx, { note }));
        } else {
          out.push(await this.tasks.update(a, c.taskId, { dueDate: c.to }, tx, { note, planned: true }));
        }
      }
      return { tasks: out };
    });
  }
}
