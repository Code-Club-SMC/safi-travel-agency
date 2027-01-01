// The hotel, Umrah and service vouchers: what a guest shows to a hotel, a driver or an insurer. They never show a price.
// The pages of the staff and the page of the QR code draw the same paper, and its tables also make the Excel and PDF files.
import { Input } from '@/components/ui/input';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { cell } from '@/pages/vouchers/PrintPage';

export const VOUCHERS = { 'umrah-hotel-voucher': 'Umrah hotel voucher', 'hotel-voucher': 'Hotel voucher', 'service-voucher': 'Service voucher' };
export const voucherTitle = (kind) => (kind === 'service-voucher' ? 'Service voucher' : 'Hotel voucher');
export const voucherNumber = ({ number }) => number.replace(/^\D+/, '');

const text = (label, key, width) => ({ label, text: (row) => row[key] ?? '', width });
const date = (label, key) => ({ label, text: (row) => formatDate(row[key]), width: 12 });
const when = (label, day, time) => ({ label, text: (row) => [formatDate(row[day]), row[time]].filter(Boolean).join(', '), width: 18 });
const [name, passport] = [text('Name', 'name', 26), text('Passport no.', 'passport', 16)];

// `guestDates` are typed before printing, by the id of the guest.
export function voucherTables(voucher, { guestDates = {} } = {}) {
  const { kind, group, guests, flights, hotels, transports, visas, insurances, others } = voucher;
  const isUmrah = kind === 'umrah-hotel-voucher';
  const isService = kind === 'service-voucher';
  const guestColumns = isUmrah ? [name, passport, { label: 'Date', key: 'date', text: (row) => formatDate(guestDates[row._id] ?? ''), width: 12 }] : [name, passport, text('Nationality', 'nationality'), ...(isService ? [text('Pax type', 'type', 10)] : []), { label: 'Group no.', text: () => group }];
  const stay = [text('Hotel name', 'name', 28), text('City', 'city'), date('Check-in', 'checkIn'), date('Check-out', 'checkOut'), text('Nights', 'nights', 8), text('Room type', 'room')];
  const [quantity, view, meals] = [text('Qty', 'rooms', 6), text('Room view', 'view'), text('Meal type', 'meals')];
  const applicants = visas.flatMap((visa) => (visa.people.length ? visa.people : [{}]).map((one, index) => ({ ...visa, ...one, _id: `${visa._id} ${index}` })));
  return [
    { title: 'Guests', columns: guestColumns, rows: guests },
    { title: 'Visa', columns: [name, passport, text('Visa no.', 'number'), text('Visa type', 'type'), date('Date', 'date')], rows: isService ? applicants : [] },
    { title: 'Flight details', columns: [text('Flight no.', 'flight', 12), text('Sector', 'sector'), when('Departure', 'date', 'departure'), when('Arrival', 'arrivalDate', 'arrival')], rows: kind === 'hotel-voucher' ? [] : flights },
    { title: isUmrah ? 'Hotel accommodation' : 'Hotel', columns: isUmrah ? [...stay, quantity, view, text('Hotel no.', 'voucherNumber')] : isService ? [...stay, quantity, meals, view] : [...stay, view, meals, text('HV no.', 'voucherNumber')], rows: hotels },
    {
      title: 'Transport', rows: kind === 'hotel-voucher' ? [] : transports,
      columns: isUmrah ? [text('Sector or route', 'sector', 24), text('Vehicle', 'vehicle'), date('Date', 'date'), text('Pickup time', 'time', 10), text('Flight no.', 'flight', 12)]
        : [text('Route', 'sector', 24), text('Vehicle', 'vehicle'), text('Qty', 'vehicles', 6), date('Date', 'date'), text('Pickup', 'time', 10), text('Remarks', 'remarks', 24)],
    },
    { title: 'Insurance', columns: [text('Passenger', 'name', 26), text('Pax type', 'type', 10), text('Vendor', 'vendor'), text('Policy no.', 'policy'), text('Travel country', 'country'), text('Coverage', 'coverage')], rows: isService ? insurances : [] },
    { title: 'Other services', columns: [date('Date', 'date'), text('Category', 'category'), text('Reference no.', 'reference'), text('Remarks', 'remarks', 30)], rows: isService ? others : [] },
  ].filter(({ rows }) => rows.length).map((table) => ({ ...table, rows: table.rows.map((row, index) => ({ ...row, _id: row._id ?? index })) }));
}
export function voucherFacts(voucher) {
  const { kind, customer, date: day, createdAt, pnr, group, counts } = voucher;
  if (kind === 'umrah-hotel-voucher') return { 'HV no.': voucherNumber(voucher), 'Agent reference': customer, Date: formatDate(day), PNR: pnr, 'Group no.': group, Adults: counts.adult, Children: counts.child, Infants: counts.infant, 'Total pax': counts.total };
  return { 'Voucher no.': voucherNumber(voucher), Customer: customer, Date: createdAt ? formatDateTime(createdAt) : formatDate(day), PNR: pnr };
}
export const voucherEnd = ({ kind, date: day, packageName, officer, preparedBy }) => (kind === 'umrah-hotel-voucher'
  ? { 'Booking date': formatDate(day), 'Package name': packageName, 'Sales person': officer, User: preparedBy }
  : { 'Booking date': formatDate(day), 'Sales person': officer });

const FactRow = ({ facts, className }) => (
  <dl className={cn('flex flex-wrap gap-x-8 gap-y-1', className)}>
    {Object.entries(facts).filter(([, value]) => value !== '' && value !== undefined).map(([label, value]) => <div key={label} className="flex gap-2"><dt className="font-semibold">{label}:</dt><dd>{value}</dd></div>)}
  </dl>
);

// `head` is the letterhead: { logo, lines }. `qr` is the picture of the code. With `onGuestDate` the dates of the guests can be typed.
export function VoucherPaper({ voucher, head, qr, contacts = [], guestDates, onGuestDate }) {
  const { 'Voucher no.': number, ...facts } = voucherFacts(voucher); // the number stands large below the title
  return (
    <>
      <div className="mb-6 grid items-center justify-items-center gap-4 sm:grid-cols-[6rem_1fr_6rem] print:grid-cols-[6rem_1fr_6rem]">
        <div>{head.logo && <img data-logo src={head.logo} alt="" className="max-h-24 max-w-full object-contain" />}</div>
        <div className="text-center">
          {head.lines.map((line, index) => <p key={line} className={index ? '' : 'text-lg font-semibold text-navy'}>{line}</p>)}
          <h2 className="mt-2 text-lg font-semibold">{voucherTitle(voucher.kind)}</h2>
          {number && <p className="text-2xl font-semibold text-navy">{number}</p>}
        </div>
        <div>{qr && <img data-corner src={qr} alt="QR code that opens this voucher" className="w-24" />}</div>
      </div>
      <FactRow facts={facts} className="mb-5" />
      {voucherTables(voucher, { guestDates }).map(({ title, columns, rows }) => (
        <section key={title} className="mb-5 break-inside-avoid">
          <h3 className="mb-1 font-semibold text-navy">{title}</h3>
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full border-collapse text-left text-[0.8125rem] print:text-[8.5pt]">
              <thead><tr><th scope="col" className={cell}>No.</th>{columns.map(({ label }) => <th key={label} scope="col" className={cell}>{label}</th>)}</tr></thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row._id}>
                    <td className={cell}>{index + 1}</td>
                    {columns.map((column) => (
                      <td key={column.label} className={cell}>
                        {column.key === 'date' && onGuestDate
                          ? <><Input type="date" aria-label={`Date of ${row.name}`} value={guestDates[row._id] ?? ''} onChange={(event) => onGuestDate(row._id, event.target.value)} className="no-print h-7 w-36 px-2 text-sm" /><span className="hidden print:inline">{column.text(row)}</span></>
                          : column.text(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <FactRow facts={voucherEnd(voucher)} className="mb-5" />
      {voucher.terms && <section className="mb-5 break-inside-avoid"><h3 className="mb-1 font-semibold text-navy">Terms and conditions</h3><p className="whitespace-pre-line">{voucher.terms}</p></section>}
      {contacts.some((one) => one.trim()) && <section className="break-inside-avoid"><h3 className="mb-1 font-semibold text-navy">Contact</h3>{contacts.map((one, index) => <p key={index}>{one}</p>)}{/* eslint-disable-line react/no-array-index-key -- the lines have no other identity */}</section>}
    </>
  );
}
