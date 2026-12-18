import { act, screen, within } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { describe, expect, it } from 'vitest';

import { AccountScreen } from '@/components/account/AccountScreen';
import { OrdersScreen } from '@/components/orders/OrdersScreen';
import { currentUrl, nextNavigationMock, setLocation } from '@/test/navigation';

import { makeMessages } from './chat.fixtures';
import { chatDialog, chatInput, openByFab, renderChat } from './chat.test-utils';

/** Hai trang của layout `(main)` theo URL, như App Router: đổi URL thì trang cũ unmount, AppShell ở lại. */
function Pages() {
  const pathname = usePathname();
  return pathname === '/account' ? <AccountScreen /> : <OrdersScreen />;
}

/** Router của mock `next/navigation` (cùng object mà trang dùng); đổi URL như bấm link. */
const router = nextNavigationMock.useRouter();

describe('ChatWidget: giữ tin và nháp khi chuyển trang (test bắt buộc 3)', () => {
  it('/orders → /account khi panel đang mở: tin và nháp còn nguyên; trang phía sau vẫn bấm được', async () => {
    setLocation('/orders');
    const { user, remountShell } = await renderChat({
      desktop: true,
      history: makeMessages(1, 2),
      page: <Pages />,
    });
    await screen.findByRole('heading', { name: 'Đơn hàng của tôi' });
    await openByFab(user);
    await within(chatDialog()).findByText('Tin 2');
    await user.type(chatInput(), 'nháp dở');

    // Panel không modal: tab "Tài khoản" của AppBar vẫn dùng được khi chat đang mở.
    expect(screen.getByRole('tab', { name: 'Tài khoản' })).toBeTruthy();
    act(() => {
      router.push('/account');
    });
    expect(currentUrl()).toBe('/account');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(screen.queryByRole('heading', { name: 'Đơn hàng của tôi' })).toBeNull();

    expect(within(chatDialog()).getByText('Tin 1')).toBeTruthy();
    expect(within(chatDialog()).getByText('Tin 2')).toBeTruthy();
    expect((chatInput() as HTMLTextAreaElement).value).toBe('nháp dở');

    // Kể cả khi cả AppShell (và widget) remount, state vẫn nằm ở ChatProvider.
    remountShell(<Pages />);
    expect(within(chatDialog()).getByText('Tin 2')).toBeTruthy();
    expect((chatInput() as HTMLTextAreaElement).value).toBe('nháp dở');
  });
});
