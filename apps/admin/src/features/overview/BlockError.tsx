'use client';

import { Alert, Button } from 'antd';

/**
 * Lỗi tải của **một** khối trên Overview, kèm nút thử lại của chính khối đó. Mỗi khối dùng query
 * riêng, nên một khối lỗi không làm hỏng các khối khác.
 */
export function BlockError({
  message,
  onRetry,
  retrying = false,
}: {
  message: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <Alert
      type="error"
      showIcon
      title={message}
      action={
        <Button size="small" onClick={onRetry} loading={retrying}>
          Thử lại
        </Button>
      }
    />
  );
}
