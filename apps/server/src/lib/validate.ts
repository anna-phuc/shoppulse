import type { RequestHandler } from 'express';
import type { z } from 'zod';

type Params = Record<string, string>;

/**
 * Validate `req.body` bằng schema Zod; hợp lệ thì thay body bằng giá trị đã parse
 * (đã trim, lowercase, ép kiểu…). Sai thì chuyển ZodError cho error handler → 400 VALIDATION.
 */
export function validateBody<S extends z.ZodType>(
  schema: S,
): RequestHandler<Params, unknown, z.output<S>> {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(result.error);
      return;
    }
    req.body = result.data;
    next();
  };
}

/**
 * Validate `req.query`. Express 5 khai báo `req.query` là getter chỉ đọc,
 * nên giá trị đã parse được gắn đè lên chính request bằng defineProperty.
 */
export function validateQuery<S extends z.ZodType>(
  schema: S,
): RequestHandler<Params, unknown, unknown, z.output<S>> {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(result.error);
      return;
    }
    Object.defineProperty(req, 'query', {
      value: result.data,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    next();
  };
}
