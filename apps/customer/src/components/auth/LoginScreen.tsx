'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { useAuth } from '@/contexts/AuthContext';
import { useT, type Translate } from '@/contexts/LocaleContext';
import { DEMO_CUSTOMER } from '@/lib/auth/demoAccount';
import type { LoginError } from '@/lib/auth/loginRequest';
import { safeNext } from '@/lib/auth/safeNext';

import { FullScreenLoader } from '../FullScreenLoader';
import { SessionPending } from './SessionPending';

type FormError = LoginError | { kind: 'required' };

/** Câu hiển thị: ưu tiên message của server (D-049: 403 tài khoản admin), có câu dự phòng. */
function errorText(error: FormError, t: Translate): string {
  switch (error.kind) {
    case 'server':
      return error.message;
    case 'required':
      return t('login.required');
    case 'network':
      return t('login.error.network');
    case 'notCustomer':
      return t('login.error.forbidden');
    case 'status':
      if (error.status === 401) return t('login.error.invalid');
      if (error.status === 403) return t('login.error.forbidden');
      if (error.status === 429) return t('login.error.rateLimited');
      return t('login.error.generic');
  }
}

const isWrongAudience = (error: FormError) =>
  error.kind === 'notCustomer' || ('status' in error && error.status === 403);

export function LoginScreen() {
  const { status, login } = useAuth();
  const t = useT();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  // Chặn bấm trùng trước khi React kịp render lại nút `disabled`.
  const inFlight = useRef(false);

  useEffect(() => {
    if (status === 'authenticated') router.replace(next);
  }, [status, router, next]);

  if (status === 'unknown') return <SessionPending />;
  if (status === 'authenticated') return <FullScreenLoader label={t('session.loading')} />;

  async function submit(credentials: { email: string; password: string }) {
    if (inFlight.current) return;
    if (!credentials.email.trim() || !credentials.password) {
      setError({ kind: 'required' });
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    // Tài khoản admin bị server từ chối bằng 403 trước khi đặt cookie (D-049): chỉ hiện message,
    // không gọi /auth/logout. Thành công → `status` đổi, effect ở trên chuyển trang.
    const result = await login(credentials.email.trim(), credentials.password);
    inFlight.current = false;
    setSubmitting(false);
    if (!result.ok) setError(result.error);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({ email, password });
  }

  function signInWithDemo() {
    setEmail(DEMO_CUSTOMER.email);
    setPassword(DEMO_CUSTOMER.password);
    void submit(DEMO_CUSTOMER);
  }

  return (
    <Box
      component="main"
      sx={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        px: 2,
        py: 4,
      }}
    >
      <Card sx={{ width: '100%', maxWidth: 400 }}>
        <CardContent sx={{ p: { xs: 2.5, sm: 3 } }}>
          <Typography variant="h1" gutterBottom>
            {t('app.name')}
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 3 }}>
            {t('login.subtitle')}
          </Typography>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {errorText(error, t)}
              {isWrongAudience(error) && (
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  {t('login.adminHint')}
                </Typography>
              )}
            </Alert>
          )}
          <Stack component="form" noValidate spacing={2} onSubmit={onSubmit}>
            <TextField
              label={t('login.email')}
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={submitting}
              fullWidth
            />
            <TextField
              label={t('login.password')}
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={submitting}
              fullWidth
            />
            <Button type="submit" variant="contained" size="large" disabled={submitting} fullWidth>
              {t('login.submit')}
            </Button>
            <Button
              variant="outlined"
              color="secondary"
              size="large"
              onClick={signInWithDemo}
              disabled={submitting}
              fullWidth
            >
              {t('login.demo')}
            </Button>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
