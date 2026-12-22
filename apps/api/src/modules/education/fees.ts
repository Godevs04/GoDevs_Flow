/**
 * Fee receipts and the sales ledger. A fee collection is a fully paid GST invoice (source kind
 * `education_fee`); voiding that invoice must put the instalments it settled back to unpaid.
 */
import { db, Prisma, rawQuery } from '../../db/client';

/**
 * Undoes the fee receipt behind a voided invoice: the instalments it settled and the enrolment's paid
 * total come back down, and the receipt is removed. Call inside the void's transaction
 * (sales.service undoSourceBilling, source kind `education_fee`). No-op when the invoice is not a fee receipt.
 */
export async function undoFeeReceipt(invoiceId: string) {
  const receipt = await db().eduFeeReceipt.findFirst({ where: { invoiceId }, include: { allocations: true } });
  if (!receipt) return;
  // Lock the enrolment so a concurrent collection or refund cannot interleave with the reversal.
  await rawQuery(Prisma.sql`SELECT id FROM edu_enrolments WHERE "organizationId" = ${receipt.organizationId}::uuid AND id = ${receipt.enrolmentId}::uuid FOR UPDATE`);
  const instalments = await db().eduInstalment.findMany({ where: { id: { in: receipt.allocations.map((a) => a.instalmentId) } }, select: { id: true, paidMinor: true } });
  for (const a of receipt.allocations) {
    const i = instalments.find((x) => x.id === a.instalmentId);
    if (!i) continue;
    await db().eduInstalment.update({ where: { id: i.id }, data: { paidMinor: Math.max(0, i.paidMinor - a.amountMinor) } });
  }
  const e = await db().eduEnrolment.findFirst({ where: { id: receipt.enrolmentId }, select: { paidMinor: true } });
  await db().eduEnrolment.update({ where: { id: receipt.enrolmentId }, data: { paidMinor: Math.max(0, (e?.paidMinor ?? 0) - receipt.amountMinor) } });
  await db().eduFeeReceipt.delete({ where: { id: receipt.id } });
}
