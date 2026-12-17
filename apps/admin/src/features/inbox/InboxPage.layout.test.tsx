import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { makeConversation, makeMessage } from './inbox.fixtures';
import { conversationButton, setupInbox } from './inbox.test-utils';

/**
 * (E13) jsdom không tính layout. Kiểm ở mức hợp đồng: (1) CSS của Inbox (đọc bằng CSSOM) ẩn/hiện
 * đúng vùng ở hai breakpoint riêng của Inbox, 992 và 1280 px (D-057, khác 768 của khung D-109);
 * (2) `data-pane` trên khung Inbox đi theo URL. Bố cục thật thử ở 375/1440 px trong trình duyệt.
 */
describe('Inbox.module.css', () => {
  const cssPath = fileURLToPath(import.meta.url).replace(
    /InboxPage\.layout\.test\.tsx$/,
    'Inbox.module.css',
  );
  const loadSheet = () => {
    const style = document.createElement('style');
    style.textContent = readFileSync(cssPath, 'utf8');
    document.head.append(style);
    const parsed = style.sheet;
    style.remove();
    expect(parsed).not.toBeNull();
    return parsed as CSSStyleSheet;
  };
  const mediaRules = (sheet: CSSStyleSheet, mediaText: string) => {
    const media = [...sheet.cssRules].find(
      (rule): rule is CSSMediaRule =>
        rule instanceof CSSMediaRule && rule.media.mediaText === mediaText,
    );
    expect(media, mediaText).toBeDefined();
    return (media as CSSMediaRule).cssRules;
  };
  const rule = (rules: CSSRuleList, selector: string) => {
    const found = [...rules].find(
      (item): item is CSSStyleRule =>
        item instanceof CSSStyleRule && item.selectorText === selector,
    );
    expect(found, selector).toBeDefined();
    return (found as CSSStyleRule).style;
  };

  it('từ 1280 px: danh sách 320 px, chat co giãn, cột tóm tắt 280 px; không có nút quay lại', () => {
    const rules = loadSheet().cssRules;
    expect(rule(rules, 'section.list').getPropertyValue('flex')).toBe('0 0 320px');
    expect(rule(rules, 'section.chat').getPropertyValue('flex')).toBe('1 1 auto');
    expect(rule(rules, 'aside.summary').getPropertyValue('flex')).toBe('0 0 280px');
    expect(rule(rules, 'button.backButton').getPropertyValue('display')).toBe('none');
  });

  it('dòng dài không đẩy rộng khung: danh sách min-width 0, avatar không co (lỗi thấy ở 375 px)', () => {
    const rules = loadSheet().cssRules;
    expect(rule(rules, 'section.list').getPropertyValue('min-width')).toBe('0px');
    expect(rule(rules, '.avatar').getPropertyValue('flex')).toBe('0 0 auto');
  });

  it('dưới 1280 px: ẩn cột tóm tắt', () => {
    const rules = mediaRules(loadSheet(), '(max-width: 1279.98px)');
    expect(rule(rules, 'aside.summary').getPropertyValue('display')).toBe('none');
  });

  it('dưới 992 px: một vùng theo data-pane, danh sách chiếm hết chiều ngang, hiện nút quay lại', () => {
    const rules = mediaRules(loadSheet(), '(max-width: 991.98px)');
    expect(rule(rules, 'section.list').getPropertyValue('flex')).toBe('1 1 auto');
    const hidden = rule(
      rules,
      '.inbox[data-pane="chat"] section.list, .inbox[data-pane="list"] section.chat',
    );
    expect(hidden.getPropertyValue('display')).toBe('none');
    expect(rule(rules, 'button.backButton').getPropertyValue('display')).toBe('inline-flex');
  });
});

describe('InboxPage: data-pane theo URL', () => {
  const conversations = [makeConversation({ id: 'cv_1', customerId: 'c_1', customerName: 'An' })];
  const histories = { cv_1: [makeMessage({ conversationId: 'cv_1', text: 'Chào' })] };
  const pane = () => document.querySelector('[data-pane]')?.getAttribute('data-pane');

  it('không có ?customer= → "list"; chọn hội thoại → "chat"; quay lại → "list"', async () => {
    setupInbox({ conversations, histories, url: '/admin/inbox' });
    const user = userEvent.setup();
    await screen.findByText('An');
    expect(pane()).toBe('list');

    await user.click(conversationButton(/An/));
    await waitFor(() => {
      expect(pane()).toBe('chat');
    });

    await user.click(screen.getByRole('button', { name: 'Quay lại danh sách' }));
    await waitFor(() => {
      expect(pane()).toBe('list');
    });
  });

  it('vào thẳng ?customer= → "chat" ngay từ lần render đầu', () => {
    setupInbox({ conversations, histories, url: '/admin/inbox?customer=c_1' });
    expect(pane()).toBe('chat');
  });
});
