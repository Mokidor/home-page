export const POSITION_STEP = 1024;
export const REBALANCE_THRESHOLD = 2; // 差值 < 2 触发重排

/** 新建记录:同一父容器内追加到末尾 */
export function nextPosition(existingPositions: number[]): number {
  if (existingPositions.length === 0) return POSITION_STEP;
  return Math.max(...existingPositions) + POSITION_STEP;
}

/**
 * 同父容器内拖放到 [before, after] 之间。
 * 仅适用于「同一父级」的移动;跨父级移动走 crossParentMove()。
 */
export function computeDropPosition(
  before: number | null, // null 表示落在最前
  after: number | null // null 表示落在最后
): { position: number; needsRebalance: boolean } {
  if (before === null && after === null) {
    return { position: POSITION_STEP, needsRebalance: false };
  }
  if (before === null) {
    return {
      position: after! - POSITION_STEP,
      needsRebalance: after! - POSITION_STEP < 1,
    };
  }
  if (after === null) {
    return { position: before + POSITION_STEP, needsRebalance: false };
  }

  const gap = after - before;
  if (gap < REBALANCE_THRESHOLD) {
    return { position: before + gap / 2, needsRebalance: true }; // 调用方需整段重排后重新落位
  }
  return { position: Math.floor((before + after) / 2), needsRebalance: false };
}

/** 重排:保持相对顺序,重新分配 1024 步长 */
export function rebalance(
  orderedIds: number[]
): Array<{ id: number; position: number }> {
  return orderedIds.map((id, i) => ({
    id,
    position: (i + 1) * POSITION_STEP,
  }));
}

/**
 * 跨父级移动:独立路径,不复用同父级中值规则——
 * 目标父级下的位置计算与 computeDropPosition 相同,但同时必须更新外键字段(group_id / page_id)。
 */
export function crossParentMove(
  targetSiblingPositions: number[],
  dropIndex: number
): { position: number; needsRebalance: boolean } {
  const before =
    dropIndex > 0 ? (targetSiblingPositions[dropIndex - 1] ?? null) : null;
  const after =
    dropIndex < targetSiblingPositions.length
      ? (targetSiblingPositions[dropIndex] ?? null)
      : null;
  return computeDropPosition(before, after);
}
