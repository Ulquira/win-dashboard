export function* chunked<T>(values: readonly T[], maxSize: number): Generator<T[]> {
  if (!Number.isInteger(maxSize) || maxSize < 1) {
    throw new Error('Batch size must be a positive integer.');
  }

  for (let offset = 0; offset < values.length; offset += maxSize) {
    yield values.slice(offset, offset + maxSize);
  }
}
