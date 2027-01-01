import { fieldError } from '../lib/errors.js';
import { VoucherType } from '../models/lists.js';
import { VisitType } from '../models/sharedLists.js';

export const NUMBERING_PREFIXES = {
  invoicePrefix: 'Invoice prefix',
  refundPrefix: 'Refund invoice prefix',
  openingRefundPrefix: 'Opening refund invoice prefix',
};

// Two kinds of document can never share a prefix, or their numbers could not be told apart.
// `except` names the one being changed: a voucher type's id, or a numbering field. The prefixes of a visit type
// count as the invoice and refund prefixes of the numbering scheme, because they take their place.
export async function mustBeFreePrefix(session, books, prefix, field, except = {}) {
  const type = await VoucherType.findOne({ company: books.company, prefix, _id: { $ne: except.type } }).session(session);
  const setting = Object.keys(NUMBERING_PREFIXES).find((key) => key !== except.setting && books.numbering[key] === prefix);
  const visit = await VisitType.findOne({
    company: books.company,
    $or: [...(except.setting === 'invoicePrefix' ? [] : [{ salePrefix: prefix }]), ...(except.setting === 'refundPrefix' ? [] : [{ refundPrefix: prefix }])],
  }).session(session);
  const owner = type?.title ?? visit?.name ?? NUMBERING_PREFIXES[setting] ?? { OPN: 'Opening balances', XD: 'Exchange difference', PNR: 'PNR blocks', QT: 'Quotations' }[prefix];
  if (owner) throw fieldError(field, `${prefix} is already used by "${owner}". Choose another prefix.`);
}
