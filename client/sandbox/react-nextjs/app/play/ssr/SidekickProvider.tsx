'use client';

import { User } from '@sidekickdb/react';
import { SidekickSuspenseProvider } from '@sidekickdb/react/nextjs';
import { db } from './db';

export const SidekickProvider = ({
  children,
  user,
}: {
  children: React.ReactNode;
  user: User | null;
}) => {
  return (
    <SidekickSuspenseProvider user={user} db={db}>
      {children}
    </SidekickSuspenseProvider>
  );
};
