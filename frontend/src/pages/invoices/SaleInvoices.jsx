import { Eye, Pencil, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useStatusFilter } from '@/hooks/useStatusFilter';
import { formatDate } from '@/lib/format';
import { InvoiceMenu, InvoiceStatus } from '@/pages/invoices/InvoiceMenu';

const CHOICES = [['all', 'All invoices'], ['draft', 'Drafts'], ['posted', 'Posted'], ['deleted', 'Deleted'], ['Quotation', 'Quotations']];
export function SaleInvoices() {
  const can = useCan();
  const money = useMoney();
  const { chosen, isFiltered, params: { state, ...dates }, filter } = useStatusFilter(CHOICES);
  const columns = [
    { label: 'Invoice number', className: 'whitespace-nowrap', value: (invoice) => invoice.number },
    { label: 'Customer name', value: (invoice) => <>{invoice.customer.name}{invoice.printName !== invoice.customer.name && <span className="block text-muted-foreground">{invoice.printName}</span>}</> },
    { label: 'Invoice date', value: (invoice) => formatDate(invoice.date) },
    { label: 'Branch name', value: (invoice) => invoice.branch.name },
    { label: 'Amount', className: 'text-right whitespace-nowrap', value: (invoice) => money(invoice.total) },
    { label: 'Status', value: (invoice) => <><InvoiceStatus invoice={invoice} />{!['', undefined, 'Not refunded'].includes(invoice.refundStatus) && <span className="block text-muted-foreground">{invoice.refundStatus}</span>}</> },
    {
      label: 'Actions', className: 'py-1', value: (invoice) => (
        <div className="-ml-2 flex">
          <Button variant="ghost" size="icon-sm" asChild><Link to={`/sale-invoices/${invoice._id}`} viewTransition aria-label={`View ${invoice.number}`}><Eye className="text-primary" /></Link></Button>
          {can('sale-invoices:update') && invoice.state !== 'deleted' && !invoice.locked && <Button variant="ghost" size="icon-sm" asChild><Link to={`/sale-invoices/${invoice._id}/edit`} viewTransition aria-label={`Edit ${invoice.number}`}><Pencil className="text-primary" /></Link></Button>}
          <InvoiceMenu invoice={invoice} />
        </div>
      ),
    },
  ];
  const params = { ...dates, ...(chosen === 'Quotation' ? { type: chosen } : state && { state }) };
  return (
    <Page title="Sale invoices" actions={can('sale-invoices:create') && <Button asChild><Link to="/sale-invoices/add" viewTransition><Plus /> Add sale invoice</Link></Button>}>
      <SearchList name="invoices" searchLabel="Search number, customer, pax, ticket or PNR" params={params} filters={filter} columns={columns} empty={isFiltered ? 'No invoice matches these filters.' : 'There are no sale invoices yet. Add the first one.'} />
    </Page>
  );
}
