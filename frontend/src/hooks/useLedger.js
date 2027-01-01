import { useQuery } from '@tanstack/react-query';
import { useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatAmount } from '@/lib/money';

// Everything a posted, changed or deleted voucher, receipt or invoice can affect.
export const VOUCHER_REFRESH = ['vouchers', 'receipts', 'invoices', 'refunds', 'opening-refunds', 'pnr-blocks', 'seat-allocations', 'allocations', 'report', 'subsidiary-accounts', 'self-check', 'customers', 'suppliers', 'sales-officers', 'staff'];

// The accounts, currencies, voucher types and settings that ledger forms and reports choose from.
export function useLedger() {
  return useQuery({ queryKey: ['ledger-options'], queryFn: () => api('/ledger/options') });
}

// Formats company amounts with the decimals chosen on the numbering scheme page.
export function useMoney() {
  const { data: me } = useMe();
  return (paisa) => formatAmount(paisa, me?.decimals);
}
