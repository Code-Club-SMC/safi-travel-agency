import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { ensureInitialized } from './bootstrap.js';
import { requireBranch, requireLogin, requireRight } from './middleware/access.js';
import { errorHandler, unknownRoute } from './middleware/errors.js';
import { RESOURCES } from './resources.js';
import { controlAccountRoutes, subsidiaryAccountRoutes } from './routes/accounts.js';
import { allocationRoutes } from './routes/allocations.js';
import { authRoutes } from './routes/auth.js';
import { batchPolicyRoutes } from './routes/batchPolicy.js';
import { EDI_LISTS } from './routes/bookingSettings.js';
import { branchImageRoutes, sendImage } from './routes/branchImages.js';
import { companyRoutes } from './routes/companies.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { emailInvoiceRoutes } from './routes/emailInvoices.js';
import { groupRoutes } from './routes/groups.js';
import { CHARGE_LISTS } from './routes/charges.js';
import { LEDGER_LISTS } from './routes/ledgerLists.js';
import { importRoutes } from './routes/imports.js';
import { invoiceRoutes } from './routes/invoices.js';
import { ledgerSettingRoutes } from './routes/ledgerSettings.js';
import { messageRoutes, messageTemplates } from './routes/messages.js';
import { notificationRoutes } from './routes/notifications.js';
import { PARTY_LISTS } from './routes/parties.js';
import { pnrBlockRoutes, seatAllocationRoutes } from './routes/pnrBlocks.js';
import { receiptRoutes } from './routes/receipts.js';
import { openingRefundRoutes, refundRoutes } from './routes/refunds.js';
import { reportRoutes } from './routes/reports.js';
import { publicVoucherRoutes, voucherLinkRoutes } from './routes/serviceVouchers.js';
import { searchRoutes } from './routes/search.js';
import { selfCheckRoutes } from './routes/selfCheck.js';
import { listOptions, SHARED_LISTS } from './routes/sharedLists.js';
import { uploadRoutes } from './routes/uploads.js';
import { userRoutes } from './routes/users.js';
import { VENDOR_LISTS } from './routes/vendors.js';
import { voucherRoutes } from './routes/vouchers.js';
import './routes/financeReports.js'; // adds its reports to reportRoutes
import './routes/partyLedgerReports.js';
import './routes/salesReports.js';
import './routes/refundReports.js';
import './routes/settlementReports.js';
import './routes/airlineReports.js';
import './routes/officerReports.js';
import './routes/serviceReports.js';
import './routes/invoicePrints.js';
import './routes/voucherReports.js';
import './routes/partyReports.js';

export function createApp() {
  const app = express();
  app.use(helmet());
  app.use(cors({
    origin: ['https://safi-travel-tour.vercel.app', 'http://localhost:5173'],
    credentials: true,
  }));
  // Browsers must not keep private data. Images set their own rule.
  app.use('/api', (request, response, next) => { response.set('Cache-Control', 'no-store'); next(); });
  app.use(async (request, response, next) => {
    try {
      await ensureInitialized();
      next();
    } catch (error) {
      next(error);
    }
  });

  app.use('/api/auth', express.json(), authRoutes);
  app.use('/api/public/vouchers', publicVoucherRoutes); // for the QR code on a voucher
  app.use('/api', requireLogin);
  app.use('/api/branch-images', branchImageRoutes); // before the general parser, because images need a larger limit
  app.get('/api/images/:id', sendImage);
  app.use(express.json({ limit: '3mb' })); // an import, or a long list of opening invoices
  app.get('/api/resources', requireRight('groups:view', 'users:view'), (request, response) => { response.json(RESOURCES); });
  app.use('/api/companies', companyRoutes);
  app.use('/api/groups', groupRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api', requireBranch); // for every route below
  app.use('/api/dashboard', dashboardRoutes); // sends only what the rights of the user allow
  app.use('/api/control-accounts', controlAccountRoutes);
  app.use('/api/subsidiary-accounts', subsidiaryAccountRoutes);
  app.use('/api/list-options', listOptions);
  for (const [name, routes] of Object.entries({ ...LEDGER_LISTS, ...SHARED_LISTS, ...CHARGE_LISTS, ...VENDOR_LISTS, ...PARTY_LISTS, ...EDI_LISTS })) app.use(`/api/${name}`, routes);
  app.use('/api/customer-batch-policy', batchPolicyRoutes);
  app.use('/api/imports', importRoutes);
  app.use('/api/ledger', ledgerSettingRoutes);
  app.use('/api/vouchers', voucherRoutes);
  app.use('/api/receipts', receiptRoutes);
  app.use('/api/allocations', allocationRoutes);
  app.use('/api/invoices', invoiceRoutes);
  app.use('/api/refunds', refundRoutes);
  app.use('/api/opening-refunds', openingRefundRoutes);
  app.use('/api/voucher-links', voucherLinkRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/general-search', searchRoutes);
  app.use('/api/pnr-blocks', pnrBlockRoutes);
  app.use('/api/seat-allocations', seatAllocationRoutes);
  app.use('/api/self-check', selfCheckRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/whatsapp-messages', messageRoutes);
  app.use('/api/message-templates', messageTemplates);
  app.use('/api/email-invoices', emailInvoiceRoutes);
  app.use('/api/reports', reportRoutes);

  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}

export default createApp();
