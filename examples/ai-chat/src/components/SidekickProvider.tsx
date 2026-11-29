'use client';

import { db } from '@/lib/db';
import { type User } from '@sidekickdb/react';
import { SidekickSuspenseProvider } from '@sidekickdb/react/nextjs';
import React from 'react';

export const SidekickProvider = ({
  children,
  user,
}: {
  children: React.ReactNode;
  user: User | null;
}) => (
  <SidekickSuspenseProvider user={user} db={db}>
    {children}
  </SidekickSuspenseProvider>
);
