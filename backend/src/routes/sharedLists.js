// The lists that bookings and vendors choose from. Each one says only what its form holds and what must be checked.
import { Router } from 'express';
import { z } from 'zod';
import { companyOf } from '../ledger/books.js';
import { mustBeFreePrefix } from '../ledger/prefixes.js';
import { AppError, fieldError } from '../lib/errors.js';
import { id, optionalId, optionalText, text } from '../lib/validate.js';
import { Books } from '../models/Books.js';
import { ChargeField, ServiceTemplate } from '../models/charges.js';
import { Booking } from '../models/Booking.js';
import { Invoice } from '../models/Invoice.js';
import { User } from '../models/User.js';
import {
  BookingCategory, City, Country, CreditTerm, CustomerType, DynamicField, FIELD_TYPES, FlightClass, FlightClassCategory, Gds, IataNumber, Room, RoomView,
  SERVICES, TERM_UNITS, TicketType, TourDocument, TransportSector, Vehicle, VisaType, VisitType, WorkingShift,
} from '../models/sharedLists.js';
import { Party } from '../models/Party.js';
import { Refund } from '../models/Refund.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { Vendor } from '../models/Vendor.js';
import { recordRoutes } from './records.js';

// The names that forms choose from. They are not private, so everyone who is signed in may read them.
export const listOptions = Router().get('/', async (request, response) => {
  const [books, countries, cities, flightClassCategories, ticketTypes] = await Promise.all([
    Books.findOne({ company: companyOf(request) }).select('defaults rules').lean(),
    Country.find().sort('name').select('code name').lean(),
    City.find().sort('name').select('code name country').lean(),
    FlightClassCategory.find().sort('name').select('name').lean(),
    TicketType.find().sort('createdAt _id').select('name').lean(),
  ]);
  response.json({ countries, cities, flightClassCategories, ticketTypes, defaults: books.defaults ?? {}, rules: books.rules ?? {} });
});

const PARTIES = 'customers, suppliers or sales officers';
const yes = (value) => (value ? 'Yes' : 'No');
const code = (label, max) => text(label, max).toUpperCase().regex(/^[A-Z0-9]+$/, 'Use letters and digits only.');
const prefix = (label) => text(label, 6).toUpperCase().regex(/^[A-Z]+$/, 'Use letters only, such as SI.');
const description = ['Description', optionalText('Description', 500)];

// `fields` is { name of the field: [label, rule] }. `usedBy` is a list of [model, field, 'cities']: a record that they use cannot be deleted.
function list(right, what, model, fields, { usedBy = [], ...more } = {}) {
  return recordRoutes({
    right,
    what,
    model,
    shared: true,
    schema: z.object(Object.fromEntries(Object.entries(fields).map(([key, [, rule]]) => [key, rule]))),
    text: (record) => Object.fromEntries(Object.entries(fields).map(([key, [label]]) => [label, typeof record[key] === 'boolean' ? yes(record[key]) : record[key]])),
    reference: 'name',
    searchIn: Object.keys(fields).filter((key) => model.schema.path(key).instance === 'String'),
    sort: { name: 1 },
    async canDelete({ session, record }) {
      for (const [user, field, names] of usedBy) {
        const count = await user.countDocuments({ [field]: record._id }).session(session);
        if (count) throw new AppError(409, `${record.name} is still used by ${names} (${count}), so it cannot be deleted. Change those first.`);
      }
    },
    ...more,
  });
}

// Adds the name of a chosen record to the audit text, and checks that it exists.
const chosen = (model, field, label) => ({
  text: (own) => async (record, session) => ({ ...own(record), [label]: (await model.findById(record[field]).session(session))?.name }),
  async prepare({ session, input }) {
    if (!await model.exists({ _id: input[field] }).session(session)) throw fieldError(field, `Choose ${label.toLowerCase()} from the list.`);
  },
});
const country = chosen(Country, 'country', 'Country');
const flightCategory = chosen(FlightClassCategory, 'category', 'Category');

const named = (right, what, label, model, detailsLabel = 'Description', more) => list(right, what, model, { name: [label, text(label, 100)], description: [detailsLabel, optionalText(detailsLabel, 500)] }, more);

const dynamicSchema = z.object({
  name: text('Label', 100),
  type: z.enum(FIELD_TYPES, 'Type is required.'),
  code: text('Unique ID', 50).regex(/^\w+$/, 'Use letters, digits and _ only, without spaces.'),
  value: text('Value', 1000),
  chargeField: optionalId,
  services: z.array(z.enum(SERVICES)).transform((services) => SERVICES.filter((service) => services.includes(service))),
  locked: z.boolean(),
}).superRefine(({ type, value, locked }, context) => {
  const problem = (path, message) => context.addIssue({ code: 'custom', path: [path], message });
  const choices = value.split(',').map((choice) => choice.trim());
  if (type === 'Combo' && (choices.includes('') || new Set(choices.map((choice) => choice.toLowerCase())).size < choices.length)) problem('value', 'Write each choice once, with one comma between them.');
  if (type === 'Combo' && locked) problem('locked', 'Staff choose from a Combo, so it cannot be locked.');
  if (type === 'Numeric' && !Number.isFinite(Number(value))) problem('value', 'Enter a number.');
});

export const SHARED_LISTS = {
  countries: list('countries', 'country', Country, { name: ['Country name', text('Country name', 100)], code: ['Country code', code('Country code', 3)] }, {
    usedBy: [[City, 'country', 'cities'], [Vendor, 'country', 'vendors'], [Party, 'country', PARTIES], [Invoice, 'passengers.nationality', 'passengers on invoices'], [Booking, 'country', 'bookings']],
  }),
  cities: list('cities', 'city', City, { name: ['City name', text('City name', 100)], code: ['City code', code('City code', 5)], country: ['Country', id('Country')] }, {
    usedBy: [[Vendor, 'city', 'vendors'], [Party, 'city', PARTIES]],
    populate: { path: 'country', select: 'name' },
    searchIn: ['name', 'code'],
    text: country.text((city) => ({ 'City name': city.name, 'City code': city.code })),
    async prepare(context) {
      await country.prepare(context);
      const { session, input, record } = context;
      if (!record || record.country.equals(input.country)) return;
      for (const [model, names] of [[Vendor, 'Vendors'], [Party, 'Customers, suppliers or sales officers']]) {
        if (await model.exists({ city: record._id }).session(session)) throw fieldError('country', `${names} use ${record.name}, so its country cannot change.`);
      }
    },
  }),
  'credit-terms': list('credit-terms', 'credit term', CreditTerm, {
    name: ['Term name', text('Term name', 100)],
    term: ['Term', z.number('Term is required.').int('Enter a whole number.').min(0, 'Enter 0 or more.').max(999, 'Enter at most 999.')],
    unit: ['Term unit', z.enum(TERM_UNITS, 'Term unit is required.')],
    description,
  }, { usedBy: [[Party, 'creditTerm', 'customers']], searchIn: ['name', 'description'], sort: { unit: 1, term: 1 } }),
  'customer-types': named('customer-types', 'customer type', 'Customer type name', CustomerType, 'Description', { usedBy: [[Party, 'customerType', 'customers']] }),
  'visit-types': list('visit-types', 'visit type', VisitType, {
    name: ['Title', text('Title', 100)],
    description,
    salePrefix: ['Sale invoice prefix', prefix('Sale invoice prefix')],
    refundPrefix: ['Refund invoice prefix', prefix('Refund invoice prefix')],
    block: ['Block visit type', z.boolean()],
  }, {
    shared: false,
    usedBy: [[Invoice, 'visitType', 'invoices'], [User, 'visitTypes', 'users']],
    async prepare({ session, books, input }) {
      if (input.salePrefix === input.refundPrefix) throw fieldError('refundPrefix', 'Sales and refunds need different prefixes.');
      await mustBeFreePrefix(session, books, input.salePrefix, 'salePrefix', { setting: 'invoicePrefix' });
      await mustBeFreePrefix(session, books, input.refundPrefix, 'refundPrefix', { setting: 'refundPrefix' });
    },
  }),
  'booking-categories': list('booking-categories', 'booking category', BookingCategory, { name: ['Title', text('Title', 100)], description, service: ['Category type', z.enum(SERVICES, 'Category type is required.')] }, { usedBy: [[PartyOpening, 'bookingCategory', 'opening invoices'], [Booking, 'category', 'bookings'], [Refund, 'rows.ticket.category', 'refunds']], sort: { service: 1, name: 1 } }),
  'ticket-types': list('ticket-types', 'ticket type', TicketType, { name: ['Category name', text('Category name', 100)] }, {
    usedBy: [[ServiceTemplate, 'charges.ticketType', 'service templates'], [Vendor, 'charges.ticketType', 'vendors'], [Party, 'charges.ticketType', PARTIES], [Booking, 'ticketType', 'tickets'], [Refund, 'rows.ticketType', 'refunds']],
  }),
  'flight-class-categories': list('flight-class-categories', 'flight class category', FlightClassCategory, { name: ['Category name', text('Category name', 100)] }, { usedBy: [[FlightClass, 'category', 'flight classes']] }),
  'flight-classes': list('flight-classes', 'flight class', FlightClass, { name: ['Class name', text('Class name', 50)], category: ['Category', id('Category')], description }, {
    usedBy: [[Booking, 'routes.flightClass', 'tickets'], [Booking, 'conjunctions.routes.flightClass', 'tickets'], [Refund, 'rows.ticket.routes.flightClass', 'refunds'], [Refund, 'rows.ticket.conjunctions.routes.flightClass', 'refunds']],
    populate: { path: 'category', select: 'name' },
    searchIn: ['name', 'description'],
    text: flightCategory.text((flightClass) => ({ 'Class name': flightClass.name, Description: flightClass.description })),
    prepare: flightCategory.prepare,
  }),
  gds: list('gds', 'GDS', Gds, { code: ['Code', text('Code', 20)], name: ['Name', text('Name', 100)], description }, { usedBy: [[Booking, 'gds', 'tickets'], [Refund, 'rows.ticket.gds', 'refunds']] }),
  'iata-numbers': named('iata-numbers', 'IATA number', 'IATA title', IataNumber, 'Description', { usedBy: [[Invoice, 'iataNumber', 'invoices']] }),
  rooms: named('rooms', 'room', 'Room name', Room, undefined, { usedBy: [[Booking, 'room', 'bookings']] }),
  'room-views': named('room-views', 'room view', 'Room view', RoomView, undefined, { usedBy: [[Booking, 'roomView', 'bookings']] }),
  vehicles: list('vehicles', 'vehicle', Vehicle, {
    name: ['Name', text('Name', 100)], make: ['Make', optionalText('Make', 100)], vehicleModel: ['Model', optionalText('Model', 100)],
    registration: ['Registration no.', text('Registration no.', 50).toUpperCase()], description,
  }, { usedBy: [[Booking, 'vehicle', 'bookings']] }),
  'transport-sectors': named('transport-sectors', 'transport sector', 'Title', TransportSector, undefined, { usedBy: [[Booking, 'transportSector', 'bookings']] }),
  'visa-types': named('visa-types', 'visa type', 'Name', VisaType, undefined, { usedBy: [[Booking, 'visaType', 'bookings']] }),
  'tour-documents': named('tour-documents', 'tour document', 'Tour document title', TourDocument, 'Description', { usedBy: [[Invoice, 'documents.document', 'invoices']] }),
  'working-shifts': named('working-shifts', 'working shift', 'Working shift title', WorkingShift, 'Details'),
  'dynamic-fields': recordRoutes({
    right: 'dynamic-fields',
    what: 'dynamic field',
    model: DynamicField,
    schema: dynamicSchema,
    async text(field, session) {
      return {
        Label: field.name, Type: field.type, 'Unique ID': field.code, Value: field.value, 'Field mapping': (await ChargeField.findById(field.chargeField).session(session))?.name,
        Vendor: field.services.join(', '), Lock: yes(field.locked),
      };
    },
    reference: 'name',
    searchIn: ['name', 'code', 'value', 'type'],
    sort: { name: 1 },
    populate: { path: 'chargeField', select: 'name' },
    async prepare({ session, books, input }) {
      if (input.chargeField && !await ChargeField.exists({ _id: input.chargeField, company: books.company }).session(session)) throw fieldError('chargeField', 'Choose a charge field from the list.');
    },
    async canDelete({ session, record }) {
      for (const [model, names] of [[Party, 'customers'], [Booking, 'bookings']]) {
        const count = await model.countDocuments({ 'dynamicFields.field': record._id }).session(session);
        if (count) throw new AppError(409, `${record.name} is still used by ${names} (${count}), so it cannot be deleted. Change those first.`);
      }
    },
  }),
};
