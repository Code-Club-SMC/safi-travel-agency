// The numbers of our own cheques. Each must come from a cheque book, and is used once.
import { fieldError } from '../lib/errors.js';
import { ChequeBook } from '../models/ChequeBook.js';
import { OpeningCheque } from '../models/OpeningCheque.js';
import { Receipt } from '../models/Receipt.js';

export const inBook = ({ from, to }, number) => Number(number) >= Number(from) && Number(number) <= Number(to);

// Our cheques of one bank account. A number is free again only when its receipt was deleted before it was ever posted.
const written = (session, account, except) => Receipt.find({ account, out: true, chequeNumber: { $ne: '' }, _id: { $ne: except }, $or: [{ state: { $ne: 'deleted' } }, { postings: { $gt: 0 } }] }).select('number chequeNumber').session(session).lean();

export async function chequesOf(session, book) {
  const numbers = [...await written(session, book.account), ...(await OpeningCheque.find({ account: book.account, out: true }).session(session).lean()).map(({ number }) => ({ chequeNumber: number }))];
  return numbers.map((one) => one.chequeNumber).filter((number) => inBook(book, number));
}

export async function checkChequeNumber(session, account, number, except) {
  const fail = (message) => { throw fieldError('chequeNumber', message); };
  if (!/^\d{1,15}$/.test(number)) fail('Use digits only for our own cheque number, such as 000101.');
  const book = await ChequeBook.findOne({ account: account._id, current: true }).session(session);
  if (!book) fail(`${account.title} has no current cheque book. Add one on the Cheque books page first.`);
  if (!inBook(book, number)) fail(`This number is not in the current cheque book, which runs from ${book.from} to ${book.to}. Correct it, or make another book the current one.`);
  const used = (await written(session, account._id, except)).find((one) => Number(one.chequeNumber) === Number(number));
  if (used) fail(`Cheque ${number} was already used for ${used.number}. Each number can be used once.`);
  const old = (await OpeningCheque.find({ account: account._id, out: true }).session(session).lean()).find((one) => Number(one.number) === Number(number));
  if (old) fail(`Cheque ${number} was already used before go-live. Each number can be used once.`);
}
