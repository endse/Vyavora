import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  RequirePermissions,
  RequireStepUp,
} from '../identity/decorators/auth.decorators';
import {
  BusinessScopeGuard,
  JwtAuthGuard,
  PermissionsGuard,
  StepUpGuard,
} from '../identity/guards';
import { AccountsService } from './accounts.service';
import { requireAuth, type AuthenticatedRequest } from './accounting.types';
import { CashBankService } from './cash-bank.service';
import { JournalService } from './journal.service';
import { PeriodsService } from './periods.service';
import { SubledgerService } from './subledger.service';

@Controller('accounting')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class AccountingController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(PeriodsService) private readonly periods: PeriodsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(CashBankService) private readonly cashBank: CashBankService,
    @Inject(SubledgerService) private readonly subledger: SubledgerService,
  ) {}

  @Get('accounts')
  @RequirePermissions('accounting.accounts.read')
  async listAccounts(
    @Req() req: AuthenticatedRequest,
    @Query('accountType') accountType?: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    const { businessId } = requireAuth(req);
    return this.accounts.list(businessId, {
      accountType,
      activeOnly: activeOnly === 'true',
    });
  }

  @Post('accounts')
  @RequirePermissions('accounting.accounts.write')
  @HttpCode(HttpStatus.CREATED)
  async createAccount(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    return this.accounts.create(businessId, userId, correlationId, body);
  }

  @Patch('accounts/:accountId')
  @RequirePermissions('accounting.accounts.write')
  async updateAccount(
    @Req() req: AuthenticatedRequest,
    @Param('accountId') accountId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = requireAuth(req);
    return this.accounts.update(businessId, accountId, userId, correlationId, body);
  }

  @Get('periods')
  @RequirePermissions('accounting.accounts.read')
  async listPeriods(@Req() req: AuthenticatedRequest) {
    const { businessId } = requireAuth(req);
    return this.periods.list(businessId);
  }

  @Post('periods/open-fiscal-year')
  @RequirePermissions('accounting.periods.manage')
  @HttpCode(HttpStatus.OK)
  async openFiscalYear(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    return this.periods.openFiscalYear(businessId, userId, correlationId, body);
  }

  @Get('periods/:periodId/close-checklist')
  @RequirePermissions('accounting.periods.manage')
  async getCloseChecklist(
    @Req() req: AuthenticatedRequest,
    @Param('periodId') periodId: string,
  ) {
    const { businessId } = requireAuth(req);
    return this.periods.getCloseChecklist(businessId, periodId);
  }

  @Post('periods/:periodId/close')
  @RequirePermissions('accounting.periods.manage')
  @HttpCode(HttpStatus.OK)
  async closePeriod(
    @Req() req: AuthenticatedRequest,
    @Param('periodId') periodId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = requireAuth(req);
    return this.periods.closePeriod(businessId, periodId, userId, correlationId, body);
  }

  @Post('periods/:periodId/reopen')
  @RequirePermissions('accounting.periods.reopen')
  @UseGuards(StepUpGuard)
  @RequireStepUp('accounting.periods.reopen')
  @HttpCode(HttpStatus.OK)
  async reopenPeriod(
    @Req() req: AuthenticatedRequest,
    @Param('periodId') periodId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, stepUpVerifiedScopes, correlationId } = requireAuth(req);
    return this.periods.reopenPeriod(
      businessId,
      periodId,
      userId,
      stepUpVerifiedScopes,
      correlationId,
      body,
    );
  }

  @Post('journals')
  @RequirePermissions('accounting.journals.write')
  @HttpCode(HttpStatus.CREATED)
  async createJournal(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    const idempotencyKey = req.header('idempotency-key');
    return this.journals.postJournal(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Get('journals')
  @RequirePermissions('accounting.journals.read')
  async listJournals(
    @Req() req: AuthenticatedRequest,
    @Query('periodId') periodId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('sourceType') sourceType?: string,
  ) {
    const { businessId } = requireAuth(req);
    return this.journals.list(businessId, { periodId, from, to, sourceType });
  }

  @Get('journals/:journalId')
  @RequirePermissions('accounting.journals.read')
  async getJournal(
    @Req() req: AuthenticatedRequest,
    @Param('journalId') journalId: string,
  ) {
    const { businessId } = requireAuth(req);
    return this.journals.getById(businessId, journalId);
  }

  @Get('documents/:kind/:documentId/entries')
  @RequirePermissions('accounting.journals.read')
  async documentEntries(
    @Req() req: AuthenticatedRequest,
    @Param('kind') kind: string,
    @Param('documentId') documentId: string,
  ) {
    const { businessId } = requireAuth(req);
    return this.journals.forDocument(businessId, kind, documentId);
  }

  @Post('journals/:journalId/reverse')
  @RequirePermissions('accounting.journals.reverse')
  @HttpCode(HttpStatus.CREATED)
  async reverseJournal(
    @Req() req: AuthenticatedRequest,
    @Param('journalId') journalId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = requireAuth(req);
    const idempotencyKey = req.header('idempotency-key');
    return this.journals.reverseJournal(
      businessId,
      journalId,
      userId,
      correlationId,
      body,
      idempotencyKey,
    );
  }

  @Post('cash-bank-accounts')
  @RequirePermissions('accounting.accounts.write')
  @HttpCode(HttpStatus.CREATED)
  async createCashBankAccount(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    return this.cashBank.register(businessId, userId, correlationId, body);
  }

  @Get('cash-bank-accounts')
  @RequirePermissions('accounting.accounts.read')
  async listCashBankAccounts(@Req() req: AuthenticatedRequest) {
    const { businessId } = requireAuth(req);
    return this.cashBank.list(businessId);
  }

  @Post('subledger/invoices')
  @RequirePermissions('accounting.subledger.write')
  @HttpCode(HttpStatus.CREATED)
  async createSubledgerInvoice(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    const idempotencyKey = req.header('idempotency-key');
    return this.subledger.createInvoiceOrBill(
      businessId,
      userId,
      correlationId,
      body,
      idempotencyKey,
    );
  }

  @Post('subledger/receipts')
  @RequirePermissions('accounting.subledger.write')
  @HttpCode(HttpStatus.CREATED)
  async recordReceipt(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    const idempotencyKey = req.header('idempotency-key');
    return this.subledger.recordReceipt(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Post('subledger/advances/apply')
  @RequirePermissions('accounting.subledger.write')
  @HttpCode(HttpStatus.CREATED)
  async applyAdvance(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    const idempotencyKey = req.header('idempotency-key');
    return this.subledger.applyAdvance(businessId, userId, correlationId, body, idempotencyKey);
  }

  // Money leaves the business, so taking receipts is not enough authority.
  @Post('subledger/advances/refund')
  @RequirePermissions('accounting.subledger.write', 'accounting.journals.reverse')
  @HttpCode(HttpStatus.CREATED)
  async refundAdvance(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    const idempotencyKey = req.header('idempotency-key');
    return this.subledger.refundAdvance(businessId, userId, correlationId, body, idempotencyKey);
  }

  @Post('subledger/payments')
  @RequirePermissions('accounting.subledger.write')
  @HttpCode(HttpStatus.CREATED)
  async recordSupplierPayment(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const { businessId, userId, correlationId } = requireAuth(req);
    const idempotencyKey = req.header('idempotency-key');
    return this.subledger.recordSupplierPayment(
      businessId,
      userId,
      correlationId,
      body,
      idempotencyKey,
    );
  }

  @Post('subledger/documents/:docId/reverse')
  @RequirePermissions('accounting.subledger.write', 'accounting.journals.reverse')
  @HttpCode(HttpStatus.CREATED)
  async reverseSubledgerDocument(
    @Req() req: AuthenticatedRequest,
    @Param('docId') docId: string,
    @Body() body: unknown,
  ) {
    const { businessId, userId, correlationId } = requireAuth(req);
    const idempotencyKey = req.header('idempotency-key');
    return this.subledger.reverseDocument(
      businessId,
      docId,
      userId,
      correlationId,
      body,
      idempotencyKey,
    );
  }

  @Get('subledger/documents')
  @RequirePermissions('accounting.journals.read')
  async listSubledgerDocuments(
    @Req() req: AuthenticatedRequest,
    @Query('type') type?: string,
    @Query('partyId') partyId?: string,
    @Query('docType') docType?: string,
  ) {
    const { businessId } = requireAuth(req);
    return this.subledger.listDocuments(businessId, { type, partyId, docType });
  }

  @Get('subledger/documents/:docId')
  @RequirePermissions('accounting.journals.read')
  async getSubledgerDocument(
    @Req() req: AuthenticatedRequest,
    @Param('docId') docId: string,
  ) {
    const { businessId } = requireAuth(req);
    return this.subledger.getDocumentById(businessId, docId);
  }
}
