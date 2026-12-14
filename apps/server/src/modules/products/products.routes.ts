import {
  productsQuerySchema,
  updateProductSchema,
  type Product,
  type ProductsResponse,
} from '@shoppulse/shared-types';
import { Router } from 'express';

import { idParamsSchema } from '../../lib/params.js';
import { requireRole } from '../auth/auth.middleware.js';
import type { ProductsService } from './products.service.js';

export function createProductsRouter(products: ProductsService): Router {
  const router = Router();
  router.use(requireRole('admin'));

  router.get('/', async (req, res) => {
    const result: ProductsResponse = await products.list(productsQuerySchema.parse(req.query));
    res.json(result);
  });

  router.patch('/:id', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body = updateProductSchema.parse(req.body);
    const product: Product = await products.updateThreshold(id, body.lowStockThreshold);
    res.json(product);
  });

  return router;
}
