import { useState } from 'react';
import { ChargeTable } from '@/components/ChargeTable';
import { Segments } from '@/components/Segments';
import { VENDORS } from '@/lib/services';

// The charge rows of a customer, supplier or sales officer, with a tab for each service.
export function ServiceCharges({ rows, options, ...table }) {
  const [service, setService] = useState('Ticket');
  const count = (name) => rows.filter((row) => options.fields.find((field) => field._id === row.field)?.service === name).length;
  const label = (name) => `${name === 'Ticket' ? 'Airline' : name}${count(name) ? ` (${count(name)})` : ''}`;
  return (
    <>
      <div className="mb-4"><Segments label="Service" options={VENDORS.map(({ service: value }) => ({ value, label: label(value) }))} value={service} onChange={setService} /></div>
      <ChargeTable key={service} service={service} rows={rows} options={options} owner="party" {...table} />
    </>
  );
}
