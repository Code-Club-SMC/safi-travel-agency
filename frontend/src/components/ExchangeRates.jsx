import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { TextField } from '@/components/Fields';
import { Section } from '@/components/Page';
import { api } from '@/lib/api';
import { parseRate, RATE_OF_ONE, rateText } from '@/lib/money';

// The rates of a date, for a new document to start with: { branch, group, rates }.
export const useRates = (date) => useQuery({ queryKey: ['exchange-rates', 'on', date], queryFn: () => api(`/vouchers/rates?date=${date}`), enabled: Boolean(date), placeholderData: keepPreviousData }).data;

const PARTS = { branchRate: 'branch', groupRate: 'group' };
const shownRate = (values, rates, name) => values[name] || rateText(rates?.[PARTS[name]].rate);

// The typed rates, or those of the date, as whole numbers. It adds a message to `problems` for each one that is missing.
export function readRates(values, rates, company, problems) {
  return Object.fromEntries(Object.entries(PARTS).map(([name, part]) => {
    const rate = parseRate(shownRate(values, rates, name));
    if (!rate) problems[name] = `Enter what 1 ${rates?.[part].currency ?? 'unit'} is worth in ${company}.`;
    return [name, rate];
  }));
}

// The section that vouchers and receipts share. Only reports use these rates.
export function ExchangeRates({ form, rates, branch, company, what }) {
  const field = (name, label) => {
    const currency = rates?.[PARTS[name]].currency ?? '';
    const isSame = currency === company;
    return <TextField form={{ ...form, values: { [name]: shownRate(form.values, rates, name) } }} name={name} label={`${label}, ${currency}`} required inputMode="decimal" disabled={isSame} hint={isSame ? 'The same currency as the company.' : `${company} for 1 ${currency || 'unit'}`} />;
  };
  return (
    <Section title="Exchange rates" description={`Reports use these to show the ${what} in the currency of the branch or the group.`}>
      <div className="grid gap-5 sm:grid-cols-3">
        {field('branchRate', `Branch: ${branch.name}`)}
        <TextField form={{ values: { company: rateText(RATE_OF_ONE) }, errors: {}, set() {} }} name="company" label={`Company, ${company}`} required disabled />
        {field('groupRate', 'GOC')}
      </div>
    </Section>
  );
}
