import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Run axe-core against rendered DOM. Color contrast is checked by design review instead, because
 * jsdom does not compute styles; the token palette in styles.css was chosen for WCAG AA.
 */
export async function expectNoA11yViolations(root: Element): Promise<void> {
  const result = await axe.run(root, {
    rules: {
      'color-contrast': { enabled: false },
      // Component fixtures render outside the app's landmarks.
      region: { enabled: false },
    },
  });
  const summary = result.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`);
  expect(summary).toEqual([]);
}
