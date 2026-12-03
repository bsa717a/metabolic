import { BadgeStatus } from '@prisma/client';
import { BADGE_DEFINITIONS, type BadgeDef } from './definitions.js';

export type ExistingBadge = {
  badgeId: string;
  status: BadgeStatus;
  progress: number;
  earnedAt: Date | null;
};

export type PlannedBadgeWrite = {
  badgeId: string;
  badgeName: string;
  badgeDescription: string;
  status: BadgeStatus;
  progress: number;
  /** Set only when the badge is newly earned. Omitted updates leave earnedAt alone. */
  earnedAt: Date | null;
  celebrate: boolean;
};

/**
 * Decide which badge rows need a write. Already-correct rows are skipped so a
 * repeat evaluation does not upsert all 24 badges again.
 */
export function planBadgeWrites(
  metrics: Record<string, number>,
  existing: ExistingBadge[],
  now: Date,
  badges: readonly BadgeDef[] = BADGE_DEFINITIONS
): PlannedBadgeWrite[] {
  const byId = new Map(existing.map((row) => [row.badgeId, row]));
  const writes: PlannedBadgeWrite[] = [];

  for (const badge of badges) {
    const value = metrics[badge.requirementType] ?? 0;
    const row = byId.get(badge.id);
    if (value >= badge.requirementThreshold) {
      if (row?.status === BadgeStatus.EARNED) continue;
      writes.push({
        badgeId: badge.id,
        badgeName: badge.name,
        badgeDescription: badge.description,
        status: BadgeStatus.EARNED,
        progress: badge.requirementThreshold,
        earnedAt: row?.earnedAt ?? now,
        celebrate: true
      });
      continue;
    }

    const progress = Math.min(value, badge.requirementThreshold);
    const status = progress > 0 ? BadgeStatus.IN_PROGRESS : BadgeStatus.LOCKED;
    if (row && row.status === status && row.progress === progress) continue;
    writes.push({
      badgeId: badge.id,
      badgeName: badge.name,
      badgeDescription: badge.description,
      status,
      progress,
      earnedAt: null,
      celebrate: false
    });
  }

  return writes;
}
