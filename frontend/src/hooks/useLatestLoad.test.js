import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLatestLoad } from './useLatestLoad';

describe('useLatestLoad', () => {
  it('only the most recent load is current', () => {
    const { result, rerender } = renderHook(() => useLatestLoad());
    const first = result.current();
    expect(first()).toBe(true);
    rerender();
    const second = result.current();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });
});
