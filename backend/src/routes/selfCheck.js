import { Router } from 'express';
import { companyOf } from '../ledger/books.js';
import { runSelfCheck } from '../ledger/selfCheck.js';
import { requireRight } from '../middleware/access.js';
import { SelfCheck } from '../models/SelfCheck.js';

export const selfCheckRoutes = Router();

selfCheckRoutes.get('/', requireRight('self-check:view'), async (request, response) => {
  response.json(await SelfCheck.findOne({ company: companyOf(request) }).sort('-at').lean());
});
selfCheckRoutes.post('/', requireRight('self-check:view'), async (request, response) => {
  response.json((await runSelfCheck(companyOf(request)))[0]);
});
