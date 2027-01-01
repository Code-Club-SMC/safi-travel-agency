// Every page and report that can be allowed or refused. Each phase adds its own.
// A right is written as "resource:action", for example "users:view".
export const ACTIONS = ['create', 'view', 'update', 'delete', 'lock', 'unlock'];

const ALL = ['create', 'view', 'update', 'delete'];
const SETTING = ['view', 'update'];
const REPORT = ['view'];
const page = (category) => (key, name, actions) => ({ key, name, category, actions });
const [master, agency, vendor, invoice, voucher, preference, batch, utility, finance, customer, supplier, sales, airline, officer, travel, message, report] = ['Master forms', 'Agency users', 'Vendors', 'Invoices', 'Voucher', 'Preferences', 'Batch', 'Utility', 'Finance reports', 'Customer reports', 'Supplier reports', 'Sales reports', 'Airline reports', 'SPO reports', 'Umrah reports', 'Notifications', 'Reports'].map(page);

// Every page and report of the ledger. All of them need the names of accounts to choose from.
const LEDGER = [
  master('currencies', 'Currencies', ALL),
  master('exchange-rates', 'Currency exchange rates', ALL),
  master('cost-centres', 'Cost centres', ALL),
  master('voucher-types', 'Voucher types', ALL),
  master('allocation-voucher-types', 'Allocation voucher types', ALL),
  master('financial-report-setup', 'Financial report setup', SETTING),
  agency('control-accounts', 'Control accounts', ALL),
  agency('subsidiary-accounts', 'Subsidiary accounts', ALL),
  agency('account-setup', 'Account setup', SETTING),
  agency('branch-settlement', 'Branch settlement', SETTING),
  agency('calendar-periods', 'Calendar periods', ACTIONS), // lock closes a period, unlock reopens it
  agency('period-closing', 'Period closing', ALL),
  agency('budget-periods', 'Budget periods', ALL),
  agency('cheque-books', 'Cheque books', ALL),
  agency('opening-cheques', 'Cheques from before go-live', ALL),
  voucher('journal-vouchers', 'Journal vouchers', ACTIONS),
  voucher('closing-vouchers', 'Closing voucher (opening balance equity)', ['create', 'view']),
  preference('numbering-scheme', 'Numbering scheme', SETTING),
  preference('date-lock', 'Date lock', SETTING),
  preference('booking-defaults', 'Booking defaults', SETTING),
  preference('booking-rules', 'Rule checkboxes', SETTING),
  preference('invoice-footers', 'Invoice and Umrah voucher footers', SETTING),
  preference('statement-footer', 'Customer account statement footer', SETTING),
  batch('voucher-posting', 'Voucher posting', SETTING),
  batch('voucher-unposting', 'Voucher unposting', SETTING),
  batch('voucher-delete', 'Voucher delete', ['view', 'delete']),
  finance('cash-bank-book', 'Cash and bank book', REPORT),
  finance('bank-reconciliation', 'Bank reconciliation', REPORT),
  finance('trial-balance', 'Trial balance', REPORT),
  finance('income-statement', 'Income statement', REPORT),
  finance('profit-loss-by-month', 'Profit and loss by month', REPORT),
  finance('balance-sheet', 'Balance sheet', REPORT),
  finance('balance-sheet-ii', 'Balance sheet II', REPORT),
  finance('financial-position', 'Financial position', REPORT),
  finance('cash-in-out', 'Cash in and out', REPORT),
  finance('general-ledger', 'General ledger', REPORT),
  finance('general-ledger-detail', 'General ledger detail', REPORT),
  finance('ledger-summary', 'Ledger summary', REPORT),
  finance('chart-of-accounts', 'Chart of accounts', REPORT),
  finance('month-wise-expenditure', 'Month-wise expenditure', REPORT),
  finance('branch-wise-expenditure', 'Branch-wise expenditure summary', REPORT),
  finance('fixed-assets', 'Fixed assets', REPORT),
  finance('all-vouchers', 'All vouchers statement', REPORT),
  finance('vouchers-by-cheque-status', 'Vouchers by cheque status', REPORT),
  finance('bulk-vouchers', 'Bulk voucher print', REPORT),
];
// The pages of receipts and payments. Each needs the accounts, and the customers and suppliers.
const RECEIPTS = [
  voucher('customer-receipts', 'Customer receipts', ACTIONS),
  voucher('customer-payments', 'Customer payments', ACTIONS),
  voucher('supplier-receipts', 'Supplier receipts', ACTIONS),
  voucher('supplier-payments', 'Supplier payments', ACTIONS),
  voucher('other-receipts', 'Other receipts: expenses, salaries, loans, transfers', ACTIONS),
  voucher('allocations', 'Allocations', ['create', 'view', 'delete']), // delete releases one
  batch('receipt-posting', 'Receipt posting', SETTING),
  batch('receipt-unposting', 'Receipt unposting', SETTING),
  batch('receipt-delete', 'Receipt delete', ['view', 'delete']),
];
export const RECEIPT_RIGHTS = RECEIPTS.map((resource) => `${resource.key}:view`);
export const LEDGER_RIGHTS = [...LEDGER, ...RECEIPTS].map((resource) => `${resource.key}:view`);

// The lists that bookings and vendors choose from.
const LISTS = [
  master('countries', 'Countries', ALL),
  master('cities', 'Cities', ALL),
  master('credit-terms', 'Credit terms', ALL),
  agency('customer-types', 'Customer types', ALL),
  master('visit-types', 'Visit types', ALL),
  master('booking-categories', 'Booking categories', ALL),
  master('ticket-types', 'Ticket types', ALL),
  master('flight-class-categories', 'Flight class categories', ALL),
  master('flight-classes', 'Flight classes', ALL),
  master('gds', 'GDS', ALL),
  master('iata-numbers', 'IATA numbers', ALL),
  master('rooms', 'Rooms', ALL),
  master('room-views', 'Room views', ALL),
  master('vehicles', 'Vehicles', ALL),
  master('transport-sectors', 'Transport sectors', ALL),
  master('visa-types', 'Visa types', ALL),
  master('tour-documents', 'Tour documents', ALL),
  master('working-shifts', 'Working shifts', ALL),
];

// The pages that decide what a booking charges and which accounts it posts to. All of them choose from the charge fields and the accounts.
const CHARGES = [
  master('dynamic-fields', 'Dynamic fields', ALL),
  master('city-taxes', 'City taxes', ALL),
  master('edi-mapping', 'EDI field mapping', ALL), // chooses from the charge fields and city taxes
  vendor('airline-vendors', 'Airline vendors', ALL),
  vendor('hotel-vendors', 'Hotel vendors', ALL),
  vendor('transport-vendors', 'Transport vendors', ALL),
  vendor('visa-vendors', 'Visa vendors', ALL),
  vendor('insurance-vendors', 'Insurance vendors', ALL),
  vendor('general-vendors', 'General vendors', ALL),
  preference('charge-fields', 'Charge fields', ALL),
  preference('service-templates', 'Service templates', SETTING),
  preference('fixed-charge-fields', 'Fixed charge fields', SETTING),
  preference('other-payable-charge-fields', 'Other payable charge fields', SETTING),
];
// Customers, suppliers, sales officers and the batch policy use the same charge form.
export const CHARGE_RIGHTS = [...CHARGES.map((resource) => resource.key), 'customers', 'suppliers', 'sales-officers', 'customer-batch-policy'].map((key) => `${key}:view`);

// The people and businesses that the agency deals with.
const PARTIES = [
  agency('customers', 'Customers', ALL),
  agency('suppliers', 'Suppliers', ALL),
  agency('customer-openings', 'Customer opening balances', ACTIONS),
  agency('supplier-openings', 'Supplier opening balances', ACTIONS),
  agency('sales-officers', 'Sales officers', ALL),
  agency('staff', 'Staff', ALL),
];

export const PARTY_RIGHTS = ['customers:view', 'suppliers:view', 'sales-officers:view', 'staff:view'];
// Everything that chooses from the customers and suppliers.
const PARTY_REPORTS = [
  agency('customer-batch-policy', 'Customer batch policy', SETTING),
  agency('reconciliation-file', 'Account reconciliation, generate', REPORT),
  customer('customer-list', 'Customer list', REPORT),
  customer('customer-balance', 'Customer balance', REPORT),
  customer('customer-general-ledger', 'Customer general ledger', REPORT),
  customer('customer-multi-currency', 'Customer multi-currency', REPORT),
  customer('customer-supplier-statement', 'Customer and supplier account statement', REPORT),
  customer('receivables-payables', 'Receivables and payables', REPORT),
  customer('customer-receipt-statement', 'Customer receipt statement', REPORT),
  customer('customer-receipt-summary', 'Customer receipt summary', REPORT),
  customer('customer-payment-statement', 'Customer payment statement', REPORT),
  customer('customer-payment-summary', 'Customer payment summary', REPORT),
  customer('customer-statement', 'Customer account statement', REPORT),
  customer('customer-statement-short', 'Customer statement without breakup', REPORT),
  customer('customer-position', 'Customer position', REPORT),
  customer('customer-position-detail', 'Customer position detail', REPORT),
  customer('customer-full-position', 'Customer full position', REPORT),
  customer('customer-position-by-month', 'Customer position by month', REPORT),
  customer('customer-position-by-category', 'Customer position by category', REPORT),
  customer('customer-exposure', 'Customer exposure', REPORT),
  customer('customer-ageing', 'Customer ageing', REPORT),
  customer('invoice-ageing', 'Invoice ageing', REPORT),
  customer('client-ageing', 'Client-wise ageing', REPORT),
  customer('periodic-outstanding', 'Periodic client outstanding', REPORT),
  supplier('supplier-list', 'Supplier list', REPORT),
  supplier('supplier-statement', 'Supplier account statement', REPORT),
  supplier('supplier-position', 'Supplier position', REPORT),
  supplier('supplier-position-detail', 'Supplier position detail', REPORT),
  supplier('supplier-ageing', 'Supplier invoice ageing', REPORT),
  supplier('invoice-payments', 'Invoice payments', REPORT),
  supplier('account-reconciliation', 'Account reconciliation', REPORT),
];
// Selling: invoices with their tickets, and the seats that were bought as a group.
const SALES = [
  invoice('sale-invoices', 'Sale invoices', ACTIONS),
  invoice('refund-invoices', 'Refund invoices', ACTIONS),
  invoice('opening-refunds', 'Opening refund invoices', ACTIONS),
  invoice('ticket-voids', 'Void tickets, on the sale invoice', ['create', 'view', 'delete']), // delete takes a void back
  invoice('pnr-blocks', 'PNR blocks', ALL),
  invoice('seat-allocations', 'Seat allocation', ALL),
  invoice('invoice-permissions', 'Edit invoice permission', ['create', 'view', 'delete']),
  invoice('email-invoices', 'Email invoices', ['create', 'view']),
  utility('general-search', 'General search', REPORT),
  utility('upload-invoices', 'Upload invoices from Excel', ['create', 'view']),
  utility('upload-mir', 'Upload MIR files', ['create', 'view']),
  batch('invoice-posting', 'Invoice posting', SETTING),
  batch('invoice-unposting', 'Invoice unposting', SETTING),
  batch('invoice-delete', 'Invoice delete', ['view', 'delete']),
  batch('refund-posting', 'Refund posting', SETTING),
  batch('refund-unposting', 'Refund unposting', SETTING),
  batch('refund-delete', 'Refund delete', ['view', 'delete']),
];
// The sales reports. All of them read the posted bookings.
const SALES_REPORTS = [
  sales('sale-invoice-query', 'Sale invoice query', REPORT),
  sales('customized-invoice', 'Customized invoice', REPORT),
  sales('bulk-invoices', 'Bulk invoice print', REPORT),
  sales('daily-sales', 'Daily sales', REPORT),
  sales('daily-sales-ii', 'Daily sales II', REPORT),
  sales('daily-sales-by-customer', 'Daily sales by customer', REPORT),
  sales('bulk-refunds', 'Bulk refund print', REPORT),
  sales('daily-sales-refunds', 'Daily sales and refunds', REPORT),
  sales('net-sales', 'Net sales', REPORT),
  sales('daily-ticket-refunds', 'Daily ticket refunds', REPORT),
  sales('refund-status', 'Refund status', REPORT),
  sales('void-tickets', 'Void tickets', REPORT),
  sales('daily-ticket-sales', 'Daily ticket sales', REPORT),
  sales('daily-ticket-sales-excel', 'Daily ticket sales, Excel', REPORT),
  sales('daily-ticket-sales-excel-2', 'Daily ticket sales, Excel II', REPORT),
  sales('daily-ticket-sales-excel-3', 'Daily ticket sales, Excel III', REPORT),
  sales('daily-sales-tax', 'Daily sales tax total', REPORT),
  sales('daily-sales-tax-by-supplier', 'Daily sales tax total by supplier', REPORT),
  sales('sales-tax-gst', 'Sales tax, GST', REPORT),
  sales('sales-tax-sst', 'Sales tax, SST', REPORT),
  sales('customer-tax-collection', 'Customer tax collection', REPORT),
  sales('airline-tax-collection', 'Airline tax collection', REPORT),
  sales('ledger-by-passenger', 'Ledger by passenger', REPORT),
  sales('general-ledger-by-booking', 'General ledger by booking', REPORT),
  sales('customer-performance', 'Customer performance', REPORT),
  sales('customer-performance-by-category', 'Customer performance by category', REPORT),
  sales('master-productivity', 'Master productivity', REPORT),
  sales('visa-daily-sales', 'Proposed visa daily sales', REPORT),
  travel('umrah-hotel-voucher', 'Umrah hotel voucher', REPORT),
  travel('hotel-voucher', 'Hotel voucher', REPORT),
  travel('hotel-check-in', 'Hotel check-in', REPORT),
  travel('service-voucher', 'Service voucher', REPORT),
  airline('airline-sectors', 'Airline sector-wise', REPORT),
  airline('airline-sector-summary', 'Airline sector summary', REPORT),
  airline('airline-sales-summary', 'Airline sales summary', REPORT),
  airline('pnrs-by-airline', 'PNRs by airline', REPORT),
  airline('pnr-wise', 'PNR-wise', REPORT),
  airline('tickets-by-class', 'Tickets by class', REPORT),
  airline('airline-fortnightly', 'Airline fortnightly', REPORT),
  airline('overall-fortnightly', 'Overall fortnightly', REPORT),
  airline('bsp-reconciliation', 'BSP reconciliation', REPORT),
  airline('client-fortnight-wht', 'Client fortnightly withholding tax', REPORT),
  airline('wht-letter', 'Withholding tax letter', REPORT),
  airline('psa-pia', 'PIA sales and refunds (PSA)', REPORT),
  airline('psa-etihad', 'Etihad sales and refunds (PSA)', REPORT),
  airline('psa-etihad-summary', 'Etihad sales and refunds summary', REPORT),
  airline('psa-gulf', 'Gulf Air sales and refunds', REPORT),
  airline('psa-gulf-summary', 'Gulf Air sales and refunds summary', REPORT),
  airline('psa-qatar', 'Qatar sales and refunds', REPORT),
  airline('psa-qatar-summary', 'Qatar sales and refunds summary', REPORT),
  officer('spo-invoice-ageing', 'SPO invoice ageing', REPORT),
  officer('spo-position-detail', 'SPO position detail', REPORT),
  officer('spo-performance', 'SPO performance', REPORT),
  officer('spo-commission', 'SPO commission', REPORT),
  officer('customer-position-by-spo', 'Customer position by SPO', REPORT),
  officer('daily-sales-by-spo-ii', 'Daily sales by SPO II', REPORT),
  officer('daily-sales-by-spo-iii', 'Daily sales by SPO III', REPORT),
];
// These pages also choose from the accounts and currencies of the ledger.
export const SALES_LEDGER_RIGHTS = ['sale-invoices', 'refund-invoices', 'opening-refunds', 'refund-posting', 'refund-unposting', 'refund-delete', 'general-search', 'pnr-blocks', 'seat-allocations', 'invoice-posting', 'invoice-unposting', 'invoice-delete', 'general-ledger-by-booking'].map((key) => `${key}:view`);
export const PARTY_CHOICE_RIGHTS = [...[...PARTY_REPORTS, ...SALES_REPORTS].map((resource) => `${resource.key}:view`), ...RECEIPT_RIGHTS];
const IMPORTS = [
  utility('import-customers', 'Import customers', ['create', 'view']),
  utility('import-customer-openings', 'Import customer opening invoices', ['create', 'view']),
  utility('import-suppliers', 'Import suppliers', ['create', 'view']),
  utility('import-supplier-openings', 'Import supplier opening invoices', ['create', 'view']),
];

export const RESOURCES = [
  agency('companies', 'Companies and branches', ['create', 'view', 'update']),
  agency('branch-images', 'Branch images', SETTING),
  agency('groups', 'User groups', ALL),
  agency('users', 'Users', ['create', 'view', 'update']),
  ...LEDGER,
  ...RECEIPTS,
  ...LISTS,
  ...CHARGES,
  ...PARTIES,
  ...IMPORTS,
  ...SALES,
  ...PARTY_REPORTS,
  ...SALES_REPORTS,
  message('notifications', 'Notifications, for the pages that the user may open', REPORT),
  message('whatsapp-messages', 'WhatsApp messages', ['create', 'view', 'update']), // update says that one was sent or cancelled
  message('message-templates', 'Ready-made messages', ALL),
  report('audit-trail', 'Audit trail', REPORT),
  report('self-check', 'Nightly check of the books', REPORT),
];

export const ALL_RIGHTS = RESOURCES.flatMap((resource) => resource.actions.map((action) => `${resource.key}:${action}`));

// Nobody can change what they cannot see, so any right on a page includes viewing it.
export function withView(rights) {
  return [...new Set(rights.flatMap((right) => [right, `${right.split(':')[0]}:view`]))].sort();
}

export function describeRights(rights) {
  return RESOURCES.map((resource) => {
    const actions = resource.actions.filter((action) => rights.includes(`${resource.key}:${action}`));
    return actions.length ? `${resource.name} (${actions.join(', ')})` : '';
  }).filter(Boolean).join('; ');
}
