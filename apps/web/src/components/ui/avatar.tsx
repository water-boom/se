import * as React from 'react';
import { cn, formatAvatarInitials } from '../../lib/utils';

export interface AvatarProps extends React.HTMLAttributes<HTMLSpanElement> {
  src?: string | null;
  name?: string | null;
  alt?: string;
  fallback?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  shape?: 'circle' | 'rounded';
}

const AVATAR_SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-6 w-6 text-[10.5px]',
  md: 'h-7 w-7 text-xs',
  lg: 'h-9 w-9 text-sm',
};

export const Avatar = React.forwardRef<HTMLSpanElement, AvatarProps>(
  (
    {
      className,
      src,
      name,
      alt,
      fallback = '访',
      size = 'md',
      shape = 'circle',
      ...props
    },
    ref,
  ) => {
    const [imgFailed, setImgFailed] = React.useState(false);
    const trimmedSrc = typeof src === 'string' ? src.trim() : '';

    React.useEffect(() => {
      setImgFailed(false);
    }, [trimmedSrc]);

    const initials = formatAvatarInitials(name, fallback);
    const showImage = Boolean(trimmedSrc) && !imgFailed;
    const accessibleLabel = alt ?? (name?.trim() || undefined);

    return (
      <span
        ref={ref}
        className={cn(
          'relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden border border-line bg-subtle font-medium text-ink-muted',
          shape === 'circle' ? 'rounded-full' : 'rounded-md',
          AVATAR_SIZE_CLASSES[size],
          className,
        )}
        aria-label={!showImage ? accessibleLabel : undefined}
        {...props}
      >
        {showImage ? (
          <img
            src={trimmedSrc}
            alt={accessibleLabel || ''}
            className="h-full w-full object-cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span aria-hidden={accessibleLabel ? undefined : 'true'}>{initials}</span>
        )}
      </span>
    );
  },
);
Avatar.displayName = 'Avatar';
