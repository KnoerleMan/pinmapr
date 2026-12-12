import { describe, expect, it } from 'vitest';
import { packageName } from '../src/index';

describe('@pinmapr/reports', () => {
  it('exports its name', () => {
    expect(packageName).toBe('@pinmapr/reports');
  });
});
