import {
  loginResponseSchema,
  type LoginRequest,
  type LoginResponse,
} from '@shoppulse/shared-types';

import { api } from '@/services/api';

export type LoginBody = LoginRequest;

export const authApi = api.injectEndpoints({
  endpoints: (build) => ({
    login: build.mutation<LoginResponse, LoginBody>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      // Kiểm tra body lúc chạy theo hợp đồng của shared-types.
      transformResponse: (body: unknown) => loginResponseSchema.parse(body),
    }),
    logout: build.mutation<null, void>({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
    }),
  }),
});

export const { useLoginMutation, useLogoutMutation } = authApi;
