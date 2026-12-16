export const MAX_BOUND_PARAMS = 100;

/**
 * 将条目切分为多组,使每组的绑定参数总数 <= MAX_BOUND_PARAMS。
 * paramsPerItem:单条记录写操作占用的绑定参数个数(如 UPDATE links SET position=?,group_id=? WHERE id=? -> 3)。
 */
export function chunkByParamLimit<T>(
  items: T[],
  paramsPerItem: number,
  limit = MAX_BOUND_PARAMS
): T[][] {
  const perChunk = Math.max(1, Math.floor(limit / paramsPerItem));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += perChunk) {
    chunks.push(items.slice(i, i + perChunk));
  }
  return chunks;
}
