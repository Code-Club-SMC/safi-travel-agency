import { useQueries } from '@tanstack/react-query';
import { useRates } from '@/components/ExchangeRates';
import { api } from '@/lib/api';
import { countsOf, priceBody } from '@/lib/invoices';
import { rowBody } from '@/lib/refunds';
import { rateText } from '@/lib/money';

// The currencies, decimals and exchange rates of a ticket. `head` is the invoice: { customer, officer, customerRate, date, invoice, passengers }.
export function useSides(head, options, company) {
  const rates = useRates(head.date);
  const precisionOf = (code) => options.currencies.find((item) => item.code === code)?.precision ?? 2;
  const currencyOf = (list, id) => list.find((one) => one._id === id)?.currency ?? company;
  const customer = currencyOf(options.customers, head.customer);
  const rateOf = (currency) => (currency === company ? '' : rateText(rates?.rates[currency]));
  return (ticket) => {
    const supplier = ticket.block ? company : currencyOf(options.suppliers, ticket.supplier); // a seat was paid with its block
    return {
      currency: { customer, supplier }, digits: { customer: precisionOf(customer), supplier: precisionOf(supplier) },
      rate: { customer: customer === company ? '' : ticket.customerRate || head.customerRate || rateOf(customer), supplier: supplier === company ? '' : ticket.supplierRate || rateOf(supplier) },
    };
  };
}
export const isReady = (ticket, head) => Boolean(head.customer && ticket.vendor && (ticket.ticketType || ticket.service !== 'Ticket') && (ticket.supplier || ticket.block));

// What each ticket costs and sells for, worked out by the server with the same rules as when it is saved. `path` is another address for the refund of an old ticket.
export function usePrices(tickets, head, sidesOf, path = '/invoices/price') {
  return useQueries({
    queries: tickets.map((ticket) => {
      const { digits, rate } = sidesOf(ticket);
      const problems = {};
      const body = { ...priceBody({ ...ticket, customerRate: rate.customer, supplierRate: rate.supplier }, digits, problems), ...(ticket.service !== 'Ticket' && { counts: countsOf(ticket, head.passengers) }), _id: ticket._id, invoice: head.invoice ?? '', customer: head.customer, officer: head.officer };
      return {
        queryKey: ['invoices', 'price', path, body], queryFn: () => api(path, { method: 'POST', body }), enabled: isReady(ticket, head) && !Object.keys(problems).length, retry: false, refetchOnWindowFocus: false,
        placeholderData: (previous) => previous,
      };
    }),
  });
}

// What each row of a refund gives back. `digitsOf(row)` is { customer, supplier }, and `except` the refund that is being changed.
export function useRefundPrices(rows, digitsOf, except = '') {
  return useQueries({
    queries: rows.map((row) => {
      const problems = {};
      const body = { except, row: rowBody(row, digitsOf(row), problems) };
      return {
        queryKey: ['invoices', 'refund price', body], queryFn: () => api('/refunds/price', { method: 'POST', body }), enabled: !Object.keys(problems).length, retry: false, refetchOnWindowFocus: false,
        placeholderData: (previous) => previous,
      };
    }),
  });
}
