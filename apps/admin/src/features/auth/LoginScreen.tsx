'use client';

import { Alert, Button, Card, Flex, Form, Input, Typography } from 'antd';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { FullScreenSpinner } from '@/shared/FullScreenSpinner';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { useLoginMutation, type LoginBody } from './authApi';
import styles from './LoginScreen.module.css';
import { selectAuthStatus, sessionStarted } from './authSlice';
import { DEMO_ADMIN } from './demoAccount';
import { NOT_ADMIN_MESSAGE, loginErrorMessage } from './loginError';
import { safeNext } from './safeNext';
import { SessionPending } from './SessionPending';

export function LoginScreen() {
  const status = useAppSelector(selectAuthStatus);
  const dispatch = useAppDispatch();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [form] = Form.useForm<LoginBody>();
  const [login, { isLoading: submitting }] = useLoginMutation();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'authenticated') router.replace(next);
  }, [status, router, next]);

  // Chưa biết phiên (hoặc máy chủ không trả lời) / đã đăng nhập (đang chuyển trang): không cho
  // form chớp qua.
  if (status === 'unknown') return <SessionPending />;
  if (status === 'authenticated') return <FullScreenSpinner />;

  async function onFinish(values: LoginBody) {
    setError(null);
    try {
      // Tài khoản khách bị server từ chối bằng 403 trước khi đặt cookie (D-049); message của server
      // hiện qua loginErrorMessage. Không cần gọi /auth/logout.
      const session = await login(values).unwrap();
      if (session.user.role !== 'admin') {
        // Phòng thủ nếu server vi phạm hợp đồng: không mở phiên. Cookie đó sẽ bị server thu hồi ở
        // lần refresh đầu tiên vì sai audience, nên cũng không gọi logout.
        setError(NOT_ADMIN_MESSAGE);
        return;
      }
      dispatch(sessionStarted(session));
    } catch (loginError) {
      setError(loginErrorMessage(loginError));
    }
  }

  return (
    <Flex align="center" justify="center" style={{ minHeight: '100vh', padding: 16 }}>
      <Card style={{ width: '100%', maxWidth: 400 }}>
        <Typography.Title level={3} style={{ marginTop: 0 }}>
          ShopPulse Admin
        </Typography.Title>
        <Typography.Paragraph type="secondary">
          Đăng nhập để vào trang quản trị.
        </Typography.Paragraph>
        {error && (
          <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} role="alert" />
        )}
        <Form<LoginBody>
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => void onFinish(values)}
          disabled={submitting}
        >
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: 'Vui lòng nhập email' },
              { type: 'email', message: 'Email không đúng định dạng' },
            ]}
          >
            <Input autoComplete="username" inputMode="email" autoFocus />
          </Form.Item>
          <Form.Item
            label="Mật khẩu"
            name="password"
            rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
          >
            <Input.Password autoComplete="current-password" className={styles.password} />
          </Form.Item>
          <Flex vertical gap={8}>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={submitting}
              disabled={submitting}
            >
              Đăng nhập
            </Button>
            <Button
              block
              onClick={() => {
                setError(null);
                form.setFieldsValue(DEMO_ADMIN);
              }}
            >
              Dùng tài khoản demo
            </Button>
          </Flex>
        </Form>
      </Card>
    </Flex>
  );
}
