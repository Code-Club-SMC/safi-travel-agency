import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { LoadError, Loading, Page } from '@/components/Page';
import { useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { amountInWords, totalOf } from '@/lib/money';
import { defaultFile, DefaultPaper, Facts, fileHeading, PaperHead, PrintPage, useLetterhead, voucherColumns, voucherFooter, VoucherTable } from '@/pages/vouchers/PrintPage';
import { Signatures } from '@/reports/Signatures';

// The two print-outs of a voucher: "report" and "default".
export function VoucherPrint() {
  const { id, layout } = useParams();
  const { data: voucher, error, refetch } = useQuery({ queryKey: ['vouchers', id], queryFn: () => api(`/vouchers/${id}`) });
  if (error) return <Page title="Print voucher"><LoadError error={error} retry={refetch} /></Page>;
  if (!voucher) return <Page title="Print voucher"><Loading /></Page>;
  const Layout = layout === 'report' ? ReportLayout : DefaultLayout;
  return <Layout voucher={voucher} page={{ title: `Print ${voucher.number}`, back: { to: `/journal-vouchers/${id}`, label: 'Back to voucher' } }} />;
}

function DefaultLayout({ voucher, page }) {
  const { data: me } = useMe();
  const letters = useLetterhead(voucher.branch);
  return <PrintPage {...page} file={defaultFile(voucher, me, letters)}><DefaultPaper document={voucher} /></PrintPage>;
}

function ReportLayout({ voucher, page }) {
  const { data: me } = useMe();
  const letters = useLetterhead(voucher.branch);
  const words = amountInWords(totalOf(voucher.lines, 'debit'));
  const facts = { 'Voucher number': voucher.number, 'Voucher date': formatDate(voucher.date), 'Ref/cheque no.': voucher.chequeNumber || voucher.reference, 'Voucher type': voucher.type.title };
  const file = { heading: fileHeading('Voucher', letters, voucher, facts, { words }), tables: [{ columns: voucherColumns(voucher, me, true), rows: voucher.lines, footer: voucherFooter(voucher) }] };
  return (
    <PrintPage {...page} file={file} files={['Excel', 'PDF', 'Word']}>
      <PaperHead title="Voucher" state={voucher.state} branch={voucher.branch} />
      <Facts facts={facts} />
      <VoucherTable document={voucher} isReport words={words} />
      <p className="mt-5">Remarks: {voucher.remarks}</p>
      <Signatures />
    </PrintPage>
  );
}
