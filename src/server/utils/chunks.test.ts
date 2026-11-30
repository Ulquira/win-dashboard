import { describe, expect, it } from 'vitest';
import { chunked } from './chunks';

describe('chunked', () => {
  it('covers every item once and respects the maximum batch size', () => {
    const items = Array.from({ length: 2501 }, (_, index) => index);
    const batches = [...chunked(items, 1000)];

    expect(batches.map((batch) => batch.length)).toEqual([1000, 1000, 501]);
    expect(batches.flat()).toEqual(items);
  });

  it('rejects invalid batch sizes', () => {
    expect(() => [...chunked([1, 2], 0)]).toThrow('Batch size must be a positive integer.');
  });
});
