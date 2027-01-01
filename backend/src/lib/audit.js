import { AuditLog } from '../models/AuditLog.js';

// `before` and `after` are plain objects of { 'Field label': 'readable value' }.
// Pass `before` as null for a new record and `after` as null for a deleted one.
// `branch` is the branch of the record, when that may not be the one the user works in.
export async function recordChange(session, request, { module, reference, document, action, before, after, reason, version, entries, branch = request.branch }) {
  const labels = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  const text = (value) => (value === undefined || value === null ? '' : String(value));
  const changes = labels
    .map((field) => ({ field, old: text(before?.[field]), new: text(after?.[field]) }))
    .filter((change) => change.old !== change.new);
  if (before && after && !changes.length) return;

  await AuditLog.create([{
    module,
    reference,
    document,
    reason,
    version,
    entries,
    changes,
    action: action ?? (!before ? 'Created' : !after ? 'Deleted' : 'Modified'),
    user: request.user._id,
    username: request.user.username,
    branch: branch?._id,
    branchName: branch?.name,
  }], { session });
}
