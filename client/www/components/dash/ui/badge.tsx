import * as React from 'react';
import { Badge as StockBadge } from '@/components/shadcn/ui/badge';

// Solid Glass paints the default badge with an unlayered rule
// ([data-slot=badge][data-variant=default]), which a caller's bg-* class
// cannot override. A badge that brings its own background is a secondary
// one, whose background comes from a utility the caller's class replaces.
const ownBackground = /(^|\s)([\w-]+:)*bg-/;

export function Badge({
  variant,
  className,
  ...props
}: React.ComponentProps<typeof StockBadge>) {
  return (
    <StockBadge
      variant={
        variant ??
        (className && ownBackground.test(className) ? 'secondary' : 'default')
      }
      className={className}
      {...props}
    />
  );
}
