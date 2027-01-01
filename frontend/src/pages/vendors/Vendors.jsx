import { RecordList } from '@/components/RecordList';

const COLUMNS = [
  { label: 'Code', value: (vendor) => vendor.code },
  { label: 'Title', value: (vendor) => vendor.name },
  { label: 'Short name', value: (vendor) => vendor.shortName },
  { label: 'Details', value: (vendor) => vendor.details },
];

// The list of one kind of vendor. `kind` is an item of VENDORS.
export const Vendors = ({ kind }) => (
  <RecordList kind={kind} columns={COLUMNS} refresh={['charge-options']} deleted="Vendor deleted" deleteNote="Its contact persons and charge settings go with it. It cannot be brought back, but the audit trail keeps a record of it." />
);
