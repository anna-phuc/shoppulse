import { z } from 'zod';

import { ERROR_CODES } from '../errors';
import { authUserSchema } from './entities';

// Schema cho body REST mà client cần kiểm tra lúc chạy (T07). Dùng `z.object` (bỏ qua field lạ)
// thay vì `strictObject`: server thêm field mới thì client cũ vẫn đọc được.

/** Body lỗi REST `{ error: { code, message, details? } }` – khớp kiểu `ApiErrorBody`. */
export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

/** Body của `POST /auth/login` và `POST /auth/refresh` – khớp kiểu `LoginResponse`. */
export const loginResponseSchema = z.object({
  accessToken: z.string().min(1),
  user: authUserSchema,
});
