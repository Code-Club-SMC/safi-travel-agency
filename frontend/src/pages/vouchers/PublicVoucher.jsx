import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useParams } from 'react-router';
import { Loading } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { VoucherPaper } from '@/pages/vouchers/VoucherPaper';

// What the QR code of a voucher opens. It needs no login, so the server sends no price and only the last letters of a passport number.
export function PublicVoucher() {
  const { kind, voucherKey } = useParams();
  const address = `/public/vouchers/${kind}/${voucherKey}`;
  const { data: voucher, error } = useQuery({ queryKey: ['public-voucher', kind, voucherKey], queryFn: () => api(address), retry: false });
  return (
    <main className="mx-auto min-h-dvh max-w-4xl p-4 text-sm sm:p-8 print:max-w-none print:p-0">
      {error && <div className="py-16 text-center"><h1 className="mb-2 text-lg font-semibold">This voucher cannot be opened</h1><p>{error.status === 404 ? 'The link is wrong, or it was switched off. Ask the travel agency for a new voucher.' : error.message}</p></div>}
      {!error && !voucher && <Loading />}
      {voucher && (
        <>
          <Button size="sm" variant="outline" className="no-print mb-5" onClick={() => window.print()}><Printer /> Print</Button>
          <VoucherPaper voucher={voucher} head={{ lines: voucher.agency.lines, logo: voucher.agency.hasLogo && `/api${address}/logo` }} />
        </>
      )}
    </main>
  );
}
