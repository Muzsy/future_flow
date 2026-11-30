import { describe, expect, it } from 'vitest';
import { discoveryFailure } from '../apps/web/lib/discovery';

describe('Discover page failure handling', () => {
  it('shows the way in to signed-out visitors instead of an error', () => {
    expect(discoveryFailure(401)).toBe('signed-out');
    expect(discoveryFailure(404)).toBe('closed');
    for (const status of [403, 429, 500, 503])
      expect(discoveryFailure(status)).toBe('error');
  });
});
