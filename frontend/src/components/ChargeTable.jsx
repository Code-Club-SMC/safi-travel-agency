import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ChargeForm } from '@/components/ChargeForm';
import { DataTable } from '@/components/DataTable';
import { SearchBox } from '@/components/SearchList';
import { Segments } from '@/components/Segments';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { SIDES, valueText } from '@/lib/charges';

const SETS = [{ value: 'invoice', label: 'Invoice charges' }, { value: 'refund', label: 'Refund charges' }];

// The accounts of each charge of a service. `owner` is 'template', 'vendor' or 'party', for a customer, supplier or sales officer.
// A vendor has a set for invoices and one for refunds. The others have one set, and refunds swap its sides.
// A party has rows of every service in one list, and each row can be for one vendor or one ticket type only.
// `own` is { side, code, precision } of a party in a foreign currency: its fixed values are in that currency.
export function ChargeTable({ service, rows, onChange, options, owner, own, disabled = false, error }) {
  const isTicket = service === 'Ticket';
  const isVendor = owner === 'vendor';
  const isParty = owner === 'party';
  const [type, setType] = useState(isTicket ? options.ticketTypes[0]?._id : null);
  const [set, setSet] = useState('invoice');
  const [editing, setEditing] = useState(null); // { row, opened }
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState(''); // only for a party, who can have a row for each airline
  const isRefund = isVendor && set === 'refund';

  const fields = options.fields.filter((field) => field.service === service);
  const order = (row) => fields.findIndex((field) => field._id === row.field);
  const shown = rows.filter((row) => order(row) >= 0 && (isParty || (row.ticketType ?? null) === type) && (!isVendor || row.refund === isRefund)).toSorted((a, b) => order(a) - order(b));
  const free = fields.filter((field) => field.active && (!field.refundOnly || !isVendor || isRefund) && (isParty || !shown.some((row) => row.field === field._id)));
  const vendorName = (row) => options.vendors.find((vendor) => vendor._id === row.vendor)?.name ?? 'All';
  const typeName = (row) => options.ticketTypes.find((item) => item._id === row.ticketType)?.name ?? 'All';
  const nameOf = (row) => fields.find((field) => field._id === row.field)?.name;
  const words = search.trim().toLowerCase().split(/\s+/);
  const found = shown.filter((row) => words.every((word) => `${nameOf(row)} ${vendorName(row)} ${typeName(row)}`.toLowerCase().includes(word)));
  const edit = (row) => { setEditing({ row, opened: Date.now() }); setOpen(true); };
  function save(row) {
    onChange(editing.row ? rows.map((item) => (item === editing.row ? row : item)) : [...rows, row]);
    setOpen(false);
  }

  const accountColumn = ({ side, party }, part, label) => ({
    label,
    className: 'min-w-28',
    value: (row) => {
      if (!row[side].active) return '';
      const account = options.accounts.find((item) => item._id === row[side][part]);
      return account ? `${account.code} ${account.title}` : party;
    },
  });
  const columns = [
    ...(isParty ? [{ label: isTicket ? 'Airline' : 'Vendor', value: vendorName }, ...(isTicket ? [{ label: 'Type', value: typeName }] : [])] : []),
    { label: 'Field', value: (row) => <span className="font-medium">{nameOf(row)}</span> },
    {
      label: 'Formula',
      value: (row) => (
        <>
          {row.formula}
          {SIDES.filter(({ side }) => row[side].value !== null).map(({ side, title }) => <span key={side} className="block whitespace-nowrap text-muted-foreground">{title} {valueText(row.formula, row[side].value, own?.side === side ? own : undefined)}</span>)}
        </>
      ),
    },
    accountColumn(SIDES[0], 'debit', 'Customer debit'),
    accountColumn(SIDES[0], 'credit', 'Customer credit'),
    accountColumn(SIDES[1], 'debit', 'Supplier debit'),
    accountColumn(SIDES[1], 'credit', 'Supplier credit'),
    ...(disabled ? [] : [{
      label: 'Actions',
      className: 'py-1',
      value: (row) => (
        <div className="-ml-2 flex">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit ${nameOf(row)}`} onClick={() => edit(row)}><Pencil className="text-primary" /></Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${nameOf(row)}`} onClick={() => onChange(rows.filter((item) => item !== row))}><Trash2 className="text-destructive" /></Button>
        </div>
      ),
    }]),
  ];
  return (
    <>
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex max-w-full grow flex-wrap gap-3">
          {isParty && <SearchBox label="Search charges" value={search} onChange={setSearch} />}
          {isTicket && !isParty && <Segments label="Ticket type" options={options.ticketTypes.map(({ _id, name }) => ({ value: _id, label: name }))} value={type} onChange={setType} />}
          {isVendor && <Segments label="Set of charges" options={SETS} value={set} onChange={setSet} />}
        </div>
        {!disabled && <Button type="button" variant="secondary" disabled={!free.length} onClick={() => edit(null)}><Plus /> Add charge</Button>}
      </div>
      <DataTable
        caption="Charges and their accounts"
        rows={found}
        rowKey={(row) => `${row.field} ${row.vendor} ${row.ticketType}`}
        columns={columns}
        empty={shown.length ? 'Nothing matches. Check the spelling or search for less.' : owner === 'template' ? 'No accounts are set yet, so these bookings cannot be posted.' : `No accounts of its own here. Bookings use those of the ${isParty ? 'vendor or the ' : ''}service template.`}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          {editing && (
            <ChargeForm
              key={editing.opened}
              row={editing.row}
              fields={editing.row ? fields : free}
              accounts={options.accounts}
              template={options.templates.find((item) => item.service === service)?.charges ?? []}
              refundOf={(field) => (isVendor ? isRefund : field.refundOnly)}
              ticketType={type}
              isTicket={isTicket}
              owner={owner}
              own={own}
              vendors={isParty ? options.vendors.filter((vendor) => vendor.service === service) : []}
              ticketTypes={options.ticketTypes}
              others={rows.filter((row) => row !== editing.row)}
              onSave={save}
              onClose={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
