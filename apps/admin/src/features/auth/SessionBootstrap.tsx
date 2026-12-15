'use client';

import { useEffect } from 'react';

import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { selectAuthStatus } from './authSlice';
import { restoreSession } from './session';

/** Khôi phục phiên từ cookie một lần khi app khởi động. */
export function SessionBootstrap() {
  const dispatch = useAppDispatch();
  const status = useAppSelector(selectAuthStatus);

  useEffect(() => {
    if (status === 'unknown') void dispatch(restoreSession());
  }, [dispatch, status]);

  return null;
}
