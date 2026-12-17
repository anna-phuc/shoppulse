'use client';

import { Card, Flex, Switch, Typography } from 'antd';
import { useId, type ReactNode } from 'react';

import { soundEnabledChanged, themeChanged } from '@/features/ui/uiSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: (labelId: string) => ReactNode;
}) {
  const id = useId();
  return (
    <Flex justify="space-between" align="center" gap={16}>
      <div>
        <Typography.Text id={id} strong>
          {label}
        </Typography.Text>
        <br />
        <Typography.Text type="secondary">{hint}</Typography.Text>
      </div>
      {children(id)}
    </Flex>
  );
}

/**
 * Card "Giao diện": theme sáng/tối (slice `ui`, cookie D-042) và âm báo đơn mới (`ui.soundEnabled`,
 * localStorage). Bật âm báo → listener gọi `chime.preview()` ngay trong lần dispatch (cùng thao tác
 * của người dùng): mở khoá âm thanh của trình duyệt, và tiếng thử cho biết âm lượng.
 */
export function AppearanceCard() {
  const dispatch = useAppDispatch();
  const theme = useAppSelector((state) => state.ui.theme);
  const soundEnabled = useAppSelector((state) => state.ui.soundEnabled);

  return (
    <Card title="Giao diện">
      <Flex vertical gap={16}>
        <SettingRow label="Giao diện tối" hint="Đổi toàn bộ giao diện, lưu cho lần sau.">
          {(labelId) => (
            <Switch
              aria-labelledby={labelId}
              checked={theme === 'dark'}
              onChange={(checked) => dispatch(themeChanged(checked ? 'dark' : 'light'))}
            />
          )}
        </SettingRow>
        <SettingRow
          label="Âm báo khi có đơn mới"
          hint="Tối đa một tiếng mỗi 3 giây. Trình duyệt chặn âm thanh thì im lặng."
        >
          {(labelId) => (
            <Switch
              aria-labelledby={labelId}
              checked={soundEnabled}
              onChange={(checked) => dispatch(soundEnabledChanged(checked))}
            />
          )}
        </SettingRow>
      </Flex>
    </Card>
  );
}
