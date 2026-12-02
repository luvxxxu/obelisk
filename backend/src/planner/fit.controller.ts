import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { fitApplyInput, fitQuery, type FitResponse } from '@obelisk/core';
import { Auth, AuthGuard } from '../auth/auth.guard';
import type { AuthContext } from '../auth/auth.service';
import { parse } from '../common/validation';
import { AccessService } from '../workspace/access.service';
import { FitService } from './fit.service';

/**
 * Backward planning (역산 플래닝): what has to give for a project to be done by a date.
 *  - GET  /api/projects/:id/fit?date=YYYY-MM-DD&confidence=0.85   the dial and the alternatives
 *  - POST /api/projects/:id/fit/apply                              apply (or undo) a set of changes
 */
@Controller('api/projects/:id/fit')
@UseGuards(AuthGuard)
export class FitController {
  constructor(
    private readonly fit: FitService,
    private readonly access: AccessService,
  ) {}

  @Get()
  async get(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown): Promise<FitResponse> {
    const q = parse(fitQuery, query);
    const { report } = await this.fit.fit(auth, await this.access.forProject(auth, id), id, q);
    return { report };
  }

  @Post('apply')
  async apply(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.fit.apply(await this.access.forProject(auth, id), id, parse(fitApplyInput, body));
  }
}
