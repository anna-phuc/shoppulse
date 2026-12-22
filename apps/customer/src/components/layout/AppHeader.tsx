'use client';

import AppBar from '@mui/material/AppBar';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { preloadChatPanelProps } from '@/components/chat/chatPanelLoader';
import { useAuth } from '@/contexts/AuthContext';
import { useChatDispatch } from '@/contexts/ChatContext';
import { useT } from '@/contexts/LocaleContext';

import { ConnectionBadge } from './ConnectionBadge';
import { NAV_ITEMS, navValueOf } from './navItems';

/**
 * AppBar: logo, tab ngang (từ `md`), huy hiệu kết nối, avatar. Chỉ dùng `user` (đổi rất ít), `t`,
 * `openChat` (không đổi) và đường dẫn: đổi token, tin chat mới hay mạng chập chờn không làm
 * component này render lại (D-117). Tab ẩn/hiện bằng breakpoint CSS, không `useMediaQuery`, nên SSR
 * và client giống nhau.
 */
export function AppHeader() {
  const { user } = useAuth();
  const { openChat } = useChatDispatch();
  const t = useT();
  const value = navValueOf(usePathname());
  const initial = user?.email.charAt(0).toUpperCase() ?? '?';

  return (
    <AppBar
      position="sticky"
      color="inherit"
      elevation={0}
      sx={{ borderBottom: 1, borderColor: 'divider' }}
    >
      <Toolbar sx={{ gap: { xs: 1, sm: 2 }, minHeight: { xs: 56 } }}>
        <Typography
          component={Link}
          href="/orders"
          variant="h6"
          sx={{ fontWeight: 800, color: 'primary.main', textDecoration: 'none', flexShrink: 0 }}
        >
          {t('app.name')}
        </Typography>
        <Box
          component="nav"
          aria-label={t('nav.label')}
          sx={{ display: { xs: 'none', md: 'flex' }, flex: 1 }}
        >
          <Tabs value={value} aria-label={t('nav.label')}>
            {NAV_ITEMS.map((item) =>
              item.href ? (
                <Tab
                  key={item.value}
                  value={item.value}
                  label={t(item.label)}
                  icon={item.icon}
                  iconPosition="start"
                  component={Link}
                  href={item.href}
                  sx={{ minHeight: 64 }}
                />
              ) : (
                <Tab
                  key={item.value}
                  value={item.value}
                  label={t(item.label)}
                  icon={item.icon}
                  iconPosition="start"
                  {...preloadChatPanelProps}
                  onClick={() => openChat()}
                  sx={{ minHeight: 64 }}
                />
              ),
            )}
          </Tabs>
        </Box>
        <Box sx={{ flex: { xs: 1, md: 0 } }} />
        <ConnectionBadge />
        <IconButton
          component={Link}
          href="/account"
          aria-label={user ? t('avatar.label', { email: user.email }) : t('nav.account')}
          sx={{ p: 0.5 }}
        >
          <Avatar sx={{ width: 32, height: 32, bgcolor: 'secondary.main', fontSize: 16 }}>
            {initial}
          </Avatar>
        </IconButton>
      </Toolbar>
    </AppBar>
  );
}
