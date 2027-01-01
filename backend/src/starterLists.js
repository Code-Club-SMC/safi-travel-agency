// What the shared lists hold on the first day: the countries of the world, and the usual names of the trade.
import { inTransaction } from './database.js';
import { Company } from './models/Company.js';
import { MessageTemplate } from './models/Message.js';
import { Country, CustomerType, FlightClassCategory, Gds, Room, TicketType } from './models/sharedLists.js';

// Codes that are out of use, or that are not a country.
const NOT_COUNTRIES = 'AC AN BU CP CQ CS DD DG DY EA EU EZ FX HV IC NH QO RH SU TA TP UK UN VD XA XB YD YU ZR ZZ'.split(' ');

function countries() {
  const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  return letters.flatMap((first) => letters.map((second) => first + second))
    .filter((code) => names.of(code) && !NOT_COUNTRIES.includes(code))
    .map((code) => ({ code, name: names.of(code) }));
}
const named = (...names) => names.map((name) => ({ name }));

// A company starts with these. It changes nothing once a company has had one, so a message that the agency deletes never comes back.
const MESSAGES = [
  ['Payment reminder', 'Customer payment', 'Dear {name}, this is a reminder that {amount} is payable to {agency} as at {date}. Please arrange the payment. If you have already paid, please send us the details. Thank you.'],
  ['Overdue payment', 'Customer payment', 'Dear {name}, {overdue} of your balance of {amount} with {agency} is overdue since {due}. Please pay it as soon as you can. Thank you.'],
  ['Payment to a supplier', 'Supplier payment', 'Dear {name}, our records show {amount} payable to you as at {date}. Please confirm that this agrees with your statement. {agency}'],
  ['Refund ready', 'Money to give back', 'Dear {name}, {amount} is ready to be returned to you. Please tell us how you would like to receive it. {agency}'],
  ['Invoice details', 'Invoice', 'Dear {name}, your invoice {invoice} of {date} from {agency} is {amount}. Thank you for travelling with us.'],
  ['General message', 'General', 'Dear {name}, '],
].map(([name, use, text]) => ({ name, use, text }));
export async function createMessages(session, company) {
  await MessageTemplate.insertMany(MESSAGES.map((message) => ({ ...message, company })), { session });
  await Company.updateOne({ _id: company }, { messagesReady: true }, { session });
}
// For companies from before there were messages.
export async function createMissingMessages() {
  for (const { _id } of await Company.find({ messagesReady: { $ne: true } }).select('_id').lean()) await inTransaction((session) => createMessages(session, _id));
}

// It changes nothing once there are countries, so a name that the agency deletes never comes back.
export async function createStarterLists() {
  if (await Country.exists({})) return;
  await inTransaction(async (session) => {
    await Country.insertMany(countries(), { session });
    await CustomerType.insertMany(named('Travel Agent', 'Corporate Client'), { session });
    await TicketType.insertMany(['International', 'Domestic'].map((name) => ({ name, standard: name })), { session });
    await FlightClassCategory.insertMany(named('Economy', 'Premium Economy', 'Business'), { session });
    await Gds.insertMany([{ code: '1G', name: 'Galileo' }, { code: '1A', name: 'Amadeus' }, { code: '1S', name: 'Abacus' }, { code: 'WEB', name: 'Web' }], { session });
    await Room.insertMany(named('Sharing', 'Quad', 'Triple', 'Double', 'Single'), { session });
  });
}
