import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsoDateSchema } from '@vyavora/contracts';
import { z } from 'zod';
import { parseWithZod } from '../accounting/accounting.types';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { ExpensesService } from './expenses.service';
import { MoneyService } from './money.service';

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

  @Post('entries/:entryId/cancel')
  @RequirePermissions('accounting.journals.reverse')
  @HttpCode(HttpStatus.CREATED)
  cancel(@Req() req: AuthenticatedRequest, @Param('entryId', ParseUUIDPipe) entryId: string, @Body() body: unknown) {
    return this.money.cancel(this.actor(req), entryId, body, req.header('idempotency-key'));
  }
}
