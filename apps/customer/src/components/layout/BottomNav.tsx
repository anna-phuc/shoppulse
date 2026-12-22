'use client';

import BottomNavigation from '@mui/material/BottomNavigation';
import BottomNavigationAction from '@mui/material/BottomNavigationAction';
import Paper from '@mui/material/Paper';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { preloadChatPanelProps } from '@/components/chat/chatPanelLoader';
import { useChatDispatch } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

import { NAV_ITEMS, navValueOf } from './navItems';

/** Thanh điều hướng đáy trên màn nhỏ (dưới `md`); từ `md` dùng tab trên AppBar. */
export function BottomNav() {
  const { openChat } = useChatDispatch();
  const t = useT();
  const value = navValueOf(usePathname());

  return (
    <Paper
      component="nav"
      aria-label={t('nav.label')}
      elevation={0}
      sx={{
        display: { xs: 'block', md: 'none' },
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: (theme) => theme.zIndex.appBar,
        borderTop: 1,
        borderColor: 'divider',
        pb: 'env(safe-area-inset-bottom)',
      }}
    >
      <BottomNavigation showLabels value={value}>
        {NAV_ITEMS.map((item) =>
          item.href ? (
            <BottomNavigationAction
              key={item.value}
              value={item.value}
              label={t(item.label)}
              icon={item.icon}
              component={Link}
              href={item.href}
            />
          ) : (
            <BottomNavigationAction
              key={item.value}
              value={item.value}
              label={t(item.label)}
              icon={item.icon}
              {...preloadChatPanelProps}
              onClick={() => openChat()}
            />
          ),
        )}
      </BottomNavigation>
    </Paper>
  );
}
