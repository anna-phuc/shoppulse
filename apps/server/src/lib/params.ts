import { z } from 'zod';

/** `:id` trên URL: chuỗi id không rỗng, có giới hạn độ dài (giống idSchema của shared-types). */
export const idParamsSchema = z.object({ id: z.string().min(1).max(128) });
