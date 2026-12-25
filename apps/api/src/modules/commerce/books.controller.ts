import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsoDateSchema } from '@vyavora/contracts';
import { z } from 'zod';
import { parseWithZod } from '../accounting/accounting.types';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { DayEndService } from './day-end.service';
import { ExpensesService } from './expenses.service';
import { MoneyService } from './money.service';
import { OpeningService } from './opening.service';

const DateRangeSchema = z
  .object({ from: IsoDateSchema, to: IsoDateSchema })
  .refine((r) => r.from <= r.to, { message: 'The first date must not be after the last', path: ['to'] });

/** Keeping the shop's own books: expenses, the cash and bank book, and putting mistakes right. */
@Controller('commerce/books')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class BooksController {
  constructor(
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(MoneyService) private readonly money: MoneyService,
    @Inject(OpeningService) private readonly opening: OpeningService,
    @Inject(DayEndService) private readonly dayEnd: DayEndService,
  ) {}

  private actor(req: AuthenticatedRequest) {
    const auth = req.auth!;
    return { businessId: auth.businessId!, actorId: auth.userId, correlationId: req.correlationId ?? 'unknown' };
  }

  @Get('expense-types')
  @RequirePermissions('commerce.expenses.read')
  expenseTypes(@Req() req: AuthenticatedRequest) {
    return this.expenses.listTypes(req.auth!.businessId!);
  }

  @Post('expense-types')
  @RequirePermissions('commerce.expenses.write')
  @HttpCode(HttpStatus.CREATED)
  addExpenseType(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.expenses.addType(req.auth!.businessId!, body);
  }

  @Get('expenses')
  @RequirePermissions('commerce.expenses.read')
  listExpenses(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    const { from, to } = parseWithZod(DateRangeSchema, query);
    return this.expenses.listShopExpenses(req.auth!.businessId!, from, to);
  }

  @Post('expenses')
  @RequirePermissions('commerce.expenses.write')
  @HttpCode(HttpStatus.CREATED)
  addExpense(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.expenses.addShopExpense(this.actor(req), body, req.header('idempotency-key'));
  }

  @Get('money')
  @RequirePermissions('accounting.reports.read')
  book(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    const { from, to } = parseWithZod(DateRangeSchema, query);
    return this.money.book(req.auth!.businessId!, from, to);
  }

  @Post('money/moves')
  @RequirePermissions('accounting.journals.write')
  @HttpCode(HttpStatus.CREATED)
  move(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.money.move(this.actor(req), body, req.header('idempotency-key'));
  }

  @Get('opening')
  @RequirePermissions('accounting.reports.read')
  openingBalances(@Req() req: AuthenticatedRequest) {
    return this.opening.read(req.auth!.businessId!);
  }

  @Post('opening')
  @RequirePermissions('accounting.journals.write', 'accounting.journals.reverse')
  @HttpCode(HttpStatus.OK)
  setOpening(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.opening.set(this.actor(req), body, req.header('idempotency-key'));
  }

  @Get('day-end')
  @RequirePermissions('accounting.reports.read')
  readDayEnd(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    return this.dayEnd.read(req.auth!.businessId!, parseWithZod(z.object({ date: IsoDateSchema }), query).date);
  }

  @Get('day-ends')
  @RequirePermissions('accounting.reports.read')
  listDayEnds(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    const { from, to } = parseWithZod(DateRangeSchema, query);
    return this.dayEnd.list(req.auth!.businessId!, from, to);
  }

  @Post('day-end')
  @RequirePermissions('accounting.journals.write', 'accounting.journals.reverse')
  @HttpCode(HttpStatus.OK)
  saveDayEnd(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.dayEnd.save(this.actor(req), body, req.header('idempotency-key'));
  }

  @Post('entries/:entryId/cancel')
  @RequirePermissions('accounting.journals.reverse')
  @HttpCode(HttpStatus.CREATED)
  cancel(@Req() req: AuthenticatedRequest, @Param('entryId', ParseUUIDPipe) entryId: string, @Body() body: unknown) {
    return this.money.cancel(this.actor(req), entryId, body, req.header('idempotency-key'));
  }
}
