export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// One page of a list, with an optional search over the given fields.
export async function listPage(model, query, { filter = {}, searchIn, sort, select }) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const size = Math.min(100, Math.max(1, Number.parseInt(query.size, 10) || 10));
  const search = String(query.search ?? '').trim();
  const pattern = new RegExp(escapeRegex(search), 'i');
  const matching = search ? { ...filter, $or: searchIn.map((field) => ({ [field]: pattern })) } : filter;

  const [rows, total] = await Promise.all([
    model.find(matching).select(select).sort(sort).skip((page - 1) * size).limit(size).lean(),
    model.countDocuments(matching),
  ]);
  return { rows, total };
}
