import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

/**
 * Shared `Button` / `IconButton` primitives (11C-R0 foundation).
 *
 * Centralizes the button styling that has so far been hand-rolled inline
 * across the app (`LoginPage`, `SeriesForm`, `EpisodeUploadForm`,
 * `ManageMediaPanel`, …) into one accessible, touch-target-safe component.
 * Every rendered button — `md` or `sm` — has a minimum 44x44px hit area
 * (`min-h-11`, and `min-w-11` for `IconButton`), matching the WCAG 2.5.5 /
 * iOS Human Interface Guidelines minimum tappable size.
 *
 * NOT yet adopted by any existing page in this work unit (11C-R0) — that
 * migration happens in the later 11C-R1..R5 units. This file is exercised
 * only by its own `Button.test.tsx` so it isn't dead/unlinted code.
 */

export type ButtonVariant = 'primary' | 'secondary' | 'danger';
export type ButtonSize = 'md' | 'sm';

/**
 * Variant class maps match the inline styles already in use across the app:
 * `primary` mirrors the existing `bg-primary ... hover:bg-primary-hover`
 * submit buttons (LoginPage, SeriesForm, EpisodeUploadForm), `secondary`
 * mirrors the existing `border border-border ... hover:bg-surface-muted`
 * "Cancel"/"Look up" buttons, and `danger` is a new brand-red variant (the
 * theme's `--color-brand-red`) for destructive actions introduced by later
 * units (e.g. revoke/unpublish-with-confirmation).
 */
const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover',
  secondary: 'border border-border text-text hover:bg-surface-muted',
  danger: 'bg-brand-red text-white hover:bg-brand-red/90',
};

// `min-h-11` = 2.75rem = 44px, the minimum touch target. It is applied at
// every size so `sm` can shrink horizontal padding/font without the button
// ever becoming shorter than a tappable target.
const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-4 py-2 text-sm',
  sm: 'min-h-11 px-3 py-1.5 text-xs',
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'min-h-11 min-w-11 p-2.5',
  sm: 'min-h-11 min-w-11 p-2',
};

const BASE_CLASSES =
  'inline-flex items-center justify-center gap-2 rounded-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60';

/**
 * Minimal, dependency-free class-join helper — this repo has no existing
 * clsx/classnames equivalent to reuse. Falsy values are dropped; the rest
 * are joined with a single space so caller-supplied `className` always wins
 * on cascade order (it is appended last).
 */
function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'primary',
      size = 'md',
      className,
      type = 'button',
      ...rest
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={cx(
          BASE_CLASSES,
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          className,
        )}
        {...rest}
      />
    );
  },
);

export interface IconButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * Required (not optional): an icon-only button has no visible text, so an
   * accessible name is mandatory for screen-reader users.
   */
  'aria-label': string;
  children: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      variant = 'secondary',
      size = 'md',
      className,
      type = 'button',
      ...rest
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={cx(
          BASE_CLASSES,
          VARIANT_CLASSES[variant],
          ICON_SIZE_CLASSES[size],
          className,
        )}
        {...rest}
      />
    );
  },
);
