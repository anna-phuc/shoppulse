'use client';

import { Button, Result } from 'antd';

import { FullScreenSpinner } from '@/shared/FullScreenSpinner';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { selectRestoreUnavailable } from './authSlice';
import { restoreSession } from './session';

/**
 * Màn hình khi chưa biết phiên (`status: 'unknown'`): đang khôi phục thì quay chờ; khôi phục không
 * có câu trả lời (mạng, 5xx) thì báo lỗi và cho thử lại, không đưa về trang đăng nhập (D-045).
 */
export function SessionPending() {
  const unavailable = useAppSelector(selectRestoreUnavailable);
  const dispatch = useAppDispatch();
  if (!unavailable) return <FullScreenSpinner />;
  return (
    <Result
      status="warning"
      title="Không kết nối được máy chủ"
      subTitle="Chưa kiểm tra được phiên đăng nhập. Kiểm tra kết nối mạng rồi thử lại."
      extra={
        <Button type="primary" onClick={() => void dispatch(restoreSession())}>
          Thử lại
        </Button>
      }
      style={{ paddingTop: '20vh' }}
    />
  );
}
