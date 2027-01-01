// Reads and writes the Excel files of the imports. The libraries load only when they are needed.
// Amounts and dates stay text here: the server reads them, by the same rules for every import.

const plain = (heading) => String(heading ?? '').replace('*', '').trim().toLowerCase();

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10); // Excel dates have no time zone, and arrive as UTC
  if (typeof value === 'number') return String(Number(value.toPrecision(15))); // Excel keeps 15 digits, so 0.1 + 0.2 is 0.3 again
  return String(value).trim();
}

// The answer is { rows, numbers }, where `numbers` are the row numbers that Excel shows.
export async function readRows(file, { columns, maxRows }) {
  let sheet;
  try {
    const { readSheet } = await import('read-excel-file/browser');
    sheet = await readSheet(file);
  } catch {
    throw new Error('This file could not be read. Save it in Excel as an .xlsx workbook without a password, and choose it again.');
  }
  const [headings = [], ...lines] = sheet;
  const keys = headings.map((heading) => columns.find((column) => plain(column.label) === plain(heading))?.key);
  const unknown = headings.filter((heading, index) => plain(heading) && !keys[index]);
  if (unknown.length) throw new Error(`The first row has headings that this import does not know: ${unknown.join(', ')}. Use the headings of the sample.`);
  const twice = columns.filter(({ key }) => keys.filter((one) => one === key).length > 1);
  if (twice.length) throw new Error(`These headings are in the first row twice: ${twice.map((column) => column.label).join(', ')}. Remove one of each.`);
  const absent = columns.filter((column) => column.required && !keys.includes(column.key));
  if (absent.length) throw new Error(`These columns are missing: ${absent.map((column) => column.label).join(', ')}. Use the headings of the sample in the first row.`);

  const filled = lines.map((cells, index) => ({ number: index + 2, texts: cells.map(cellText) })).filter(({ texts }) => texts.some(Boolean));
  if (!filled.length) throw new Error('The file has no rows below the headings.');
  if (filled.length > maxRows) throw new Error(`The file has ${filled.length} rows, and at most ${maxRows} can be imported at once. Split it into smaller files.`);
  const loose = filled.find(({ texts }) => texts.some((text, index) => text && !keys[index]));
  if (loose) throw new Error(`Row ${loose.number} has a value in a column without a heading. Give the column a heading of the sample, or empty it.`);
  return {
    rows: filled.map(({ texts }) => Object.fromEntries(texts.map((text, index) => [keys[index], text]).filter(([key]) => key))),
    numbers: filled.map(({ number }) => number),
  };
}

export async function saveSample(name, columns) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const sheet = [
    columns.map(({ label, required }) => ({ value: required ? `${label} *` : label, fontWeight: 'bold' })),
    columns.map(({ sample }) => (sample ? { value: sample, type: String } : null)),
  ];
  await writeExcelFile(sheet, { columns: columns.map(({ label }) => ({ width: Math.max(14, label.length + 4) })) }).toFile(`${name}-sample.xlsx`);
}
