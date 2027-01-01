// Makes the Excel, PDF and Word files. The libraries load only when they are needed.
// `heading` is { lines, title, period, notes, ending, fileName }, and `tables` a list of { title, columns, rows, footer }. See cells.js for the columns.
import { cellText, columnGroups } from '@/reports/cells';

const nameOf = (heading) => (heading.fileName ?? heading.title).toLowerCase().replace(/[\s,]+/g, '-');
const below = (heading) => [heading.period, ...(heading.notes ?? [])].filter(Boolean);

export async function saveExcel(heading, tables, { numbered, money } = {}) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const bold = (value) => (value ? { value, fontWeight: 'bold' } : null);
  const first = (value) => (numbered ? [value] : []);

  // Amounts stay numbers, so they can be added up in Excel. A credit balance is below zero there.
  function cell(column, row) {
    const decimals = column.precision ?? 2;
    const style = row.bold ? { fontWeight: 'bold' } : {};
    const value = column.amount ? column.amount(row) : column.text(row);
    if (column.amount) return cellText(column, row, money) === '' ? null : { ...style, value: value / 10 ** decimals, type: Number, format: `#,##0${decimals ? `.${'0'.repeat(decimals)}` : ''}` };
    if (value === '' || value === undefined || value === null) return null;
    return typeof value === 'number' ? { ...style, value, type: Number } : { ...style, value, type: String, wrap: true, alignVertical: 'top' };
  }
  const label = (column, rows) => (column.balance ? `${column.label} (credit is minus)` : rows.some((row) => row.owed) && column.amount ? `${column.label} (minus: we owe them)` : column.label);
  const tableRows = ({ title, columns, rows, footer = [] }) => {
    const groups = columnGroups(columns);
    return [
      [],
      ...(title ? [[bold(title)]] : []),
      ...(groups ? [[...first(null), ...groups.flatMap(({ label: name, span }) => [name ? { ...bold(name), columnSpan: span, align: 'center' } : null, ...Array(span - 1).fill(null)])]] : []),
      [...first(bold('No.')), ...columns.map((column) => bold(label(column, rows)))],
      ...rows.map((row, index) => (row.heading ? [bold(row.heading)] : [...first({ value: index + 1, type: Number }), ...columns.map((column) => cell(column, row))])),
      ...footer.map((row) => [...first(null), ...columns.map((column) => cell(column, row))]),
    ];
  };
  const sheet = [
    ...heading.lines.map((line) => [bold(line)]),
    [bold(heading.title)],
    ...below(heading).map((line) => [{ value: line }]),
    ...tables.flatMap(tableRows),
    [],
    ...(heading.ending ?? []).map((line) => [{ value: line }]),
  ];
  // The tables are below each other, so a column is as wide as the widest of them needs.
  const width = (column) => column?.width ?? (column?.amount ? 16 : 20);
  const widths = Array.from({ length: Math.max(...tables.map(({ columns }) => columns.length)) }, (_, index) => ({ width: Math.max(...tables.map(({ columns }) => (columns[index] ? width(columns[index]) : 0))) }));
  await writeExcelFile(sheet, { columns: [...first({ width: 6 }), ...widths] }).toFile(`${nameOf(heading)}.xlsx`);
}

// shortcut: the PDF font has no Urdu letters. Print, then "Save as PDF", shows them. Add a font file when names are stored in Urdu.
export async function savePdf(heading, tables, { numbered, money, logo, corner } = {}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const most = Math.max(...tables.map(({ columns }) => columns.length));
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: most > 14 ? 'a3' : 'a4' }); // on A4 the amounts of a wide report would break in two
  const middle = pdf.internal.pageSize.getWidth() / 2;
  let y = 7;
  if (logo) {
    const height = 22;
    pdf.addImage(logo, 'PNG', 10, 8, (logo.naturalWidth / logo.naturalHeight) * height, height, undefined, 'FAST');
  }
  if (corner) pdf.addImage(corner, 'PNG', middle * 2 - 32, 8, 22, 22, undefined, 'FAST');
  const write = (text, size, style = 'normal') => {
    if (!text) return;
    y += size * 0.5;
    pdf.setFont('helvetica', style).setFontSize(size).text(text, middle, y, { align: 'center' });
  };
  heading.lines.forEach((line, index) => write(line, index ? 9 : 13, index ? 'normal' : 'bold'));
  write(heading.title, 12, 'bold');
  below(heading).forEach((line) => pdf.setFontSize(9).splitTextToSize(line, middle * 2 - 20).forEach((part) => write(part, 9)));

  const first = (value) => (numbered ? [value] : []);
  const halign = (column) => (column.amount ? 'right' : 'left');
  const line = (columns, row, number) => (row.heading
    ? [{ content: row.heading, colSpan: columns.length + (numbered ? 1 : 0), styles: { fontStyle: 'bold', textColor: '#0a2f4a' } }]
    : [...first(number), ...columns.map((column, index) => ({
      content: String(cellText(column, row, money)),
      styles: { halign: halign(column), ...(row.bold && { fontStyle: 'bold' }), ...(row.level && index === 0 && { cellPadding: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 + row.level * 3 } }) },
    }))]);
  y = Math.max(y + 5, 32);
  for (const { title, columns, rows, footer = [] } of tables) {
    const groups = columnGroups(columns);
    autoTable(pdf, {
      startY: y,
      margin: 10,
      head: [
        ...(title ? [[{ content: title, colSpan: columns.length + (numbered ? 1 : 0), styles: { fontSize: 10, fillColor: '#ffffff', textColor: '#0a2f4a', lineWidth: 0 } }]] : []),
        ...(groups ? [[...first(''), ...groups.map(({ label, span }) => ({ content: label, colSpan: span, styles: { halign: 'center' } }))]] : []),
        [...first('No.'), ...columns.map((column) => ({ content: column.label, styles: { halign: halign(column) } }))],
      ],
      body: [...rows.map((row, index) => line(columns, row, index + 1)), ...footer.map((row) => line(columns, row, ''))],
      styles: { fontSize: columns.length > 11 ? 6.5 : 8, cellPadding: columns.length > 22 ? 0.9 : 1.5, lineWidth: 0.1, lineColor: '#d3dee6' },
      headStyles: { fillColor: '#0a2f4a' },
    });
    y = pdf.lastAutoTable.finalY + 6;
  }
  for (let page = 1; page <= pdf.getNumberOfPages(); page += 1) {
    pdf.setPage(page).setFontSize(8).setFont('helvetica', 'normal').setTextColor('#51636f').text(`Page ${page}`, middle * 2 - 10, pdf.internal.pageSize.getHeight() - 5, { align: 'right' });
  }
  y += 2;
  pdf.setFontSize(9).setTextColor('#16242f').setFont('helvetica', 'normal');
  for (const text of heading.ending ?? []) {
    pdf.text(text, 10, y, { maxWidth: middle * 2 - 20 });
    y += 9;
  }
  pdf.save(`${nameOf(heading)}.pdf`);
}

// Word opens a web page saved as .doc. The table keeps its lines, and the text can be edited.
export function saveWord(heading, element) {
  const copy = element.cloneNode(true);
  copy.querySelectorAll('img').forEach((image) => image.remove()); // Word cannot fetch it from here
  const style = 'body{font-family:Calibri,sans-serif;font-size:10pt} table{border-collapse:collapse;width:100%} th,td{border:1px solid #000;padding:3px 6px;text-align:left} .text-right{text-align:right} .text-center{text-align:center} dt,dd{display:inline;margin:0}';
  const page = `<html><head><meta charset="utf-8"><title>${nameOf(heading)}</title><style>${style}</style></head><body>${copy.innerHTML}</body></html>`;
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([page], { type: 'application/msword' })), download: `${nameOf(heading)}.doc` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
