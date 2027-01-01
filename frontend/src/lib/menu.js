import {
  Armchair, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, BadgeCheck, BedDouble, BookOpen, BookOpenText, BookUser, Building2, Bus, CalendarClock, CalendarDays, CalendarRange, CalendarX2, Car, CheckCheck, Clock, Coins, Contact, FileText, FileUp,
  FolderTree, Globe, HandCoins, Handshake, Hash, History, Hotel, IdCard, Image, KeyRound, Landmark, Layers, LayoutTemplate, ListChecks, ListPlus, ListTree, LockKeyhole, MapPin, MonitorSmartphone, Mountain, Network, NotebookPen,
  Bell, Link2, Mail, MessageCircle, MessageSquareText, Package, PanelBottom, PanelsTopLeft, Percent, PiggyBank, Pin, Plane, PlaneTakeoff, Printer, ReceiptText, Route, Scale, ScrollText, Search, ShieldCheck, ShieldPlus, SlidersHorizontal, Split, Stamp, Store, Tags, Target, Ticket, TicketsPlane,
  ChartColumn, ChartNoAxesColumn, TableProperties, Trash2, Truck, Undo2, Users, UserStar, UsersRound, Wallet,
} from 'lucide-react';
import { PAGE_NOTES } from '@/lib/pageNotes';
import { IMPORTS, PARTIES } from '@/lib/parties';
import { RECEIPT_PAGES } from '@/lib/receipts';
import { VENDORS } from '@/lib/services';
import { AIRLINE_REPORTS } from '@/reports/airlines';
import { OFFICER_REPORTS } from '@/reports/officers';
import { REFUND_REPORTS } from '@/reports/refunds';
import { SALES_REPORTS } from '@/reports/sales';
import { UMRAH_REPORTS } from '@/reports/services';

const PARTY_ICONS = { customer: UsersRound, supplier: Store, officer: UserStar, staff: IdCard };
const RECEIPT_ICONS = { 'customer-receipts': ArrowDownToLine, 'customer-payments': ArrowUpFromLine, 'supplier-receipts': Truck, 'supplier-payments': HandCoins, 'other-receipts': Wallet };
const VENDOR_ICONS = { Ticket: Plane, Hotel, Transport: Bus, Visa: Stamp, Insurance: ShieldPlus, General: Package };

const reportPages = (reports) => reports.map(({ name, title, icon }) => ({ title, path: `/reports/${name}`, right: `${name}:view`, icon }));

// Each phase adds its pages here. A page shows only when the user has the right to view it.
export const MENU = [
  {
    title: 'Master forms',
    icon: Layers,
    pages: [
      { title: 'Currencies', path: '/currencies', right: 'currencies:view', icon: Coins },
      { title: 'Exchange rates', path: '/exchange-rates', right: 'exchange-rates:view', icon: ArrowLeftRight },
      { title: 'Cost centres', path: '/cost-centres', right: 'cost-centres:view', icon: Target },
      { title: 'Voucher types', path: '/voucher-types', right: 'voucher-types:view', icon: Tags },
      { title: 'Allocation voucher types', path: '/allocation-voucher-types', right: 'allocation-voucher-types:view', icon: Tags },
      { title: 'Financial report setup', path: '/financial-report-setup', right: 'financial-report-setup:view', icon: PanelsTopLeft },
      { title: 'Countries', path: '/countries', right: 'countries:view', icon: Globe },
      { title: 'Cities', path: '/cities', right: 'cities:view', icon: MapPin },
      { title: 'City taxes', path: '/city-taxes', right: 'city-taxes:view', icon: Percent },
      { title: 'EDI field mapping', path: '/edi-mapping', right: 'edi-mapping:view', icon: ArrowLeftRight },
      { title: 'Credit terms', path: '/credit-terms', right: 'credit-terms:view', icon: CalendarClock },
      { title: 'Visit types', path: '/visit-types', right: 'visit-types:view', icon: ReceiptText },
      { title: 'Booking categories', path: '/booking-categories', right: 'booking-categories:view', icon: Layers },
      { title: 'Dynamic fields', path: '/dynamic-fields', right: 'dynamic-fields:view', icon: ListPlus },
      { title: 'Ticket types', path: '/ticket-types', right: 'ticket-types:view', icon: Ticket },
      { title: 'Flight class categories', path: '/flight-class-categories', right: 'flight-class-categories:view', icon: Armchair },
      { title: 'Flight classes', path: '/flight-classes', right: 'flight-classes:view', icon: PlaneTakeoff },
      { title: 'GDS', path: '/gds', right: 'gds:view', icon: MonitorSmartphone },
      { title: 'IATA numbers', path: '/iata-numbers', right: 'iata-numbers:view', icon: BadgeCheck },
      { title: 'Rooms', path: '/rooms', right: 'rooms:view', icon: BedDouble },
      { title: 'Room views', path: '/room-views', right: 'room-views:view', icon: Mountain },
      { title: 'Vehicles', path: '/vehicles', right: 'vehicles:view', icon: Car },
      { title: 'Transport sectors', path: '/transport-sectors', right: 'transport-sectors:view', icon: Route },
      { title: 'Visa types', path: '/visa-types', right: 'visa-types:view', icon: Stamp },
      { title: 'Tour documents', path: '/tour-documents', right: 'tour-documents:view', icon: FileText },
      { title: 'Working shifts', path: '/working-shifts', right: 'working-shifts:view', icon: Clock },
    ],
  },
  {
    title: 'Agency users',
    icon: Users,
    pages: [
      { title: 'Users', path: '/users', right: 'users:view', icon: Users },
      { title: 'User groups', path: '/groups', right: 'groups:view', icon: ShieldCheck },
      { title: 'Companies and branches', path: '/companies', right: 'companies:view', icon: Building2 },
      { title: 'Branch images', path: '/branch-images', right: 'branch-images:view', icon: Image },
      ...Object.values(PARTIES).map(({ kind, name, title }) => ({ title, path: `/${name}`, right: `${name}:view`, icon: PARTY_ICONS[kind] })),
      { title: 'Customer batch policy', path: '/customer-batch-policy', right: 'customer-batch-policy:view', icon: ListChecks },
      { title: 'Account reconciliation, generate', path: '/reports/reconciliation-file', right: 'reconciliation-file:view', icon: FileUp },
      { title: 'Customer types', path: '/customer-types', right: 'customer-types:view', icon: Contact },
      { title: 'Control accounts', path: '/control-accounts', right: 'control-accounts:view', icon: FolderTree },
      { title: 'Subsidiary accounts', path: '/subsidiary-accounts', right: 'subsidiary-accounts:view', icon: ListTree },
      { title: 'Account setup', path: '/account-setup', right: 'account-setup:view', icon: SlidersHorizontal },
      { title: 'Branch settlement', path: '/branch-settlement', right: 'branch-settlement:view', icon: Handshake },
      { title: 'Calendar periods', path: '/calendar-periods', right: 'calendar-periods:view', icon: CalendarDays },
      { title: 'Period closing', path: '/period-closing', right: 'period-closing:view', icon: CalendarX2 },
      { title: 'Budget periods', path: '/budget-periods', right: 'budget-periods:view', icon: PiggyBank },
      { title: 'Cheque books', path: '/cheque-books', right: 'cheque-books:view', icon: BookOpen },
      { title: 'Cheques from before go-live', path: '/opening-cheques', right: 'opening-cheques:view', icon: History },
    ],
  },
  { title: 'Vendors', icon: Store, pages: VENDORS.map(({ service, name, title }) => ({ title, path: `/${name}`, right: `${name}:view`, icon: VENDOR_ICONS[service] })) },
  {
    title: 'Transactions',
    icon: ReceiptText,
    pages: [
      { title: 'Sale invoices', path: '/sale-invoices', right: 'sale-invoices:view', icon: ReceiptText },
      { title: 'Refund invoices', path: '/refund-invoices', right: 'refund-invoices:view', icon: Undo2 },
      { title: 'Opening refund invoices', path: '/opening-refunds', right: 'opening-refunds:view', icon: History },
      { title: 'PNR blocks', path: '/pnr-blocks', right: 'pnr-blocks:view', icon: Layers },
      { title: 'Seat allocation', path: '/seat-allocations', right: 'seat-allocations:view', icon: Armchair },
      { title: 'General search', path: '/general-search', right: 'general-search:view', icon: Search },
      { title: 'Upload invoices from Excel', path: '/upload/invoices', right: 'upload-invoices:view', icon: FileUp },
      { title: 'Upload MIR files', path: '/upload/mir', right: 'upload-mir:view', icon: FileUp },
      { title: 'Edit invoice permission', path: '/invoice-permissions', right: 'invoice-permissions:view', icon: KeyRound },
    ],
  },
  {
    title: 'Notifications',
    icon: Bell,
    pages: [
      { title: 'Notifications', path: '/notifications', right: 'notifications:view', icon: Bell },
      { title: 'WhatsApp messages', path: '/whatsapp-messages', right: 'whatsapp-messages:view', icon: MessageCircle },
      { title: 'Ready-made messages', path: '/message-templates', right: 'message-templates:view', icon: MessageSquareText },
      { title: 'Email invoices', path: '/email-invoices', right: 'email-invoices:view', icon: Mail },
    ],
  },
  {
    title: 'Vouchers',
    icon: Wallet,
    pages: [
      ...RECEIPT_PAGES.map(({ name, title }) => ({ title, path: `/${name}`, right: `${name}:view`, icon: RECEIPT_ICONS[name] })),
      { title: 'Allocations', path: '/allocations', right: 'allocations:view', icon: Link2 },
      { title: 'Journal vouchers', path: '/journal-vouchers', right: 'journal-vouchers:view', icon: NotebookPen },
    ],
  },
  {
    title: 'Preferences',
    icon: SlidersHorizontal,
    pages: [
      { title: 'Numbering scheme', path: '/numbering-scheme', right: 'numbering-scheme:view', icon: Hash },
      { title: 'Customer account statement footer', path: '/statement-footer', right: 'statement-footer:view', icon: PanelBottom },
      { title: 'Date lock', path: '/date-lock', right: 'date-lock:view', icon: LockKeyhole },
      { title: 'Booking defaults', path: '/booking-defaults', right: 'booking-defaults:view', icon: ListPlus },
      { title: 'Rule checkboxes', path: '/booking-rules', right: 'booking-rules:view', icon: ListChecks },
      { title: 'Invoice footers and letter', path: '/invoice-footers', right: 'invoice-footers:view', icon: PanelBottom },
      { title: 'Charge fields', path: '/charge-fields', right: 'charge-fields:view', icon: TicketsPlane },
      { title: 'Service templates', path: '/service-templates', right: 'service-templates:view', icon: LayoutTemplate },
      { title: 'Fixed charge fields', path: '/fixed-charge-fields', right: 'fixed-charge-fields:view', icon: Pin },
      { title: 'Other payable charge fields', path: '/other-payable-charge-fields', right: 'other-payable-charge-fields:view', icon: HandCoins },
    ],
  },
  {
    title: 'Batch',
    icon: CheckCheck,
    pages: [
      { title: 'Batch invoice posting', path: '/invoice-posting', right: 'invoice-posting:view', icon: CheckCheck },
      { title: 'Batch invoice unposting', path: '/invoice-unposting', right: 'invoice-unposting:view', icon: Undo2 },
      { title: 'Batch invoice delete', path: '/invoice-delete', right: 'invoice-delete:view', icon: Trash2 },
      { title: 'Batch refund posting', path: '/refund-posting', right: 'refund-posting:view', icon: CheckCheck },
      { title: 'Batch refund unposting', path: '/refund-unposting', right: 'refund-unposting:view', icon: Undo2 },
      { title: 'Batch refund delete', path: '/refund-delete', right: 'refund-delete:view', icon: Trash2 },
      { title: 'Receipt posting', path: '/receipt-posting', right: 'receipt-posting:view', icon: CheckCheck },
      { title: 'Receipt unposting', path: '/receipt-unposting', right: 'receipt-unposting:view', icon: Undo2 },
      { title: 'Receipt delete', path: '/receipt-delete', right: 'receipt-delete:view', icon: Trash2 },
      { title: 'Voucher posting', path: '/voucher-posting', right: 'voucher-posting:view', icon: CheckCheck },
      { title: 'Voucher unposting', path: '/voucher-unposting', right: 'voucher-unposting:view', icon: Undo2 },
      { title: 'Voucher delete', path: '/voucher-delete', right: 'voucher-delete:view', icon: Trash2 },
    ],
  },
  { title: 'Utility', icon: FileUp, pages: IMPORTS.map(({ name, title }) => ({ title, path: `/import/${name}`, right: `import-${name}:view`, icon: FileUp })) },
  {
    title: 'Finance reports',
    icon: Landmark,
    pages: [
      { title: 'Cash and bank book', path: '/reports/cash-bank-book', right: 'cash-bank-book:view', icon: Wallet },
      { title: 'Bank reconciliation', path: '/reports/bank-reconciliation', right: 'bank-reconciliation:view', icon: Landmark },
      { title: 'Trial balance', path: '/reports/trial-balance', right: 'trial-balance:view', icon: Scale },
      { title: 'Income statement', path: '/reports/income-statement', right: 'income-statement:view', icon: ChartNoAxesColumn },
      { title: 'Profit and loss by month', path: '/reports/profit-loss-by-month', right: 'profit-loss-by-month:view', icon: ChartColumn },
      { title: 'Balance sheet', path: '/reports/balance-sheet', right: 'balance-sheet:view', icon: Scale },
      { title: 'Balance sheet II', path: '/reports/balance-sheet-ii', right: 'balance-sheet-ii:view', icon: Scale },
      { title: 'Financial position', path: '/reports/financial-position', right: 'financial-position:view', icon: TableProperties },
      { title: 'Cash in and out', path: '/reports/cash-in-out', right: 'cash-in-out:view', icon: ArrowLeftRight },
      { title: 'General ledger', path: '/reports/general-ledger', right: 'general-ledger:view', icon: BookOpen },
      { title: 'General ledger detail', path: '/reports/general-ledger-detail', right: 'general-ledger-detail:view', icon: BookOpenText },
      { title: 'Ledger summary', path: '/reports/ledger-summary', right: 'ledger-summary:view', icon: ScrollText },
      { title: 'Chart of accounts', path: '/reports/chart-of-accounts', right: 'chart-of-accounts:view', icon: Network },
      { title: 'Month-wise expenditure', path: '/reports/month-wise-expenditure', right: 'month-wise-expenditure:view', icon: CalendarRange },
      { title: 'Branch-wise expenditure', path: '/reports/branch-wise-expenditure', right: 'branch-wise-expenditure:view', icon: Split },
      { title: 'Fixed assets', path: '/reports/fixed-assets', right: 'fixed-assets:view', icon: Landmark },
      { title: 'All vouchers statement', path: '/reports/all-vouchers', right: 'all-vouchers:view', icon: FileText },
      { title: 'Vouchers by cheque status', path: '/reports/vouchers-by-cheque-status', right: 'vouchers-by-cheque-status:view', icon: ListChecks },
      { title: 'Bulk voucher print', path: '/reports/bulk-vouchers', right: 'bulk-vouchers:view', icon: Printer },
    ],
  },
  { title: 'Sales reports', icon: ChartColumn, pages: reportPages(SALES_REPORTS) },
  { title: 'Refund and settlement reports', icon: Undo2, pages: reportPages(REFUND_REPORTS) },
  { title: 'Airline reports', icon: Plane, pages: reportPages(AIRLINE_REPORTS) },
  { title: 'SPO reports', icon: UserStar, pages: reportPages(OFFICER_REPORTS) },
  { title: 'Umrah reports', icon: Hotel, pages: reportPages(UMRAH_REPORTS) },
  {
    title: 'Customer reports',
    icon: BookUser,
    pages: [
      { title: 'Customer list', path: '/reports/customer-list', right: 'customer-list:view', icon: BookUser },
      { title: 'Customer balance', path: '/reports/customer-balance', right: 'customer-balance:view', icon: Wallet },
      { title: 'Customer general ledger', path: '/reports/customer-general-ledger', right: 'customer-general-ledger:view', icon: BookOpen },
      { title: 'Customer multi-currency', path: '/reports/customer-multi-currency', right: 'customer-multi-currency:view', icon: Coins },
      { title: 'Customer and supplier account statement', path: '/reports/customer-supplier-statement', right: 'customer-supplier-statement:view', icon: Handshake },
      { title: 'Receivables and payables', path: '/reports/receivables-payables', right: 'receivables-payables:view', icon: Scale },
      { title: 'Customer account statement', path: '/reports/customer-statement', right: 'customer-statement:view', icon: ScrollText },
      { title: 'Customer statement without breakup', path: '/reports/customer-statement-short', right: 'customer-statement-short:view', icon: ScrollText },
      { title: 'Customer position', path: '/reports/customer-position', right: 'customer-position:view', icon: Scale },
      { title: 'Customer position detail', path: '/reports/customer-position-detail', right: 'customer-position-detail:view', icon: ListTree },
      { title: 'Customer full position', path: '/reports/customer-full-position', right: 'customer-full-position:view', icon: UsersRound },
      { title: 'Customer position by month', path: '/reports/customer-position-by-month', right: 'customer-position-by-month:view', icon: CalendarDays },
      { title: 'Customer position by category', path: '/reports/customer-position-by-category', right: 'customer-position-by-category:view', icon: Layers },
      { title: 'Customer exposure', path: '/reports/customer-exposure', right: 'customer-exposure:view', icon: Target },
      { title: 'Customer ageing', path: '/reports/customer-ageing', right: 'customer-ageing:view', icon: CalendarClock },
      { title: 'Invoice ageing', path: '/reports/invoice-ageing', right: 'invoice-ageing:view', icon: Clock },
      { title: 'Client-wise ageing', path: '/reports/client-ageing', right: 'client-ageing:view', icon: CalendarRange },
      { title: 'Periodic client outstanding', path: '/reports/periodic-outstanding', right: 'periodic-outstanding:view', icon: CalendarX2 },
      { title: 'Customer receipt statement', path: '/reports/customer-receipt-statement', right: 'customer-receipt-statement:view', icon: ArrowDownToLine },
      { title: 'Customer receipt summary', path: '/reports/customer-receipt-summary', right: 'customer-receipt-summary:view', icon: ArrowDownToLine },
      { title: 'Customer payment statement', path: '/reports/customer-payment-statement', right: 'customer-payment-statement:view', icon: ArrowUpFromLine },
      { title: 'Customer payment summary', path: '/reports/customer-payment-summary', right: 'customer-payment-summary:view', icon: ArrowUpFromLine },
    ],
  },
  {
    title: 'Supplier reports',
    icon: Truck,
    pages: [
      { title: 'Supplier list', path: '/reports/supplier-list', right: 'supplier-list:view', icon: BookUser },
      { title: 'Supplier account statement', path: '/reports/supplier-statement', right: 'supplier-statement:view', icon: ScrollText },
      { title: 'Supplier position', path: '/reports/supplier-position', right: 'supplier-position:view', icon: Scale },
      { title: 'Supplier position detail', path: '/reports/supplier-position-detail', right: 'supplier-position-detail:view', icon: ListTree },
      { title: 'Supplier invoice ageing', path: '/reports/supplier-ageing', right: 'supplier-ageing:view', icon: CalendarClock },
      { title: 'Invoice payments', path: '/reports/invoice-payments', right: 'invoice-payments:view', icon: ReceiptText },
      { title: 'Account reconciliation', path: '/reports/account-reconciliation', right: 'account-reconciliation:view', icon: CheckCheck },
    ],
  },
  {
    title: 'Reports',
    icon: History,
    pages: [{ title: 'Audit trail', path: '/reports/audit-trail', right: 'audit-trail:view', icon: History }],
  },
];

export const menuFor = (me) => MENU
  .map((group) => ({
    ...group,
    path: `/modules/${group.title.toLowerCase().replaceAll(' ', '-')}`,
    pages: group.pages.filter((page) => me.rights.includes(page.right)).map((page) => ({ ...page, about: PAGE_NOTES[page.path] })),
  }))
  .filter((group) => group.pages.length);
