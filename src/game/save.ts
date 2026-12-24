import { createDefaultSave } from './physics';
import { SaveDataV1, SavedEnvelope } from './types';

export const SAVE_STORAGE_KEY = 'infinite_spin_save_v1';
export const SAVE_BACKUP_KEY = 'infinite_spin_save_backup_v1';

/**
 * Deterministic lightweight FNV-1a checksum to detect corruption or tampering.
 */
export function computeChecksum(jsonStr: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < jsonStr.length; i++) {
    hash ^= jsonStr.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function validateSavePayload(raw: unknown): SaveDataV1 | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<SaveDataV1>;
  if (candidate.version !== 1) return null;
  if (!candidate.currencies || typeof candidate.currencies !== 'object') return null;

  const base = createDefaultSave();
  const c = candidate.currencies as unknown as Record<string, unknown>;
  const safeNum = (v: unknown, fallback = 0) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;

  return {
    version: 1,
    savedAt: safeNum(candidate.savedAt, Date.now()),
    currencies: {
      spinPoints: safeNum(c.spinPoints, 0),
      researchData: safeNum(c.researchData, 0),
      materials: safeNum(c.materials, 0),
      revolutions: safeNum(
        c.revolutions,
        Math.floor(safeNum(candidate.stats?.totalRevolutions, 0)),
      ),
      prestigeTokens: safeNum(c.prestigeTokens, 0),
    },
    bearingUpgrades: isPlainObject(candidate.bearingUpgrades) ? (candidate.bearingUpgrades as Record<string, number>) : {},
    bodyUpgrades: isPlainObject(candidate.bodyUpgrades) ? (candidate.bodyUpgrades as Record<string, number>) : {},
    unlockedTierIds: (() => {
      const set = new Set<string>(
        Array.isArray(candidate.unlockedTierIds)
          ? candidate.unlockedTierIds.filter((x) => typeof x === 'string')
          : [],
      );
      if (isPlainObject(candidate.bearingUpgrades)) {
        for (const [id, lvl] of Object.entries(candidate.bearingUpgrades)) {
          if (typeof lvl === 'number' && lvl > 0) set.add(id);
        }
      }
      if (isPlainObject(candidate.bodyUpgrades)) {
        for (const [id, lvl] of Object.entries(candidate.bodyUpgrades)) {
          if (typeof lvl === 'number' && lvl > 0) set.add(id);
        }
      }
      return Array.from(set);
    })(),
    calibrationLevels: isPlainObject(candidate.calibrationLevels)
      ? (candidate.calibrationLevels as Record<string, number>)
      : {},
    unlockedTunings: Array.isArray(candidate.unlockedTunings) && candidate.unlockedTunings.length > 0
      ? Array.from(new Set(['tune_balanced', ...candidate.unlockedTunings.filter((x) => typeof x === 'string')]))
      : ['tune_balanced'],
    activeTuningId: typeof candidate.activeTuningId === 'string' && candidate.activeTuningId.length > 0
      ? candidate.activeTuningId
      : 'tune_balanced',
    unlockedMaterials: Array.isArray(candidate.unlockedMaterials) && candidate.unlockedMaterials.length > 0
      ? candidate.unlockedMaterials.filter((x) => typeof x === 'string')
      : base.unlockedMaterials,
    selectedMaterialId: typeof candidate.selectedMaterialId === 'string'
      ? candidate.selectedMaterialId
      : base.selectedMaterialId,
    unlockedEquipment: Array.isArray(candidate.unlockedEquipment) && candidate.unlockedEquipment.length > 0
      ? candidate.unlockedEquipment.filter((x) => typeof x === 'string')
      : base.unlockedEquipment,
    equipmentLevels: isPlainObject(candidate.equipmentLevels) ? (candidate.equipmentLevels as Record<string, number>) : {},
    equipped: isPlainObject(candidate.equipped) ? { ...base.equipped, ...candidate.equipped } : base.equipped,
    evolutions: isPlainObject(candidate.evolutions) ? (candidate.evolutions as Record<string, number>) : {},
    evolutionHistory: Array.isArray(candidate.evolutionHistory) ? candidate.evolutionHistory.slice(0, 120) : [],
    research: Array.isArray(candidate.research) ? candidate.research.filter((x) => typeof x === 'string') : [],
    prestigeCount: safeNum(candidate.prestigeCount, 0),
    prestigeTier: safeNum(candidate.prestigeTier, 0),
    prestigeUpgrades: isPlainObject(candidate.prestigeUpgrades) ? (candidate.prestigeUpgrades as Record<string, number>) : {},
    completedChallenges: Array.isArray(candidate.completedChallenges) ? candidate.completedChallenges.filter((x) => typeof x === 'string') : [],
    claimedMilestones: Array.isArray(candidate.claimedMilestones) ? candidate.claimedMilestones.filter((x) => typeof x === 'string') : [],
    bearingCondition: Math.min(100, Math.max(12, safeNum(candidate.bearingCondition, 82))),
    mechanicalCondition: Math.min(100, Math.max(20, safeNum(candidate.mechanicalCondition, 88))),
    stats: isPlainObject(candidate.stats)
      ? {
          totalSpins: safeNum(candidate.stats.totalSpins, 0),
          totalRevolutions: safeNum(candidate.stats.totalRevolutions, 0),
          fractionalRevolutions:
            typeof candidate.stats.fractionalRevolutions === 'number' && Number.isFinite(candidate.stats.fractionalRevolutions)
              ? Math.max(-0.999999, Math.min(0.999999, candidate.stats.fractionalRevolutions))
              : 0,
          totalSpinTimeSec: safeNum(candidate.stats.totalSpinTimeSec, 0),
          longestSpinSec: safeNum(candidate.stats.longestSpinSec, 0),
          peakRpmEver: safeNum(candidate.stats.peakRpmEver, 0),
          lifetimeSpinPoints: safeNum(candidate.stats.lifetimeSpinPoints, 0),
          lifetimeResearchData: safeNum(candidate.stats.lifetimeResearchData, 0),
          lifetimeMaterials: safeNum(candidate.stats.lifetimeMaterials, 0),
          bestStabilityAtHighRpm: safeNum(candidate.stats.bestStabilityAtHighRpm, 0),
          totalMaintenanceCount: safeNum(candidate.stats.totalMaintenanceCount, 0),
          spinHistory: Array.isArray(candidate.stats.spinHistory) ? candidate.stats.spinHistory.slice(0, 40) : [],
        }
      : base.stats,
    audio: isPlainObject(candidate.audio) ? { ...base.audio, ...candidate.audio } : base.audio,
    graphics: isPlainObject(candidate.graphics)
      ? {
          ...base.graphics,
          ...candidate.graphics,
          modelQuality:
            candidate.graphics.modelQuality === 'realistic' ||
            candidate.graphics.modelQuality === 'standard' ||
            candidate.graphics.modelQuality === 'lowpoly'
              ? candidate.graphics.modelQuality
              : base.graphics.modelQuality,
          bloomEnabled: typeof candidate.graphics.bloomEnabled === 'boolean'
            ? candidate.graphics.bloomEnabled
            : base.graphics.bloomEnabled,
        }
      : base.graphics,
    activeTechnique: typeof candidate.activeTechnique === 'string' ? candidate.activeTechnique : base.activeTechnique,
    language:
      candidate.language === 'en' || candidate.language === 'zh-CN' || candidate.language === 'zh-TW'
        ? candidate.language
        : base.language,
    tutorialCompleted: typeof candidate.tutorialCompleted === 'boolean'
      ? candidate.tutorialCompleted
      : base.tutorialCompleted,
  };
}

function isPlainObject(v: unknown): v is Record<string, any> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function serializeSave(save: SaveDataV1): string {
  const stamped: SaveDataV1 = { ...save, savedAt: Date.now() };
  const payloadStr = JSON.stringify(stamped);
  const envelope: SavedEnvelope = {
    magic: 'INFINITE_SPIN_SAVE',
    version: 1,
    checksum: computeChecksum(payloadStr),
    payload: stamped,
  };
  return JSON.stringify(envelope);
}

export function deserializeSave(rawText: string): { ok: true; data: SaveDataV1 } | { ok: false; error: string } {
  if (!rawText || typeof rawText !== 'string') {
    return { ok: false, error: 'Save data is empty.' };
  }
  const trimmed = rawText.trim();
  let jsonText = trimmed;
  // Support raw JSON or Base64 wrapped exports
  if (!trimmed.startsWith('{')) {
    try {
      jsonText = atob(trimmed);
    } catch {
      return { ok: false, error: 'Unrecognized save format (expected JSON or Base64 string).' };
    }
  }
  try {
    const parsed = JSON.parse(jsonText);
    if (parsed && parsed.magic === 'INFINITE_SPIN_SAVE' && parsed.payload) {
      const expected = computeChecksum(JSON.stringify(parsed.payload));
      if (parsed.checksum !== expected) {
        return { ok: false, error: 'Save checksum mismatch — data may be corrupted or edited.' };
      }
      const validated = validateSavePayload(parsed.payload);
      if (!validated) return { ok: false, error: 'Save payload structure is invalid.' };
      return { ok: true, data: validated };
    }
    // Allow legacy plain payload JSON if structurally valid
    const validated = validateSavePayload(parsed);
    if (!validated) return { ok: false, error: 'JSON does not contain a valid INFINITE SPIN save.' };
    return { ok: true, data: validated };
  } catch {
    return { ok: false, error: 'Could not parse save JSON.' };
  }
}

export function writeSaveToStorage(save: SaveDataV1): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const serialized = serializeSave(save);
    // Keep last known good save as backup before writing new one
    const prev = localStorage.getItem(SAVE_STORAGE_KEY);
    if (prev && deserializeSave(prev).ok) {
      localStorage.setItem(SAVE_BACKUP_KEY, prev);
    }
    localStorage.setItem(SAVE_STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function readSaveFromStorage(): { data: SaveDataV1; status: 'ok' | 'fresh' | 'recovered' | 'corrupted'; message?: string } {
  try {
    if (typeof localStorage === 'undefined') {
      return { data: createDefaultSave(), status: 'fresh' };
    }
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return { data: createDefaultSave(), status: 'fresh' };

    const primary = deserializeSave(raw);
    if (primary.ok) {
      return { data: primary.data, status: 'ok' };
    }

    // Never silently overwrite corrupted data: try backup first
    const backupRaw = localStorage.getItem(SAVE_BACKUP_KEY);
    if (backupRaw) {
      const backup = deserializeSave(backupRaw);
      if (backup.ok) {
        return {
          data: backup.data,
          status: 'recovered',
          message: 'Primary save was unreadable; restored previous verified backup.',
        };
      }
    }
    return {
      data: createDefaultSave(),
      status: 'corrupted',
      message: 'Stored save was corrupted. Original entry preserved until manual reset or overwrite.',
    };
  } catch {
    return { data: createDefaultSave(), status: 'fresh' };
  }
}

export function exportSaveBase64(save: SaveDataV1): string {
  const json = serializeSave(save);
  return btoa(json);
}

export function clearStoredSave(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(SAVE_STORAGE_KEY);
    localStorage.removeItem(SAVE_BACKUP_KEY);
  } catch {
    // ignore storage restriction errors
  }
}
