import type {
  ConversationListItem,
  ConversationsResponse,
  MessagesPage,
} from '@shoppulse/shared-types';

import { api } from '@/services/api';

/** Số tin mỗi trang (server mặc định 30, tối đa `MESSAGES_PAGE_MAX` = 50). */
export const MESSAGES_PAGE_SIZE = 30;

export const CONVERSATIONS_TAG = { type: 'Conversation', id: 'LIST' } as const;

/** Tag của lịch sử một hội thoại; listener invalidate theo id khi entry đang tải (D-057). */
export const messagesTag = (conversationId: string) =>
  ({ type: 'Message', id: conversationId }) as const;

/**
 * Inbox (T15, D-057).
 *
 * `getMessages` là infinite query với **"trang kế tiếp" = tin CŨ HƠN**: `pages[0]` là trang mới
 * nhất (`pageParam = null`), trang sau lấy bằng `before = id tin cũ nhất của trang cuối`. Chiều này
 * bắt buộc: khi refetch (resync, invalidate), RTK tải lại từ `pageParams[0]` rồi đi tiếp bằng
 * `getNextPageParam`; nếu tin cũ là "previous page" thì sau refetch chỉ còn trang cũ nhất.
 * Không đặt `maxPages` (vượt giới hạn RTK bỏ trang ở đầu kia, tức trang mới nhất).
 */
export const inboxApi = api.injectEndpoints({
  endpoints: (build) => ({
    getConversations: build.query<ConversationListItem[], void>({
      query: () => '/conversations',
      transformResponse: (response: ConversationsResponse) => response.items,
      providesTags: [CONVERSATIONS_TAG],
    }),

    getMessages: build.infiniteQuery<MessagesPage, string, string | null>({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.items[0]?.id : undefined),
      },
      query: ({ queryArg, pageParam }) => ({
        url: `/conversations/${encodeURIComponent(queryArg)}/messages`,
        params: {
          limit: MESSAGES_PAGE_SIZE,
          ...(pageParam === null ? {} : { before: pageParam }),
        },
      }),
      providesTags: (_result, _error, conversationId) => [messagesTag(conversationId)],
    }),
  }),
});

export const { useGetConversationsQuery, useGetMessagesInfiniteQuery } = inboxApi;
