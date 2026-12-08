'use client';

import * as React from 'react';
import { cn } from 'cn';
import { toast } from '@sidekickdb/components';
import {
  Button as StockButton,
  buttonVariants,
} from '@/components/shadcn/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/shadcn/ui/tooltip';

// The dashboard's button props, kept so call sites do not change. Primary
// (and cta) is the stock default variant, Solid Glass's ink pane.
const variants = {
  primary: 'default',
  cta: 'default',
  secondary: 'outline',
  subtle: 'ghost',
  destructive: 'destructive',
} as const;

const sizes = {
  nano: 'xs',
  mini: 'sm',
  normal: 'default',
  large: 'lg',
  xl: 'lg',
} as const;

type ButtonProps = Omit<
  React.ComponentProps<typeof StockButton>,
  'type' | 'variant' | 'size'
> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  type?: 'link' | 'link-new' | 'button' | 'submit';
  href?: string;
  loading?: boolean;
};

export function Button({
  variant = 'primary',
  size = 'normal',
  type = 'button',
  href,
  loading,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  const inactive = loading || disabled;

  if (type === 'link' || (type === 'link-new' && href)) {
    // A plain <a>: Base UI's Button with nativeButton={false} would add
    // role="button" to a link.
    const { onClick, ...rest } = props as React.ComponentProps<'a'>;
    return (
      <a
        {...rest}
        data-slot="button"
        className={cn(
          buttonVariants({ variant: variants[variant], size: sizes[size] }),
          inactive && 'pointer-events-none opacity-50',
          loading && 'cursor-wait',
          className,
        )}
        {...(type === 'link-new'
          ? { target: '_blank', rel: 'noopener noreferrer' }
          : {})}
        {...(inactive ? { 'aria-disabled': true } : { href, onClick })}
      >
        {children}
      </a>
    );
  }

  return (
    <StockButton
      {...props}
      // A button that renders another element (nativeButton={false}, e.g. a
      // link) takes no type.
      type={
        props.nativeButton === false
          ? undefined
          : type === 'submit'
            ? 'submit'
            : 'button'
      }
      variant={variants[variant]}
      size={sizes[size]}
      disabled={inactive}
      {...(loading && { 'aria-busy': true })}
      className={cn(loading && 'cursor-wait', className)}
    >
      {children}
    </StockButton>
  );
}

export function IconButton({
  icon,
  label,
  onClick,
  disabled,
  labelDirection,
  variant,
  className,
  ...props
}: Omit<
  React.ComponentProps<typeof StockButton>,
  'variant' | 'size' | 'onClick' | 'children'
> & {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  labelDirection?: 'top' | 'bottom' | 'left' | 'right';
  variant?: 'primary' | 'secondary' | 'subtle';
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <StockButton
            {...props}
            variant={variants[variant ?? 'subtle']}
            size="icon"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className={className}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent side={labelDirection}>{label}</TooltipContent>
    </Tooltip>
  );
}

function errorMessageFrom(errorMessage: string, error: any): string {
  let base = errorMessage;

  const topLevelMessage = error?.message as string | undefined;
  const hintMessage = error?.hint?.errors?.[0]?.message as string | undefined;

  const hasTopLevelMessage = topLevelMessage?.length;
  if (hasTopLevelMessage) {
    base += `\n${topLevelMessage}`;
  }

  // Sometimes the hint is already part of the top-level message.
  const hintIsDistinct =
    hintMessage?.length &&
    (!hasTopLevelMessage || topLevelMessage!.indexOf(hintMessage) === -1);

  if (hintIsDistinct) {
    base += `\n${hintMessage}`;
  }

  return base;
}

export function ActionButton({
  type,
  variant,
  disabled,
  className,
  label,
  submitLabel,
  errorMessage,
  successMessage,
  onClick,
  tabIndex,
  title,
  ...props
}: Omit<
  React.ComponentProps<typeof Button>,
  'type' | 'variant' | 'onClick' | 'children' | 'loading' | 'href'
> & {
  type?: 'button' | 'submit';
  variant?: 'primary' | 'secondary' | 'destructive';
  disabled?: boolean;
  className?: string;
  label: React.ReactNode;
  submitLabel: string;
  errorMessage: string;
  successMessage?: string;
  onClick: () => any;
  tabIndex?: number;
  title?: string;
}) {
  const [submitting, setSubmitting] = React.useState(false);

  async function _onClick() {
    if (submitting) return;

    setSubmitting(true);
    try {
      await onClick();
      if (successMessage) {
        toast.success(successMessage, { richColors: true });
      }
    } catch (error) {
      toast.error(errorMessageFrom(errorMessage, error), { richColors: true });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Button
      {...props}
      tabIndex={tabIndex}
      variant={variant ?? 'secondary'}
      type={type}
      disabled={disabled || submitting}
      className={className}
      onClick={_onClick}
      title={title}
    >
      {submitting ? submitLabel : label}
    </Button>
  );
}
