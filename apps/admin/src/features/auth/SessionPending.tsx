'use client';

import { Button, Result } from 'antd';

import { FullScreenSpinner } from '@/shared/FullScreenSpinner';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { selectRestoreUnavailable, selectRestoreWaking, sessionRestoreStarted } from './authSlice';

const WAKING_MESSAGE = 'Máy chủ đang khởi động, tự thử lại…';

/**
 * Màn hình khi chưa biết phiên (`status: 'unknown'`):
 * - đang khôi phục → quay chờ;
 * - lần thử gặp `unavailable`, còn lượt tự thử lại → quay chờ kèm "Máy chủ đang khởi động…" (D-116);
 * - hết lượt → báo lỗi + "Thử lại" (một chuỗi mới), không đưa về trang đăng nhập (D-045).
 *
 * Cả ba chỉ đọc state của store, nên HTML SSR và lần render đầu ở client là cùng màn chờ (D-112).
 */
export function SessionPending() {
  const unavailable = useAppSelector(selectRestoreUnavailable);
  const waking = useAppSelector(selectRestoreWaking);
  const dispatch = useAppDispatch();
  if (unavailable) {
    return (
      <Result
        status="warning"
        title="Không kết nối được máy chủ"
        subTitle="Chưa kiểm tra được phiên đăng nhập. Kiểm tra kết nối mạng rồi thử lại."
        extra={
          // `SessionBootstrap` thấy cờ tắt thì chạy chuỗi khôi phục mới (D-116).
          <Button type="primary" onClick={() => dispatch(sessionRestoreStarted())}>
            Thử lại
          </Button>
        }
        style={{ paddingTop: '20vh' }}
      />
    );
  }
  return waking ? <FullScreenSpinner label={WAKING_MESSAGE} /> : <FullScreenSpinner />;
}
