/**
 * Đọc body response trong test qua schema Zod theo hợp đồng của shared-types.
 * supertest trả `res.body` kiểu `any`; parse vừa giữ type an toàn vừa kiểm tra đúng shape.
 */
import { ERROR_CODES, authUserSchema } from '@shoppulse/shared-types';
import type { Response } from 'supertest';
import { z } from 'zod';

const errorBodySchema = z.strictObject({
  error: z.strictObject({
    code: z.enum(ERROR_CODES),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});

const loginBodySchema = z.strictObject({
  accessToken: z.string().min(1),
  user: authUserSchema,
});

const meBodySchema = z.strictObject({ user: authUserSchema });

const issuesSchema = z.array(z.strictObject({ path: z.string(), message: z.string() }));

export function errorOf(res: Response) {
  return errorBodySchema.parse(res.body).error;
}

/** `details` của lỗi VALIDATION: danh sách `{ path, message }`. */
export function issuesOf(res: Response) {
  return issuesSchema.parse(errorOf(res).details);
}

export function loginBodyOf(res: Response) {
  return loginBodySchema.parse(res.body);
}

export function meBodyOf(res: Response) {
  return meBodySchema.parse(res.body);
}
