'use client';

import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/contexts/LocaleContext';
import { useThemeMode } from '@/contexts/ThemeModeContext';
import { LOCALES, isLocale } from '@/i18n/messages';

/** `/account`: thông tin khách, dark mode, ngôn ngữ, đăng xuất. */
export function AccountScreen() {
  const { user, logout } = useAuth();
  const { mode, setMode } = useThemeMode();
  const { locale, setLocale, t } = useLocale();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  async function onLogout() {
    setLoggingOut(true);
    await logout();
    router.replace('/login');
  }

  return (
    <Stack spacing={2}>
      <Typography variant="h1">{t('account.title')}</Typography>
      <Card>
        <CardContent>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center', minWidth: 0 }}>
            <Avatar sx={{ bgcolor: 'secondary.main' }}>
              {user?.email.charAt(0).toUpperCase() ?? '?'}
            </Avatar>
            <Stack sx={{ minWidth: 0 }}>
              <Typography variant="body2" color="text.secondary">
                {t('account.email')}
              </Typography>
              <Typography noWrap>{user?.email}</Typography>
            </Stack>
          </Stack>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <Stack spacing={2}>
            <Typography variant="h3" component="h2">
              {t('account.appearance')}
            </Typography>
            <FormControlLabel
              control={
                <Switch
                  checked={mode === 'dark'}
                  disabled={mode === null}
                  onChange={(event) => setMode(event.target.checked ? 'dark' : 'light')}
                />
              }
              label={t('account.darkMode')}
            />
            <FormControl fullWidth>
              <InputLabel id="account-language-label">{t('account.language')}</InputLabel>
              <Select
                labelId="account-language-label"
                id="account-language"
                label={t('account.language')}
                value={locale}
                onChange={(event) => {
                  if (isLocale(event.target.value)) setLocale(event.target.value);
                }}
              >
                {LOCALES.map((value) => (
                  <MenuItem key={value} value={value}>
                    {t(`locale.${value}`)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
        </CardContent>
      </Card>
      <Button
        variant="outlined"
        color="error"
        size="large"
        onClick={() => void onLogout()}
        disabled={loggingOut}
      >
        {t('account.logout')}
      </Button>
    </Stack>
  );
}
