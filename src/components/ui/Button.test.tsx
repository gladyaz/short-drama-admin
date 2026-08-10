import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button, IconButton } from './Button';

describe('Button', () => {
  it('renders its children', () => {
    render(<Button>Save</Button>);

    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('defaults to the primary variant and md size classes', () => {
    render(<Button>Save</Button>);

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.className).toContain('bg-primary');
    expect(button.className).toContain('hover:bg-primary-hover');
    expect(button.className).toContain('min-h-11');
  });

  it('applies the secondary variant classes', () => {
    render(<Button variant="secondary">Cancel</Button>);

    const button = screen.getByRole('button', { name: 'Cancel' });
    expect(button.className).toContain('border-border');
    expect(button.className).not.toContain('bg-primary');
  });

  it('applies the danger variant classes', () => {
    render(<Button variant="danger">Delete</Button>);

    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button.className).toContain('bg-brand-red');
  });

  it('enforces the minimum 44px touch target on both md and sm sizes', () => {
    render(
      <>
        <Button size="md">Medium</Button>
        <Button size="sm">Small</Button>
      </>,
    );

    expect(screen.getByRole('button', { name: 'Medium' }).className).toMatch(
      /min-h-11/,
    );
    expect(screen.getByRole('button', { name: 'Small' }).className).toMatch(
      /min-h-11/,
    );
  });

  it('reduces sm padding/font relative to md without shrinking the touch target', () => {
    render(
      <>
        <Button size="md">Medium</Button>
        <Button size="sm">Small</Button>
      </>,
    );

    const medium = screen.getByRole('button', { name: 'Medium' });
    const small = screen.getByRole('button', { name: 'Small' });
    expect(medium.className).toContain('px-4');
    expect(medium.className).toContain('text-sm');
    expect(small.className).toContain('px-3');
    expect(small.className).toContain('text-xs');
  });

  it('forwards onClick', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('respects disabled: the click handler does not fire and the disabled attribute is set', () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} disabled>
        Save
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toBeDisabled();

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('merges a caller-supplied className with the variant/size classes', () => {
    render(<Button className="self-start">Save</Button>);

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.className).toContain('self-start');
    expect(button.className).toContain('bg-primary');
  });

  it('defaults to type="button" (does not implicitly submit a form)', () => {
    render(<Button>Save</Button>);

    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute(
      'type',
      'button',
    );
  });

  it('forwards a ref to the underlying <button> element', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Save</Button>);

    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });
});

describe('IconButton', () => {
  it('sets its accessible name from aria-label rather than visible text', () => {
    render(
      <IconButton aria-label="Toggle navigation menu">
        <svg aria-hidden="true" />
      </IconButton>,
    );

    expect(
      screen.getByRole('button', { name: 'Toggle navigation menu' }),
    ).toBeInTheDocument();
  });

  it('enforces a 44x44px minimum touch target on both md and sm sizes', () => {
    render(
      <>
        <IconButton aria-label="Menu" size="md">
          <svg aria-hidden="true" />
        </IconButton>
        <IconButton aria-label="Close" size="sm">
          <svg aria-hidden="true" />
        </IconButton>
      </>,
    );

    const menu = screen.getByRole('button', { name: 'Menu' });
    const close = screen.getByRole('button', { name: 'Close' });
    expect(menu.className).toContain('min-h-11');
    expect(menu.className).toContain('min-w-11');
    expect(close.className).toContain('min-h-11');
    expect(close.className).toContain('min-w-11');
  });

  it('defaults to the secondary variant', () => {
    render(
      <IconButton aria-label="Menu">
        <svg aria-hidden="true" />
      </IconButton>,
    );

    expect(screen.getByRole('button', { name: 'Menu' }).className).toContain(
      'border-border',
    );
  });

  it('forwards onClick', () => {
    const onClick = vi.fn();
    render(
      <IconButton aria-label="Menu" onClick={onClick}>
        <svg aria-hidden="true" />
      </IconButton>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
