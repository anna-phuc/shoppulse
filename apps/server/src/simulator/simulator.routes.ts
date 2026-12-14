import { setSimulatorModeSchema, type SimulatorModeState } from '@shoppulse/shared-types';
import { Router } from 'express';

import { requireRole } from '../modules/auth/auth.middleware.js';
import type { Simulator } from './simulator.js';

/** `GET/POST /simulator/mode`, chỉ admin (T06). POST đổi trạng thái thì phát `simulator:mode`. */
export function createSimulatorRouter(simulator: Simulator): Router {
  const router = Router();
  router.use(requireRole('admin'));

  router.get('/mode', (_req, res) => {
    const state: SimulatorModeState = simulator.getMode();
    res.json(state);
  });

  router.post('/mode', (req, res) => {
    const { mode } = setSimulatorModeSchema.parse(req.body);
    const state: SimulatorModeState = simulator.setMode(mode);
    res.json(state);
  });

  return router;
}
