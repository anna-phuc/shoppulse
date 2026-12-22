'use client';

import { Button, Flex, Typography, theme } from 'antd';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { demoToolsAvailable } from '@/socket/config';

import { installPerfBridge } from './perfBridge';
import { readStoredHudHidden, usePerfEnabled, useRestorePerfToggle } from './perfToggle';
import { renderStats, type IdSummary, type ProfilerStatus } from './renderStats';

/** HUD đọc số theo nhịp này, không theo từng commit, để chính HUD không chiếm main thread khi burst. */
export const HUD_REFRESH_MS = 1_000;

const formatMs = (ms: number) => `${ms.toFixed(1).replace('.', ',')} ms`;

type Row = { id: string } & IdSummary;

function readRows(): Row[] {
  return Object.entries(renderStats.summary().byId)
    .map(([id, summary]) => ({ id, ...summary }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

const getServerStatus = (): ProfilerStatus => 'unknown';
const getServerHidden = () => false;
const subscribeNever = () => () => undefined;

function PerfHudPanel() {
  const profiler = useSyncExternalStore(
    renderStats.subscribe,
    renderStats.profilerStatus,
    getServerStatus,
  );
  const [rows, setRows] = useState<Row[]>(readRows);
  const { token } = theme.useToken();

  useEffect(() => {
    installPerfBridge();
    const timer = setInterval(() => {
      setRows(readRows());
    }, HUD_REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);

  return (
    // Không `aria-live`/`role="status"`: số đổi liên tục, trình đọc màn hình sẽ đọc không ngừng.
    <aside
      aria-label="Bộ đếm render"
      style={{ position: 'fixed', insetInlineEnd: 16, insetBlockEnd: 16, zIndex: 1100 }}
    >
      {/* Khung tự vẽ bằng token thay vì AntD `Card`: `Card` kéo theo `Tabs` vào chunk dùng chung của mọi
          trang trong shell, làm trang vốn không dùng `Card` (Orders, Inventory, Inbox) tăng 43 KB thô (D-124). */}
      <div
        style={{
          width: 320,
          maxWidth: 'calc(100vw - 32px)',
          padding: token.paddingSM,
          background: token.colorBgElevated,
          color: token.colorText,
          border: `1px solid ${token.colorBorderSecondary}`,
          borderRadius: token.borderRadiusLG,
          boxShadow: token.boxShadowSecondary,
        }}
      >
        <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
          Bộ đếm render
        </Typography.Text>
        {profiler === 'inactive' ? (
          <Typography.Paragraph type="danger" style={{ marginBottom: 8 }}>
            Profiler không đo: bản build này không có profiling (cần next build --profile).
          </Typography.Paragraph>
        ) : null}
        {rows.length === 0 ? (
          <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
            Chưa có commit nào từ lần đặt lại gần nhất.
          </Typography.Paragraph>
        ) : (
          <table style={{ width: '100%', marginBottom: 8, fontVariantNumeric: 'tabular-nums' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'start' }}>Vùng</th>
                <th style={{ textAlign: 'end' }}>Commit</th>
                <th style={{ textAlign: 'end' }}>Tổng</th>
                <th style={{ textAlign: 'end' }}>Max</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-perf-id={row.id}>
                  <td>{row.id}</td>
                  <td style={{ textAlign: 'end' }}>{row.commits}</td>
                  <td style={{ textAlign: 'end' }}>{formatMs(row.totalActualMs)}</td>
                  <td style={{ textAlign: 'end' }}>{formatMs(row.maxActualMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Flex gap={8}>
          <Button
            size="small"
            onClick={() => {
              renderStats.reset();
              setRows(readRows());
            }}
          >
            Đặt lại
          </Button>
          <Button
            size="small"
            onClick={() => {
              console.table(readRows());
            }}
          >
            In console
          </Button>
        </Flex>
      </div>
    </aside>
  );
}

/**
 * HUD góc màn hình của bộ đếm render (T21, D-124). Chỉ hiện khi công cụ demo dùng được **và** switch
 * "Bộ đếm render" đang bật, trừ khi tab đặt `PERF_HUD_HIDDEN_KEY` (đo không HUD). Gắn trong
 * `AdminShell`, ngoài mọi cây được đo.
 */
export function PerfHud() {
  useRestorePerfToggle();
  const enabled = usePerfEnabled();
  // Server và lần hydrate là false (D-112); khoá không đổi trong lúc trang chạy nên không cần subscribe.
  const hidden = useSyncExternalStore(subscribeNever, readStoredHudHidden, getServerHidden);
  if (!enabled || hidden || !demoToolsAvailable()) return null;
  return <PerfHudPanel />;
}
