import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { RenderOptions, RenderResult } from '@testing-library/react';
import { setViewport } from './matchMedia';

/**
 * Test helper for components that branch on a responsive breakpoint (a
 * `useMediaQuery`/`useBreakpoint` hook, or a direct `window.matchMedia(...)`
 * call). Not yet consumed by any component in this work unit (11C-R0) — the
 * shell/inventory/forms responsiveness units (11C-R1..R3) add the hooks this
 * unblocks.
 *
 * Built on the `window.matchMedia` shim installed by `vitest.setup.ts`
 * (`./matchMedia.ts`), which only understands simple
 * `(min-width: Npx)` / `(max-width: Npx)` queries.
 */
export { setViewport };

/**
 * Sets the simulated viewport width and renders `ui`, so any
 * `matchMedia`-driven branching in the component evaluates against that
 * width from the very first render.
 *
 * @example
 * renderAtWidth(<ResponsiveNav />, 375); // phone
 * expect(screen.getByRole('button', { name: /menu/i })).toBeInTheDocument();
 *
 * @example
 * renderAtWidth(<ResponsiveNav />, 1024); // desktop
 * expect(screen.queryByRole('button', { name: /menu/i })).not.toBeInTheDocument();
 */
export function renderAtWidth(
  ui: ReactElement,
  widthPx: number,
  options?: RenderOptions,
): RenderResult {
  setViewport(widthPx);
  return render(ui, options);
}
