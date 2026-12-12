import { describe, expect, it } from 'vitest';
import { packageName } from '../src/index';

describe('@pinmapr/cli', () => {
  it('exports its name', () => {
    expect(packageName).toBe('@pinmapr/cli');
  });
});
