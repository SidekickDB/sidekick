import { Undo2Icon } from 'lucide-react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { buttonVariants, cn } from '@/components/dash/ui';

export const BackToAppsButton = () => {
  const element = document.getElementById('left-top-bar')!;
  if (!element) {
    return null;
  }
  // SidekickDB: a link with the stock ghost button's classes (Solid Glass).
  return createPortal(
    <Link
      className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'ml-4')}
      href="/dash"
    >
      <Undo2Icon aria-hidden="true" />
      Back to Apps
    </Link>,
    element,
  );
};
