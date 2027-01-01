// The lists that bookings and vendors choose from. Each page only describes its columns and its form.
import { LoadError, Loading, Page } from '@/components/Page';
import { RecordPage } from '@/components/RecordPage';
import { asOptions, useCharges, useLists } from '@/hooks/useLists';
import { VENDORS } from '@/lib/services';

const yes = (value) => (value ? 'Yes' : 'No');
const same = (values) => values.map((value) => ({ value, label: value }));
const wide = 'sm:col-span-2';
const descriptionColumn = { label: 'Description', value: (row) => row.description };
const description = { name: 'description', label: 'Description', multiline: true, className: wide };

// Waits for the names that a form chooses from. `use` is the hook that loads them.
function WithData({ use, title, children }) {
  const { data, error, refetch } = use();
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (!data) return <Page title={title}><Loading /></Page>;
  return children(data);
}

const List = (props) => <RecordPage nameOf={(row) => row.name} empty={`There is no ${props.what} yet.`} {...props} />;

// The lists that hold only a name and a description.
const NamedList = ({ name, title, what, label, column = 'Name', details = 'Description' }) => (
  <List
    name={name}
    title={title}
    what={what}
    columns={[{ label: column, value: (row) => row.name }, descriptionColumn]}
    fields={[{ name: 'name', label, required: true, className: wide }, { ...description, label: details }]}
  />
);
export const CustomerTypes = () => <NamedList name="customer-types" title="Customer types" what="customer type" label="Customer type name" />;
export const IataNumbers = () => <NamedList name="iata-numbers" title="IATA numbers" what="IATA number" label="IATA title" />;
export const Rooms = () => <NamedList name="rooms" title="Rooms" what="room" label="Room name" column="Room name" />;
export const RoomViews = () => <NamedList name="room-views" title="Room views" what="room view" label="Room view" column="Room view" />;
export const TransportSectors = () => <NamedList name="transport-sectors" title="Transport sectors" what="transport sector" label="Title" column="Title" />;
export const VisaTypes = () => <NamedList name="visa-types" title="Visa types" what="visa type" label="Name" />;
export const TourDocuments = () => <NamedList name="tour-documents" title="Tour documents" what="tour document" label="Tour document title" column="Title" />;
export const WorkingShifts = () => <NamedList name="working-shifts" title="Working shifts" what="working shift" label="Working shift title" details="Details" />;

export const Countries = () => (
  <List
    name="countries"
    title="Countries"
    what="country"
    columns={[{ label: 'Country name', value: (row) => row.name }, { label: 'Country code', value: (row) => row.code }]}
    fields={[{ name: 'name', label: 'Country name', required: true }, { name: 'code', label: 'Country code', required: true, maxLength: 3, hint: 'Such as PK' }]}
  />
);

export const Cities = () => (
  <WithData use={useLists} title="Cities">
    {({ countries }) => (
      <List
        name="cities"
        title="Cities"
        what="city"
        columns={[{ label: 'City name', value: (row) => row.name }, { label: 'City code', value: (row) => row.code }, { label: 'Country', value: (row) => row.country?.name }]}
        fields={[
          { name: 'name', label: 'City name', required: true },
          { name: 'code', label: 'City code', required: true, maxLength: 5, hint: 'The IATA code where there is one, such as KHI' },
          { name: 'country', label: 'Country', type: 'search', required: true, options: asOptions(countries), className: wide },
        ]}
      />
    )}
  </WithData>
);

export const CreditTerms = () => (
  <List
    name="credit-terms"
    title="Credit terms"
    what="credit term"
    intro="How long a customer or supplier may take to pay."
    columns={[{ label: 'Term name', value: (row) => row.name }, { label: 'Term and unit', value: (row) => `${row.term} ${row.unit.toLowerCase()}${row.term === 1 ? '' : 's'}` }, descriptionColumn]}
    fields={[
      { name: 'name', label: 'Term name', required: true, className: wide },
      { name: 'term', label: 'Term', type: 'whole', required: true, maxLength: 3, hint: '0 means payment is due the same day.' },
      { name: 'unit', label: 'Term unit', type: 'select', required: true, options: same(['Day', 'Week', 'Month']) },
      description,
    ]}
  />
);

const prefixProblem = (text) => !/^[a-z]+$/i.test(text.trim()) && 'Use letters only, such as SI.';
export const VisitTypes = () => (
  <List
    name="visit-types"
    title="Visit types"
    what="visit type"
    intro="The visit type of an invoice sets the letters its number starts with. Invoices already saved keep their number."
    columns={[
      { label: 'Name', value: (row) => row.name },
      descriptionColumn,
      { label: 'Sale invoice prefix', value: (row) => row.salePrefix },
      { label: 'Refund invoice prefix', value: (row) => row.refundPrefix },
      { label: 'Block visit type', value: (row) => yes(row.block) },
    ]}
    fields={[
      { name: 'name', label: 'Title', required: true, className: wide },
      description,
      { name: 'salePrefix', label: 'Sale invoice prefix', required: true, maxLength: 6, check: prefixProblem },
      { name: 'refundPrefix', label: 'Refund invoice prefix', required: true, maxLength: 6, check: (text, { salePrefix }) => prefixProblem(text) || (text.trim().toUpperCase() === salePrefix.trim().toUpperCase() && 'Sales and refunds need different prefixes.') },
      { name: 'block', label: 'Block visit type', type: 'tick' },
    ]}
  />
);

export const BookingCategories = () => (
  <List
    name="booking-categories"
    title="Booking categories"
    what="booking category"
    columns={[{ label: 'Name', value: (row) => row.name }, descriptionColumn, { label: 'Category type', value: (row) => row.service }]}
    fields={[{ name: 'name', label: 'Title', required: true }, { name: 'service', label: 'Category type', type: 'select', required: true, options: same(VENDORS.map((vendor) => vendor.service)) }, description]}
  />
);

export const TicketTypes = () => (
  <List
    name="ticket-types"
    title="Ticket types"
    what="ticket type"
    intro="International and domestic tickets post to different accounts. A new type needs its accounts on the Service templates page before its tickets can be posted."
    columns={[{ label: 'Category name', value: (row) => row.name }]}
    fields={[{ name: 'name', label: 'Category name', required: true, className: wide }]}
  />
);

export const FlightClassCategories = () => (
  <List
    name="flight-class-categories"
    title="Flight class categories"
    what="flight class category"
    columns={[{ label: 'Category name', value: (row) => row.name }]}
    fields={[{ name: 'name', label: 'Category name', required: true, className: wide }]}
  />
);

export const FlightClasses = () => (
  <WithData use={useLists} title="Flight classes">
    {({ flightClassCategories }) => (
      <List
        name="flight-classes"
        title="Flight classes"
        what="flight class"
        columns={[{ label: 'Flight class name', value: (row) => row.name }, { label: 'Category', value: (row) => row.category?.name }, descriptionColumn]}
        fields={[
          { name: 'name', label: 'Class name', required: true, maxLength: 50, hint: 'The letter on the ticket, such as Y' },
          { name: 'category', label: 'Category', type: 'select', required: true, options: flightClassCategories.map(({ _id, name }) => ({ value: _id, label: name })) },
          description,
        ]}
      />
    )}
  </WithData>
);

export const GdsList = () => (
  <List
    name="gds"
    title="GDS"
    what="GDS"
    intro="The reservation systems that tickets are booked in."
    columns={[{ label: 'Code', value: (row) => row.code }, { label: 'Name', value: (row) => row.name }, descriptionColumn]}
    fields={[{ name: 'code', label: 'Code', required: true, maxLength: 20 }, { name: 'name', label: 'Name', required: true }, description]}
  />
);

export const Vehicles = () => (
  <List
    name="vehicles"
    title="Vehicles"
    what="vehicle"
    nameOf={(row) => `${row.name} ${row.registration}`}
    columns={[
      { label: 'Name', value: (row) => row.name },
      { label: 'Make', value: (row) => row.make },
      { label: 'Model', value: (row) => row.vehicleModel },
      { label: 'Registration number', value: (row) => row.registration },
      descriptionColumn,
    ]}
    fields={[{ name: 'name', label: 'Name', required: true }, { name: 'make', label: 'Make' }, { name: 'vehicleModel', label: 'Model' }, { name: 'registration', label: 'Registration no.', required: true, maxLength: 50 }, description]}
  />
);

export const DynamicFields = () => (
  <WithData use={useCharges} title="Dynamic fields">
    {({ fields }) => (
      <List
        name="dynamic-fields"
        title="Dynamic fields"
        what="dynamic field"
        intro="Extra fields that you add to the booking forms."
        columns={[
          { label: 'Label', value: (row) => row.name },
          { label: 'Unique code', value: (row) => row.code },
          { label: 'Values', value: (row) => row.value },
          { label: 'Type', value: (row) => row.type },
          { label: 'Field mapping', value: (row) => row.chargeField?.name },
        ]}
        fields={[
          { name: 'name', label: 'Label', required: true },
          { name: 'type', label: 'Type', type: 'select', required: true, options: same(['Numeric', 'Combo', 'Text']) },
          { name: 'code', label: 'Unique ID', required: true, maxLength: 50, hint: 'Letters, digits and _, such as visa_number', check: (code) => !/^\w+$/.test(code.trim()) && 'Use letters, digits and _ only, without spaces.' },
          { name: 'value', label: 'Value', required: true, maxLength: 1000, hint: 'For a Combo, the choices with commas between them. Otherwise what a booking starts with.' },
          { name: 'chargeField', label: 'Field mapping', type: 'search', options: fields.map(({ _id, name, service }) => ({ _id, title: `${name}, ${service}` })), emptyLabel: 'None', hint: 'The charge that this field belongs to on the booking form.', className: wide },
          { name: 'services', label: 'Vendor', type: 'ticks', options: same(VENDORS.map((vendor) => vendor.service)), className: wide },
          { name: 'locked', label: 'Lock: staff cannot change the value on a booking', type: 'tick', className: wide },
        ]}
      />
    )}
  </WithData>
);
