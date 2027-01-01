import { createBrowserRouter } from 'react-router';
import { Layout } from '@/components/Layout';
import { Allowed } from '@/components/Page';
import { BranchImages } from '@/pages/BranchImages';
import { ChangePassword } from '@/pages/ChangePassword';
import { Companies } from '@/pages/Companies';
import { GroupForm } from '@/pages/GroupForm';
import { Groups } from '@/pages/Groups';
import { Home } from '@/pages/Home';
import { Login } from '@/pages/Login';
import { Module } from '@/pages/Module';
import { NotFound, PageCrash } from '@/pages/NotFound';
import { Profile } from '@/pages/Profile';
import { Settings } from '@/pages/Settings';
import { UserForm } from '@/pages/UserForm';
import { Users } from '@/pages/Users';
import { ChargeFields, CityTaxes, FixedChargeFields, OtherPayable } from '@/pages/charges/chargeSettings';
import { ServiceTemplates } from '@/pages/charges/ServiceTemplates';
import { AccountSetup, BranchSettlement, DateLock, FinancialReportSetup, NumberingScheme, StatementFooter } from '@/pages/ledger/settings';
import { AllocationVoucherTypes, BudgetPeriods, CalendarPeriods, ChequeBooks, ControlAccounts, CostCentres, Currencies, ExchangeRates, OpeningCheques, PeriodClosing, VoucherTypes } from '@/pages/ledger/smallLists';
import { BookingDefaults, BookingRules, EdiMapping, InvoiceFooters } from '@/pages/invoices/bookingSettings';
import { BatchInvoices } from '@/pages/invoices/BatchInvoices';
import { GeneralSearch } from '@/pages/invoices/GeneralSearch';
import { InvoiceForm } from '@/pages/invoices/InvoiceForm';
import { InvoicePermissions } from '@/pages/invoices/InvoicePermissions';
import { InvoicePrint } from '@/pages/invoices/InvoicePrint';
import { InvoiceView } from '@/pages/invoices/InvoiceView';
import { PnrBlockForm, PnrBlocks, PnrBlockView } from '@/pages/invoices/PnrBlocks';
import { SaleInvoices } from '@/pages/invoices/SaleInvoices';
import { SeatAllocations } from '@/pages/invoices/SeatAllocations';
import { UploadMir } from '@/pages/invoices/UploadMir';
import { SubsidiaryAccountForm } from '@/pages/ledger/SubsidiaryAccountForm';
import { SubsidiaryAccounts } from '@/pages/ledger/SubsidiaryAccounts';
import {
  BookingCategories, Cities, Countries, CreditTerms, CustomerTypes, DynamicFields, FlightClassCategories, FlightClasses, GdsList,
  IataNumbers, RoomViews, Rooms, TicketTypes, TourDocuments, TransportSectors, Vehicles, VisaTypes, VisitTypes, WorkingShifts,
} from '@/pages/lists/sharedLists';
import { EmailInvoices } from '@/pages/notifications/EmailInvoices';
import { Messages, MessageTemplates } from '@/pages/notifications/Messages';
import { Notifications } from '@/pages/notifications/Notifications';
import { BatchPolicy } from '@/pages/parties/BatchPolicy';
import { ImportPage } from '@/pages/parties/ImportPage';
import { Parties } from '@/pages/parties/Parties';
import { PartyForm } from '@/pages/parties/PartyForm';
import { Allocations } from '@/pages/receipts/Allocations';
import { BatchReceipts } from '@/pages/receipts/BatchReceipts';
import { ReceiptForm } from '@/pages/receipts/ReceiptForm';
import { ReceiptPrint } from '@/pages/receipts/ReceiptPrint';
import { Receipts } from '@/pages/receipts/Receipts';
import { ReceiptView } from '@/pages/receipts/ReceiptView';
import { BatchRefunds } from '@/pages/refunds/BatchRefunds';
import { OpeningRefundForm } from '@/pages/refunds/OpeningRefundForm';
import { RefundForm } from '@/pages/refunds/RefundForm';
import { RefundInvoices } from '@/pages/refunds/RefundInvoices';
import { RefundPrint, RefundView } from '@/pages/refunds/RefundView';
import { VendorForm } from '@/pages/vendors/VendorForm';
import { Vendors } from '@/pages/vendors/Vendors';
import { BatchVouchers } from '@/pages/vouchers/BatchVouchers';
import { BulkVouchers } from '@/pages/vouchers/BulkVouchers';
import { JournalVouchers } from '@/pages/vouchers/JournalVouchers';
import { PublicVoucher } from '@/pages/vouchers/PublicVoucher';
import { VoucherForm } from '@/pages/vouchers/VoucherForm';
import { VoucherPrint } from '@/pages/vouchers/VoucherPrint';
import { VoucherView } from '@/pages/vouchers/VoucherView';
import { INVOICE_IMPORT } from '@/lib/invoices';
import { IMPORTS, PARTIES } from '@/lib/parties';
import { RECEIPT_PAGES, RECEIPT_RIGHTS } from '@/lib/receipts';
import { REFUND_KINDS } from '@/lib/refunds';
import { VENDORS } from '@/lib/services';
import { AIRLINE_REPORTS } from '@/reports/airlines';
import { AuditTrail } from '@/reports/AuditTrail';
import { BalanceSheet, BalanceSheetSummary, CashInOut, FinancialPosition, IncomeStatement, ProfitByMonth } from '@/reports/financialStatements';
import { BranchWiseExpenditure, ChartOfAccounts, FixedAssets, GeneralLedger, GeneralLedgerDetail, LedgerSummary, MonthWiseExpenditure, TrialBalance } from '@/reports/finance';
import { OFFICER_REPORTS } from '@/reports/officers';
import { CustomerBalance, CustomerGeneralLedger, CustomerList, CustomerMultiCurrency, CustomerSupplierStatement, PartyReport, SupplierList } from '@/reports/parties';
import { REFUND_REPORTS } from '@/reports/refunds';
import { ReceivablesPayables, SALES_REPORTS } from '@/reports/sales';
import { UMRAH_REPORTS } from '@/reports/services';
import { ClientAgeing, CustomerAgeing, CustomerExposure, CustomerFullPosition, CustomerPosition, CustomerPositionByCategory, CustomerPositionByMonth, CustomerPositionDetail, CustomerStatement, CustomerStatementShort, InvoiceAgeing, InvoicePayments, PeriodicOutstanding, SupplierAgeing, SupplierPosition, SupplierPositionDetail, SupplierStatement } from '@/reports/statements';
import { AccountReconciliation, AllVouchers, BankReconciliation, CashBankBook, CustomerPaymentStatement, CustomerPaymentSummary, CustomerReceiptStatement, CustomerReceiptSummary, ReconciliationFile, VouchersByChequeStatus } from '@/reports/vouchers';

const REFUND_BATCH = ['refund-posting:view', 'refund-unposting:view', 'refund-delete:view'];
const page = (path, right, element) => ({ path, element: <Allowed right={right}>{element}</Allowed> });

export const router = createBrowserRouter([
  { path: '/login', element: <Login />, errorElement: <PageCrash /> },
  { path: '/voucher/:kind/:voucherKey', element: <PublicVoucher />, errorElement: <PageCrash /> },
  {
    element: <Layout />,
    errorElement: <PageCrash />,
    children: [
      { index: true, element: <Home /> },
      { path: '/modules/:name', element: <Module /> },
      { path: '/settings', element: <Settings /> },
      { path: '/profile', element: <Profile /> },
      { path: '/change-password', element: <ChangePassword /> },
      page('/users', 'users:view', <Users />),
      page('/users/add', 'users:create', <UserForm key="add" />),
      page('/users/:id', 'users:update', <UserForm key="edit" />),
      page('/groups', 'groups:view', <Groups />),
      page('/groups/add', 'groups:create', <GroupForm key="add" />),
      page('/groups/:id', 'groups:update', <GroupForm key="edit" />),
      page('/groups/:id/view', 'groups:view', <GroupForm key="view" readOnly />),
      page('/companies', 'companies:view', <Companies />),
      page('/branch-images', 'branch-images:view', <BranchImages />),
      page('/control-accounts', 'control-accounts:view', <ControlAccounts />),
      page('/subsidiary-accounts', 'subsidiary-accounts:view', <SubsidiaryAccounts />),
      page('/subsidiary-accounts/add', 'subsidiary-accounts:create', <SubsidiaryAccountForm key="add" />),
      page('/subsidiary-accounts/:id', 'subsidiary-accounts:update', <SubsidiaryAccountForm key="edit" />),
      page('/account-setup', 'account-setup:view', <AccountSetup />),
      page('/branch-settlement', 'branch-settlement:view', <BranchSettlement />),
      page('/calendar-periods', 'calendar-periods:view', <CalendarPeriods />),
      page('/period-closing', 'period-closing:view', <PeriodClosing />),
      page('/budget-periods', 'budget-periods:view', <BudgetPeriods />),
      page('/currencies', 'currencies:view', <Currencies />),
      page('/exchange-rates', 'exchange-rates:view', <ExchangeRates />),
      page('/cost-centres', 'cost-centres:view', <CostCentres />),
      page('/voucher-types', 'voucher-types:view', <VoucherTypes />),
      page('/allocation-voucher-types', 'allocation-voucher-types:view', <AllocationVoucherTypes />),
      page('/cheque-books', 'cheque-books:view', <ChequeBooks />),
      page('/opening-cheques', 'opening-cheques:view', <OpeningCheques />),
      page('/statement-footer', 'statement-footer:view', <StatementFooter />),
      page('/financial-report-setup', 'financial-report-setup:view', <FinancialReportSetup />),
      page('/numbering-scheme', 'numbering-scheme:view', <NumberingScheme />),
      page('/date-lock', 'date-lock:view', <DateLock />),
      page('/booking-defaults', 'booking-defaults:view', <BookingDefaults />),
      page('/booking-rules', 'booking-rules:view', <BookingRules />),
      page('/invoice-footers', 'invoice-footers:view', <InvoiceFooters />),
      page('/edi-mapping', 'edi-mapping:view', <EdiMapping />),
      page('/countries', 'countries:view', <Countries />),
      page('/cities', 'cities:view', <Cities />),
      page('/credit-terms', 'credit-terms:view', <CreditTerms />),
      page('/customer-types', 'customer-types:view', <CustomerTypes />),
      page('/visit-types', 'visit-types:view', <VisitTypes />),
      page('/booking-categories', 'booking-categories:view', <BookingCategories />),
      page('/ticket-types', 'ticket-types:view', <TicketTypes />),
      page('/flight-class-categories', 'flight-class-categories:view', <FlightClassCategories />),
      page('/flight-classes', 'flight-classes:view', <FlightClasses />),
      page('/gds', 'gds:view', <GdsList />),
      page('/iata-numbers', 'iata-numbers:view', <IataNumbers />),
      page('/rooms', 'rooms:view', <Rooms />),
      page('/room-views', 'room-views:view', <RoomViews />),
      page('/vehicles', 'vehicles:view', <Vehicles />),
      page('/transport-sectors', 'transport-sectors:view', <TransportSectors />),
      page('/visa-types', 'visa-types:view', <VisaTypes />),
      page('/tour-documents', 'tour-documents:view', <TourDocuments />),
      page('/working-shifts', 'working-shifts:view', <WorkingShifts />),
      page('/dynamic-fields', 'dynamic-fields:view', <DynamicFields />),
      page('/city-taxes', 'city-taxes:view', <CityTaxes />),
      page('/charge-fields', 'charge-fields:view', <ChargeFields />),
      page('/fixed-charge-fields', 'fixed-charge-fields:view', <FixedChargeFields />),
      page('/other-payable-charge-fields', 'other-payable-charge-fields:view', <OtherPayable />),
      page('/service-templates', 'service-templates:view', <ServiceTemplates />),
      page('/service-templates/:service', 'service-templates:view', <ServiceTemplates />),
      ...VENDORS.flatMap((kind) => [
        page(`/${kind.name}`, `${kind.name}:view`, <Vendors key={kind.name} kind={kind} />),
        page(`/${kind.name}/add`, `${kind.name}:create`, <VendorForm key={`${kind.name} add`} kind={kind} />),
        page(`/${kind.name}/:id`, `${kind.name}:update`, <VendorForm key={`${kind.name} edit`} kind={kind} />),
      ]),
      ...Object.values(PARTIES).flatMap((kind) => [
        page(`/${kind.name}`, `${kind.name}:view`, <Parties key={kind.name} kind={kind} />),
        page(`/${kind.name}/add`, `${kind.name}:create`, <PartyForm key={`${kind.name} add`} kind={kind} />),
        page(`/${kind.name}/:id`, `${kind.name}:update`, <PartyForm key={`${kind.name} edit`} kind={kind} />),
      ]),
      page('/customer-batch-policy', 'customer-batch-policy:view', <BatchPolicy />),
      ...IMPORTS.map((kind) => page(`/import/${kind.name}`, `import-${kind.name}:view`, <ImportPage key={kind.name} kind={kind} />)),
      page('/sale-invoices', 'sale-invoices:view', <SaleInvoices />),
      page('/sale-invoices/add', 'sale-invoices:create', <InvoiceForm key="add" />),
      page('/sale-invoices/:id', ['sale-invoices:view', 'invoice-posting:view', 'invoice-unposting:view', 'invoice-delete:view'], <InvoiceView />),
      page('/sale-invoices/:id/edit', 'sale-invoices:update', <InvoiceForm key="edit" />),
      page('/sale-invoices/:id/print/:layout', 'sale-invoices:view', <InvoicePrint />),
      ...Object.values(REFUND_KINDS).flatMap((kind) => [
        page(kind.path, `${kind.right}:view`, <RefundInvoices key={kind.right} kind={kind} />),
        page(`${kind.path}/:id`, [`${kind.right}:view`, ...REFUND_BATCH], <RefundView key={kind.right} kind={kind} />),
        page(`${kind.path}/:id/print/:layout`, `${kind.right}:view`, <RefundPrint key={kind.right} kind={kind} />),
      ]),
      page('/refund-invoices/add', 'refund-invoices:create', <RefundForm key="add" />),
      page('/refund-invoices/:id/edit', 'refund-invoices:update', <RefundForm key="edit" />),
      page('/opening-refunds/add', 'opening-refunds:create', <OpeningRefundForm key="add" />),
      page('/opening-refunds/:id/edit', 'opening-refunds:update', <OpeningRefundForm key="edit" />),
      page('/pnr-blocks', 'pnr-blocks:view', <PnrBlocks />),
      page('/pnr-blocks/add', 'pnr-blocks:create', <PnrBlockForm key="add" />),
      page('/pnr-blocks/:id', 'pnr-blocks:view', <PnrBlockView />),
      page('/pnr-blocks/:id/edit', 'pnr-blocks:update', <PnrBlockForm key="edit" />),
      page('/seat-allocations', 'seat-allocations:view', <SeatAllocations />),
      page('/notifications', 'notifications:view', <Notifications />),
      page('/whatsapp-messages', 'whatsapp-messages:view', <Messages />),
      page('/message-templates', 'message-templates:view', <MessageTemplates />),
      page('/email-invoices', 'email-invoices:view', <EmailInvoices />),
      page('/general-search', 'general-search:view', <GeneralSearch />),
      page('/invoice-permissions', 'invoice-permissions:view', <InvoicePermissions />),
      page('/upload/invoices', 'upload-invoices:view', <ImportPage key="invoices" kind={INVOICE_IMPORT} />),
      page('/upload/mir', 'upload-mir:view', <UploadMir />),
      page('/invoice-posting', 'invoice-posting:view', <BatchInvoices key="post" action="post" />),
      page('/invoice-unposting', 'invoice-unposting:view', <BatchInvoices key="unpost" action="unpost" />),
      page('/invoice-delete', 'invoice-delete:view', <BatchInvoices key="delete" action="delete" />),
      page('/refund-posting', 'refund-posting:view', <BatchRefunds key="post" action="post" />),
      page('/refund-unposting', 'refund-unposting:view', <BatchRefunds key="unpost" action="unpost" />),
      page('/refund-delete', 'refund-delete:view', <BatchRefunds key="delete" action="delete" />),
      page('/journal-vouchers', 'journal-vouchers:view', <JournalVouchers />),
      page('/journal-vouchers/add', 'journal-vouchers:create', <VoucherForm key="add" />),
      page('/journal-vouchers/:id', 'journal-vouchers:view', <VoucherView />),
      page('/journal-vouchers/:id/edit', 'journal-vouchers:update', <VoucherForm key="edit" />),
      page('/journal-vouchers/:id/print/:layout', 'journal-vouchers:view', <VoucherPrint />),
      ...RECEIPT_PAGES.flatMap((kind) => [
        page(`/${kind.name}`, `${kind.name}:view`, <Receipts key={kind.name} page={kind} />),
        page(`/${kind.name}/add`, `${kind.name}:create`, <ReceiptForm key={`${kind.name} add`} page={kind} />),
        page(`/${kind.name}/:id`, `${kind.name}:view`, <ReceiptView />),
        page(`/${kind.name}/:id/edit`, `${kind.name}:update`, <ReceiptForm key={`${kind.name} edit`} page={kind} />),
        page(`/${kind.name}/:id/print/:layout`, `${kind.name}:view`, <ReceiptPrint />),
      ]),
      page('/receipts/:id', RECEIPT_RIGHTS, <ReceiptView />), // links in reports do not know the page of a receipt
      page('/allocations', 'allocations:view', <Allocations />),
      page('/receipt-posting', 'receipt-posting:view', <BatchReceipts key="post" action="post" />),
      page('/receipt-unposting', 'receipt-unposting:view', <BatchReceipts key="unpost" action="unpost" />),
      page('/receipt-delete', 'receipt-delete:view', <BatchReceipts key="delete" action="delete" />),
      page('/voucher-posting', 'voucher-posting:view', <BatchVouchers key="post" action="post" />),
      page('/voucher-unposting', 'voucher-unposting:view', <BatchVouchers key="unpost" action="unpost" />),
      page('/voucher-delete', 'voucher-delete:view', <BatchVouchers key="delete" action="delete" />),
      page('/reports/trial-balance', 'trial-balance:view', <TrialBalance />),
      page('/reports/income-statement', 'income-statement:view', <IncomeStatement />),
      page('/reports/profit-loss-by-month', 'profit-loss-by-month:view', <ProfitByMonth />),
      page('/reports/balance-sheet', 'balance-sheet:view', <BalanceSheet />),
      page('/reports/balance-sheet-ii', 'balance-sheet-ii:view', <BalanceSheetSummary />),
      page('/reports/financial-position', 'financial-position:view', <FinancialPosition />),
      page('/reports/cash-in-out', 'cash-in-out:view', <CashInOut />),
      page('/reports/general-ledger', 'general-ledger:view', <GeneralLedger />),
      page('/reports/general-ledger-detail', 'general-ledger-detail:view', <GeneralLedgerDetail />),
      page('/reports/ledger-summary', 'ledger-summary:view', <LedgerSummary />),
      page('/reports/chart-of-accounts', 'chart-of-accounts:view', <ChartOfAccounts />),
      page('/reports/month-wise-expenditure', 'month-wise-expenditure:view', <MonthWiseExpenditure />),
      page('/reports/branch-wise-expenditure', 'branch-wise-expenditure:view', <BranchWiseExpenditure />),
      page('/reports/fixed-assets', 'fixed-assets:view', <FixedAssets />),
      page('/reports/customer-list', 'customer-list:view', <CustomerList />),
      page('/reports/customer-balance', 'customer-balance:view', <CustomerBalance />),
      page('/reports/customer-general-ledger', 'customer-general-ledger:view', <CustomerGeneralLedger />),
      page('/reports/customer-multi-currency', 'customer-multi-currency:view', <CustomerMultiCurrency />),
      page('/reports/customer-supplier-statement', 'customer-supplier-statement:view', <CustomerSupplierStatement />),
      page('/reports/receivables-payables', 'receivables-payables:view', <ReceivablesPayables />),
      page('/reports/supplier-list', 'supplier-list:view', <SupplierList />),
      page('/reports/cash-bank-book', 'cash-bank-book:view', <CashBankBook />),
      page('/reports/bank-reconciliation', 'bank-reconciliation:view', <BankReconciliation />),
      page('/reports/all-vouchers', 'all-vouchers:view', <AllVouchers />),
      page('/reports/vouchers-by-cheque-status', 'vouchers-by-cheque-status:view', <VouchersByChequeStatus />),
      page('/reports/customer-receipt-statement', 'customer-receipt-statement:view', <CustomerReceiptStatement />),
      page('/reports/customer-receipt-summary', 'customer-receipt-summary:view', <CustomerReceiptSummary />),
      page('/reports/customer-payment-statement', 'customer-payment-statement:view', <CustomerPaymentStatement />),
      page('/reports/customer-payment-summary', 'customer-payment-summary:view', <CustomerPaymentSummary />),
      page('/reports/account-reconciliation', 'account-reconciliation:view', <AccountReconciliation />),
      page('/reports/reconciliation-file', 'reconciliation-file:view', <ReconciliationFile />),
      page('/reports/customer-statement', 'customer-statement:view', <CustomerStatement />),
      page('/reports/customer-statement-short', 'customer-statement-short:view', <CustomerStatementShort />),
      page('/reports/customer-position', 'customer-position:view', <CustomerPosition />),
      page('/reports/customer-position-detail', 'customer-position-detail:view', <CustomerPositionDetail />),
      page('/reports/customer-full-position', 'customer-full-position:view', <CustomerFullPosition />),
      page('/reports/customer-position-by-month', 'customer-position-by-month:view', <CustomerPositionByMonth />),
      page('/reports/customer-position-by-category', 'customer-position-by-category:view', <CustomerPositionByCategory />),
      page('/reports/customer-exposure', 'customer-exposure:view', <CustomerExposure />),
      page('/reports/customer-ageing', 'customer-ageing:view', <CustomerAgeing />),
      page('/reports/invoice-ageing', 'invoice-ageing:view', <InvoiceAgeing />),
      page('/reports/client-ageing', 'client-ageing:view', <ClientAgeing />),
      page('/reports/periodic-outstanding', 'periodic-outstanding:view', <PeriodicOutstanding />),
      page('/reports/supplier-statement', 'supplier-statement:view', <SupplierStatement />),
      page('/reports/supplier-position', 'supplier-position:view', <SupplierPosition />),
      page('/reports/supplier-position-detail', 'supplier-position-detail:view', <SupplierPositionDetail />),
      page('/reports/supplier-ageing', 'supplier-ageing:view', <SupplierAgeing />),
      page('/reports/invoice-payments', 'invoice-payments:view', <InvoicePayments />),
      page('/reports/bulk-vouchers', 'bulk-vouchers:view', <BulkVouchers />),
      ...[...SALES_REPORTS, ...REFUND_REPORTS, ...AIRLINE_REPORTS, ...OFFICER_REPORTS, ...UMRAH_REPORTS].map(({ element, icon: _icon, ...report }) => page(`/reports/${report.name}`, `${report.name}:view`, element ?? <PartyReport key={report.name} {...report} />)),
      page('/reports/audit-trail', 'audit-trail:view', <AuditTrail />),
      { path: '*', element: <NotFound /> },
    ],
  },
]);
