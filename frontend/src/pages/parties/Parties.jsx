import { RecordList } from '@/components/RecordList';

const code = { label: 'Code', value: (party) => party.code };
const business = [code, { label: 'Name', value: (party) => party.name }, { label: 'Short name', value: (party) => party.shortName }];
const COLUMNS = {
  customer: business,
  supplier: business,
  officer: [code, { label: 'First name', value: (party) => party.firstName }, { label: 'Last name', value: (party) => party.lastName }],
  staff: [code, { label: 'Name', value: (party) => party.name }, { label: 'Description', value: (party) => party.details }],
};

// The list of customers, suppliers, sales officers or staff. `kind` is an item of PARTIES.
export const Parties = ({ kind }) => (
  <RecordList
    kind={kind}
    columns={COLUMNS[kind.kind]}
    refresh={['subsidiary-accounts', 'ledger-options', 'party-options']}
    deleted={`${kind.what[0].toUpperCase()}${kind.what.slice(1)} deleted`}
    deleteNote="The ledger account goes with it. This is only possible while nothing was ever posted to that account. The audit trail keeps a record of it."
  />
);
