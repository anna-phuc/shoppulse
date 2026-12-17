import {
  loginResponseSchema,
  type LoginRequest,
  type LoginResponse,
  type LogoutRequest,
} from '@shoppulse/shared-types';

import { api } from '@/services/api';

import { ADMIN_AUDIENCE } from './audience';

/** Dữ liệu form đăng nhập; audience do app tự thêm. */
export type LoginBody = Omit<LoginRequest, 'audience'>;

export const authApi = api.injectEndpoints({
  endpoints: (build) => ({
    login: build.mutation<LoginResponse, LoginBody>({
      query: (form) => ({
        url: '/auth/login',
        method: 'POST',
        body: { ...form, audience: ADMIN_AUDIENCE } satisfies LoginRequest,
      }),
      // Kiểm tra body lúc chạy theo hợp đồng của shared-types.
      transformResponse: (body: unknown) => loginResponseSchema.parse(body),
    }),
    logout: build.mutation<null, void>({
      query: () => ({
        url: '/auth/logout',
        method: 'POST',
        body: { audience: ADMIN_AUDIENCE } satisfies LogoutRequest,
      }),
    }),
  }),
});

export const { useLoginMutation, useLogoutMutation } = authApi;
