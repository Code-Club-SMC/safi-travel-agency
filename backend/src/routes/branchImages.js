import express, { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { recordChange } from '../lib/audit.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, notFound } from '../lib/errors.js';
import { check } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { Branch } from '../models/Branch.js';
import { Image } from '../models/Image.js';

export const branchImageRoutes = Router();

const PLACES = { logo1: 'Logo 1', logo2: 'Logo 2', signature1: 'Signature 1', signature2: 'Signature 2', signature3: 'Signature 3' };
const MAX_BYTES = 1024 * 1024;

branchImageRoutes.get('/', requireRight('branch-images:view'), async (request, response) => {
  response.json(await Branch.find().sort('name').select(['name', 'code', '__v', ...Object.keys(PLACES)]).lean());
});

// Reads a "data:image/png;base64,..." text. The first bytes must match a real PNG or JPEG.
function readImage(label, dataUrl) {
  const data = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  const isPng = data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const isJpeg = data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (!isPng && !isJpeg) throw new Error(`${label} is not a PNG or JPG image. Choose another file.`);
  if (data.length > MAX_BYTES) throw new Error(`${label} is larger than 1 MB. Choose a smaller file.`);
  return { data, type: isPng ? 'image/png' : 'image/jpeg' };
}

// A place that is left out keeps its image, null removes it, and a data URL replaces it.
const place = z.string().startsWith('data:image/').nullable().optional();
const schema = z.object({ version: z.number(), ...Object.fromEntries(Object.keys(PLACES).map((key) => [key, place])) });

branchImageRoutes.put('/:id', requireRight('branch-images:update'), express.json({ limit: '8mb' }), async (request, response) => {
  const { version, ...input } = check(schema, request.body);
  const files = {};
  const problems = {};
  for (const [key, value] of Object.entries(input)) {
    try { files[key] = value && readImage(PLACES[key], value); } catch (error) { problems[key] = error.message; }
  }
  if (Object.keys(problems).length) throw new AppError(422, 'Some images cannot be used. Choose other files.', problems);

  await inTransaction(async (session) => {
    const branch = await loadForEdit(session, Branch, request.params.id, version, 'branch');
    const before = {};
    const after = {};
    for (const [key, file] of Object.entries(files)) {
      if (!file && !branch[key]) continue;
      before[PLACES[key]] = branch[key] ? 'Old image' : '';
      const [image] = file ? await Image.create([file], { session }) : [null];
      if (branch[key]) await Image.deleteOne({ _id: branch[key] }, { session });
      branch[key] = image?._id ?? null;
      after[PLACES[key]] = image ? 'New image' : '';
    }
    await branch.save({ session });
    await recordChange(session, request, { module: 'Branch images', reference: branch.code, before, after });
  });
  response.status(204).end();
});

// Report headings show the logo, so every signed-in user may load an image.
export async function sendImage(request, response) {
  const image = await Image.findById(request.params.id);
  if (!image) throw notFound('image');
  response.type(image.type).set('Cache-Control', 'private, max-age=31536000, immutable').send(image.data);
}
