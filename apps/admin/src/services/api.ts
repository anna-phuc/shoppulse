import { createApi } from '@reduxjs/toolkit/query/react';

import { baseQueryWithReauth } from './baseQuery';

/**
 * API gốc của Admin. Mỗi feature thêm endpoint bằng `api.injectEndpoints` (T08, T13–T16);
 * socket vá cache qua `api.util.updateQueryData` (D-106).
 */
export const api = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: ['Order', 'Kpi', 'Product', 'Conversation', 'Message'],
  endpoints: () => ({}),
});
