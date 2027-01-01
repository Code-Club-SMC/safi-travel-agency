import { SelectField, TextField } from '@/components/Fields';
import { useMoney } from '@/hooks/useLedger';
import { convert } from '@/lib/money';
import { openingName, readOpening } from '@/lib/openings';

// One opening amount for each branch. `currency` is { code, precision, isForeign }, `sides` the two words for debit and credit,
// `hintOf(branch)` a note under the amount, and `lockOf(branch)` the lock button of customers and suppliers, with `isLocked(branch)`.
export function OpeningAmounts({ form, branches, currency, companyCurrency, sideLabel, sides, hintOf = () => undefined, isLocked = () => false, lockOf }) {
  const money = useMoney();
  const { errors, values } = form;
  const companyAmount = (branch) => {
    const opening = readOpening(values, branch, currency);
    return opening?.amount && opening.rate ? `${companyCurrency} ${money(convert(opening.amount, opening.rate, currency.precision))}` : '';
  };
  return (
    <>
      {errors.openings && <p role="alert" className="text-sm text-destructive">{errors.openings}</p>}
      {branches.map(({ _id, name }) => (
        <fieldset key={_id} disabled={isLocked(_id)} className="grid items-start gap-5 sm:grid-cols-2 xl:grid-cols-[minmax(0,20rem)_11rem_10rem_auto] xl:justify-start">
          <TextField form={form} name={openingName(_id, 'amount')} label={`${name}, opening balance${currency.isForeign ? ` in ${currency.code}` : ''}`} inputMode="decimal" hint={hintOf(_id)} />
          <SelectField form={form} name={openingName(_id, 'side')} label={sideLabel} options={sides} placeholder="Choose" disabled={isLocked(_id)} />
          {currency.isForeign && <TextField form={form} name={openingName(_id, 'rate')} label="Exchange rate" inputMode="decimal" hint={companyAmount(_id)} />}
          {lockOf?.(_id)}
        </fieldset>
      ))}
    </>
  );
}
