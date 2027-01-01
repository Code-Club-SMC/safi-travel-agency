import { AppError, notFound } from './errors.js';

// Loads a record to change it. `version` is the one the user had on screen, so that
// two people editing at once cannot silently overwrite each other.
export async function loadForEdit(session, model, id, version, what) {
  const record = await model.findById(id).session(session);
  if (!record) throw notFound(what);
  if (record.__v !== version) {
    throw new AppError(409, `Someone else changed this ${what} after you opened it. Reload the page and make your change again.`);
  }
  return record;
}
