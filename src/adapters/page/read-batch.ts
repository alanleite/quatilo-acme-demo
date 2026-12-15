export async function readBatch<T, R>(
  items: readonly T[],
  read: (item: T) => Promise<R>,
  current: () => boolean,
): Promise<readonly R[]> {
  const results: R[] = [];
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, items.length) }, async () => {
      while (current() && index < items.length) {
        const at = index++;
        results[at] = await read(items[at]);
      }
    }),
  );
  return results;
}
