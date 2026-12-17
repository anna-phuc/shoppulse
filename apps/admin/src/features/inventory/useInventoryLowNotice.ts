'use client';

import type { InventoryLowPayload } from '@shoppulse/shared-types';
import { addListener } from '@reduxjs/toolkit';
import { App } from 'antd';
import { useEffect } from 'react';

import { eventsReceived } from '@/socket/socketActions';
import type { AppDispatch, RootState } from '@/store';
import { useAppDispatch } from '@/store/hooks';

import { productsApi } from './productsApi';

const addAppListener = addListener.withTypes<RootState, AppDispatch>();

/** Một key: lô sau thay thông báo của lô trước, burst không chồng hàng chục thông báo. */
export const INVENTORY_LOW_NOTICE_KEY = 'inventory-low';

/**
 * Khi trang Inventory đang mở: mỗi lô có `inventory:low` hiện **một** thông báo nhỏ. Listener gắn
 * theo vòng đời trang (`addListener`), rời trang là gỡ. Bảng không cần sự kiện này để đúng: Tag
 * "Sắp hết" đã đúng nhờ listener của cache (D-056).
 */
export function useInventoryLowNotice() {
  const dispatch = useAppDispatch();
  const { notification } = App.useApp();

  useEffect(
    () =>
      dispatch(
        addAppListener({
          actionCreator: eventsReceived,
          effect: (action, listenerApi) => {
            const lows: InventoryLowPayload[] = [];
            for (const item of action.payload.events) {
              if (item.event === 'inventory:low') lows.push(item.envelope.payload);
            }
            const first = lows[0];
            if (!first) return;
            if (lows.length > 1) {
              notification.warning({
                key: INVENTORY_LOW_NOTICE_KEY,
                title: `${String(lows.length)} sản phẩm vừa xuống dưới ngưỡng`,
              });
              return;
            }
            const products =
              productsApi.endpoints.getProducts.select({})(listenerApi.getState()).data ?? [];
            const name = products.find((product) => product.id === first.productId)?.name;
            notification.warning({
              key: INVENTORY_LOW_NOTICE_KEY,
              title: `Sắp hết hàng: ${name ?? first.productId}`,
              description: `Còn ${String(first.stock)}, ngưỡng ${String(first.threshold)}.`,
            });
          },
        }),
      ),
    [dispatch, notification],
  );
}
