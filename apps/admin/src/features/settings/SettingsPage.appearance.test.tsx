import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SOUND_PREF_KEY } from '@/features/ui/uiPersistence';
import { authenticated, renderWithStore } from '@/test/render';

import { AppearanceCard } from './AppearanceCard';

describe('Card Giao diện', () => {
  it('switch theme đổi ui.theme và cookie (D-042)', async () => {
    const user = userEvent.setup();
    const { store } = renderWithStore(<AppearanceCard />, { auth: authenticated() });
    const toggle = screen.getByRole('switch', { name: 'Giao diện tối' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    await user.click(toggle);
    expect(store.getState().ui.theme).toBe('dark');
    expect(document.cookie).toContain('sp_admin_theme=dark');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });

  it('âm báo mặc định tắt; bật → lưu localStorage và phát thử (mở khoá âm thanh)', async () => {
    const user = userEvent.setup();
    const chime = { play: vi.fn<() => void>(), preview: vi.fn<() => void>() };
    const { store } = renderWithStore(<AppearanceCard />, { auth: authenticated(), chime });
    const toggle = screen.getByRole('switch', { name: 'Âm báo khi có đơn mới' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    await user.click(toggle);
    expect(store.getState().ui.soundEnabled).toBe(true);
    expect(window.localStorage.getItem(SOUND_PREF_KEY)).toBe('true');
    expect(chime.preview).toHaveBeenCalledTimes(1);

    await user.click(toggle);
    expect(store.getState().ui.soundEnabled).toBe(false);
    expect(window.localStorage.getItem(SOUND_PREF_KEY)).toBe('false');
    expect(chime.preview).toHaveBeenCalledTimes(1);
  });
});
