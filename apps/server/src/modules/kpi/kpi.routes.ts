import {
  kpiSeriesQuerySchema,
  type KpiSeriesResponse,
  type KpiToday,
} from '@shoppulse/shared-types';
import { Router } from 'express';

import { requireRole } from '../auth/auth.middleware.js';
import type { KpiService } from './kpi.service.js';

export function createKpiRouter(kpi: KpiService): Router {
  const router = Router();
  router.use(requireRole('admin'));

  router.get('/today', async (_req, res) => {
    const today: KpiToday = await kpi.getToday();
    res.json(today);
  });

  router.get('/series', async (req, res) => {
    const { range } = kpiSeriesQuerySchema.parse(req.query);
    const series: KpiSeriesResponse = await kpi.getSeries(range);
    res.json(series);
  });

  return router;
}
