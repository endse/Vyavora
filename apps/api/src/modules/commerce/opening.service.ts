import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { SetOpeningSchema, type OpeningBalances, type OpeningKind, type OpeningParty, type SetOpeningDto } from '@vyavora/contracts';
import { and, asc, eq, sql } from 'drizzle-orm';
import { IdempotencyService } from '../../common/idempotency.service';
import { bigintToPaise, paiseToBigint } from '../../common/money';
import { DatabaseService, type DbTransaction } from '../../database/database.service';
import { businessCustomers, businessSuppliers, journalEntries, openingBalances, subledgerDocuments } from '../../database/schema';
import { AccountsService } from '../accounting/accounts.service';
import { parseWithZod } from '../accounting/accounting.types';
import { STARTER_COA_CODES as C } from '../accounting/coa-template';
import { JournalService } from '../accounting/journal.service';
import { SequenceService } from '../accounting/sequence.service';
import { SubledgerService } from '../accounting/subledger.service';
import { conflict, notFound, notInFuture } from './commerce-errors';
import type { PostingActor } from './procurement.service';

type Row = typeof openingBalances.$inferSelect;

/**
 * What the shop had and owed on its first day. Everything is set against the owner's capital, so it
 * never counts as a sale, a purchase or GST.
 */
@Injectable()
export class OpeningService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(SequenceService) private readonly sequences: SequenceService,
    @Inject(SubledgerService) private readonly subledger: SubledgerService,
  ) {}

  async read(businessId: string): Promise<OpeningBalances> {
    return this.db.withTenant(businessId, (tx) => this.readInTx(tx, businessId));
  }

  /** Enters one amount, or corrects it: the old entry is cancelled and both stay on record. */
  async set(actor: PostingActor, rawBody: unknown, idempotencyKey?: string): Promise<OpeningBalances> {
    const dto = parseWithZod(SetOpeningSchema, rawBody);
    notInFuture(dto.asOf);
    const { businessId } = actor;
    const res = await this.idempotency.execute({
      businessId,
      actorId: actor.actorId,
      idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
      payload: { op: 'opening.set', body: dto },
      handler: async (tx) => {
        // One change at a time, so nobody ends up with two opening amounts.
        await tx.execute(sql`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`);
        const party = dto.partyId ? await this.partyNameInTx(tx, businessId, dto.kind, dto.partyId) : null;
        const inForce = await this.inForceInTx(tx, businessId);
        const old = inForce.find((o) => o.kind === dto.kind && o.partyId === (dto.partyId ?? null));
        const others = inForce.filter((o) => o !== old);
        if (others[0] && others[0].asOf !== dto.asOf) {
          throw conflict(`The other opening balances are for ${others[0].asOf}. Use the same day`, { asOf: others[0].asOf });
        }
        if (old && this.isSame(old, dto)) return this.readInTx(tx, businessId);
        if (old) await this.takeBackInTx(tx, actor, old, party);
        if (dto.amountPaise > 0) await this.enterInTx(tx, actor, dto, party);
        return this.readInTx(tx, businessId);
      },
      responseStatus: HttpStatus.OK,
    });
    return res.response;
  }

  private isSame(old: Row, dto: SetOpeningDto): boolean {
    return (
      bigintToPaise(old.amountPaise) === dto.amountPaise && old.asOf === dto.asOf &&
      old.paidAhead === dto.paidAhead && old.dueSince === (dto.dueSince ?? null)
    );
  }

  private async enterInTx(tx: DbTransaction, actor: PostingActor, dto: SetOpeningDto, party: string | null) {
    const { businessId } = actor;
    const id = crypto.randomUUID();
    // Money the shop holds or will get is a debit. Money it owes is a credit.
    const [code, isDebit] = {
      CASH: [C.CASH, true] as const,
      BANK: [C.BANK, true] as const,
      CUSTOMER: dto.paidAhead ? ([C.CUSTOMER_ADVANCES, false] as const) : ([C.ACCOUNTS_RECEIVABLE, true] as const),
      SUPPLIER: [C.ACCOUNTS_PAYABLE, dto.paidAhead] as const,
    }[dto.kind];
    const sides = (onDebit: boolean) => ({
      debitPaise: onDebit ? dto.amountPaise : 0,
      creditPaise: onDebit ? 0 : dto.amountPaise,
    });
    const account = (await this.accounts.getByCodeInTx(tx, businessId, code)).id;
    const capital = (await this.accounts.getByCodeInTx(tx, businessId, C.OWNERS_CAPITAL)).id;
    const journal = await this.journals.postJournalInTx(tx, {
      ...actor,
      entryDate: dto.asOf,
      description: `Opening balance${party ? `: ${party}` : dto.kind === 'CASH' ? ': cash' : ': bank'}`,
      sourceType: 'OPENING_BALANCE',
      sourceId: id,
      lines: [
        {
          accountId: account,
          ...sides(isDebit),
          partyType: dto.partyId ? (dto.kind === 'CUSTOMER' ? 'CUSTOMER' : 'SUPPLIER') : null,
          partyId: dto.partyId ?? null,
        },
        { accountId: capital, ...sides(!isDebit) },
      ],
    });

    let documentId: string | null = null;
    if (dto.partyId) {
      const isCustomer = dto.kind === 'CUSTOMER';
      const { formatted } = await this.sequences.nextNumber(tx, businessId, 'OB', dto.asOf);
      const [doc] = await tx
        .insert(subledgerDocuments)
        .values({
          businessId,
          ledgerType: isCustomer ? 'AR' : 'AP',
          docType: isCustomer ? (dto.paidAhead ? 'ADVANCE' : 'INVOICE') : dto.paidAhead ? 'PAYMENT' : 'BILL',
          docNumber: formatted,
          partyType: isCustomer ? 'CUSTOMER' : 'SUPPLIER',
          partyId: dto.partyId,
          journalEntryId: journal.id,
          docDate: dto.asOf,
          dueDate: dto.paidAhead ? null : (dto.dueSince ?? dto.asOf),
          totalPaise: paiseToBigint(dto.amountPaise),
        })
        .returning({ id: subledgerDocuments.id });
      documentId = doc!.id;
    }
    await tx.insert(openingBalances).values({
      id,
      businessId,
      kind: dto.kind,
      partyId: dto.partyId ?? null,
      asOf: dto.asOf,
      amountPaise: paiseToBigint(dto.amountPaise),
      paidAhead: dto.paidAhead,
      dueSince: dto.dueSince ?? null,
      journalEntryId: journal.id,
      documentId,
      createdByActorId: actor.actorId,
    });
  }

  private async takeBackInTx(tx: DbTransaction, actor: PostingActor, old: Row, party: string | null) {
    const reason = 'Opening balance corrected';
    if (old.documentId && old.paidAhead) {
      await this.subledger.cancelSettlementInTx(tx, actor, old.journalEntryId, reason);
    } else if (old.documentId) {
      if (await this.subledger.isSettledInTx(tx, actor.businessId, old.documentId)) {
        throw conflict(`Some of the opening balance of ${party} has been paid. Cancel that payment first`);
      }
      await this.subledger.reverseDueInTx(tx, actor, old.documentId, { reason }, ['OPENING_BALANCE'], 'CAN');
    } else {
      await this.journals.reverseJournalInTx(tx, {
        ...actor, journalId: old.journalEntryId, reason, allowedSourceTypes: ['OPENING_BALANCE'],
      });
    }
  }

  private async readInTx(tx: DbTransaction, businessId: string): Promise<OpeningBalances> {
    const rows = await this.inForceInTx(tx, businessId);
    const amountOf = (kind: OpeningKind) =>
      rows.filter((r) => r.kind === kind).reduce((sum, r) => sum + bigintToPaise(r.amountPaise), 0);
    const names = await tx.execute(sql`
      SELECT o.party_id, COALESCE(c.display_name, v.display_name) AS name FROM opening_balances o
      LEFT JOIN business_customers c ON o.kind = 'CUSTOMER' AND c.business_id = o.business_id AND c.id = o.party_id
      LEFT JOIN business_suppliers v ON o.kind = 'SUPPLIER' AND v.business_id = o.business_id AND v.id = o.party_id
      WHERE o.business_id = ${businessId} AND o.party_id IS NOT NULL
    `);
    const nameOf = new Map((names.rows as Array<{ party_id: string; name: string }>).map((n) => [n.party_id, n.name]));
    const partiesOf = (kind: OpeningKind): OpeningParty[] =>
      rows
        .filter((r) => r.kind === kind)
        .map((r) => ({
          partyId: r.partyId!,
          name: nameOf.get(r.partyId!) ?? '',
          amountPaise: bigintToPaise(r.amountPaise),
          paidAhead: r.paidAhead,
          dueSince: r.dueSince,
        }))
        .sort((x, y) => x.name.localeCompare(y.name));
    // Opening stock comes in with the products, and is part of what the owner started with.
    const res = await tx.execute(sql`
      SELECT COALESCE(SUM(l.debit_paise - l.credit_paise) FILTER (WHERE a.code = ${C.INVENTORY}), 0) AS stock,
        COALESCE(SUM(l.credit_paise - l.debit_paise) FILTER (WHERE a.code = ${C.OWNERS_CAPITAL}), 0) AS owner
      FROM journal_lines l
      JOIN journal_entries j ON j.business_id = l.business_id AND j.id = l.journal_entry_id
      JOIN chart_of_accounts a ON a.business_id = l.business_id AND a.id = l.account_id
      WHERE l.business_id = ${businessId} AND j.source_type = 'OPENING_BALANCE' AND j.status = 'POSTED'
    `);
    const total = res.rows[0] as { stock: string; owner: string };
    return {
      asOf: rows[0]?.asOf ?? null,
      cashPaise: amountOf('CASH'),
      bankPaise: amountOf('BANK'),
      customers: partiesOf('CUSTOMER'),
      suppliers: partiesOf('SUPPLIER'),
      stockPaise: Number(total.stock),
      ownerPaise: Number(total.owner),
    };
  }

  private async inForceInTx(tx: DbTransaction, businessId: string): Promise<Row[]> {
    const rows = await tx
      .select({ opening: openingBalances })
      .from(openingBalances)
      .innerJoin(
        journalEntries,
        and(
          eq(journalEntries.businessId, openingBalances.businessId),
          eq(journalEntries.id, openingBalances.journalEntryId),
          eq(journalEntries.status, 'POSTED'),
        ),
      )
      .where(eq(openingBalances.businessId, businessId))
      .orderBy(asc(openingBalances.createdAt));
    return rows.map((r) => r.opening);
  }

  private async partyNameInTx(tx: DbTransaction, businessId: string, kind: OpeningKind, partyId: string): Promise<string> {
    const table = kind === 'CUSTOMER' ? businessCustomers : businessSuppliers;
    const [party] = await tx
      .select({ name: table.displayName })
      .from(table)
      .where(and(eq(table.businessId, businessId), eq(table.id, partyId)));
    if (!party) throw notFound(kind === 'CUSTOMER' ? 'Customer not found' : 'Supplier not found');
    return party.name;
  }
}
