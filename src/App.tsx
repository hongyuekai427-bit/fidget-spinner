import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import { AsmrAudioEngine } from './game/audio';
import { BEARING_FAMILIES, BEARING_UPGRADES, BEARING_UPGRADE_MAP } from './game/data/bearings';
import { BODY_FAMILIES, BODY_UPGRADES, BODY_UPGRADE_MAP } from './game/data/bodyWeights';
import { EQUIPMENT_MAP } from './game/data/equipment';
import { EVOLUTION_MAP } from './game/data/evolutions';
import { MATERIALS } from './game/data/materials';
import { PRESTIGE_UPGRADES, RESEARCH_NODES, SPIN_TECHNIQUES } from './game/data/researchAndPrestige';
import {
  applyBrakeStop,
  applyFixedRevolutionReward,
  applyManualSpin,
  canUnlockEvolution,
  canUnlockUpgrade,
  computeEffectiveStats,
  createDefaultSave,
  createInitialPhysics,
  evaluateMilestonesAndChallenges,
  formatDuration,
  formatNum,
  getEquipmentUpgradeCost,
  getEvolutionCost,
  getMaintenanceCost,
  getUpgradeCost,
  performPrestigeReset,
  stepPhysics,
} from './game/physics';
import {
  clearStoredSave,
  deserializeSave,
  readSaveFromStorage,
  writeSaveToStorage,
} from './game/save';
import { SpinnerScene3D } from './game/scene3d';
import {
  AudioSettings,
  EffectiveStats,
  GraphicsSettings,
  NavSection,
  PhysicsState,
  RendererTelemetry,
  SaveDataV1,
  SpinTechniqueId,
} from './game/types';
import { EquipmentPanel } from './components/EquipmentPanel';
import { EvolutionPanel } from './components/EvolutionPanel';
import { PrestigePanel, ResearchPanel } from './components/ResearchPrestigePanels';
import { SettingsPanel, StatsPanel } from './components/StatsSettingsPanels';
import { UpgradeLabPanel } from './components/UpgradeLabPanel';

const NAV_ITEMS: Array<{ id: NavSection; label: string }> = [
  { id: 'spinner', label: 'Spinner' },
  { id: 'bearings', label: 'Bearings' },
  { id: 'body', label: 'Weights' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'evolution', label: 'Evolution' },
  { id: 'research', label: 'Research' },
  { id: 'prestige', label: 'Prestige' },
  { id: 'stats', label: 'Stats' },
  { id: 'settings', label: 'Settings' },
];

const INITIAL_TELEMETRY: RendererTelemetry = {
  rendererName: 'Initializing WebGL...',
  isSoftwareGl: false,
  fps: 0,
  drawCalls: 0,
  triangles: 0,
  activePixelRatio: 1,
  idleSuspended: false,
  effectiveFpsCap: 0,
};

export default function App() {
  const initialLoad = useMemo(() => readSaveFromStorage(), []);
  const shouldAutostart = useMemo(
    () => typeof window !== 'undefined' && window.location.search.includes('autostart=1'),
    [],
  );

  // Core mutable simulation refs (decoupled from 60Hz React renders)
  const saveRef = useRef<SaveDataV1>(initialLoad.data);
  const statsRef = useRef<EffectiveStats>(computeEffectiveStats(initialLoad.data));
  const physicsRef = useRef<PhysicsState>(createInitialPhysics(initialLoad.data));
  const sceneRef = useRef<SpinnerScene3D | null>(null);
  const audioRef = useRef<AsmrAudioEngine | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const spinPointsThisRunRef = useRef<number>(0);
  const lastUiSyncRef = useRef<number>(0);
  const lastAutoSaveRef = useRef<number>(Date.now());
  const toastTimerRef = useRef<number | null>(null);

  // Throttled UI state
  const [phase, setPhase] = useState<'title' | 'playing'>(shouldAutostart ? 'playing' : 'title');
  const [activeNav, setActiveNav] = useState<NavSection>('spinner');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [saveSnapshot, setSaveSnapshot] = useState<SaveDataV1>(() => ({ ...initialLoad.data }));
  const [physicsSnapshot, setPhysicsSnapshot] = useState<PhysicsState>(() => ({ ...physicsRef.current }));
  const [statsSnapshot, setStatsSnapshot] = useState<EffectiveStats>(() => statsRef.current);
  const [telemetry, setTelemetry] = useState<RendererTelemetry>(INITIAL_TELEMETRY);
  const [spinStrength, setSpinStrength] = useState<number>(1.0);
  const [toast, setToast] = useState<string | null>(null);
  const [saveStatusNote, setSaveStatusNote] = useState<string | null>(
    initialLoad.status === 'recovered' || initialLoad.status === 'corrupted' ? initialLoad.message ?? null : null,
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const syncUi = useCallback((force = false) => {
    const now = performance.now();
    if (!force && now - lastUiSyncRef.current < 120) return;
    lastUiSyncRef.current = now;
    setPhysicsSnapshot({ ...physicsRef.current });
    setSaveSnapshot({
      ...saveRef.current,
      currencies: { ...saveRef.current.currencies },
      bearingUpgrades: { ...saveRef.current.bearingUpgrades },
      bodyUpgrades: { ...saveRef.current.bodyUpgrades },
      evolutions: { ...saveRef.current.evolutions },
      stats: { ...saveRef.current.stats },
    });
    setStatsSnapshot(statsRef.current);
  }, []);

  const recalcStats = useCallback(() => {
    statsRef.current = computeEffectiveStats(saveRef.current);
    sceneRef.current?.wake();
    syncUi(true);
  }, [syncUi]);

  const performSave = useCallback((manual = false) => {
    saveRef.current.bearingCondition = physicsRef.current.bearingCondition;
    saveRef.current.mechanicalCondition = physicsRef.current.mechanicalCondition;
    const ok = writeSaveToStorage(saveRef.current);
    lastAutoSaveRef.current = Date.now();
    if (manual) {
      showToast(ok ? 'Game saved locally.' : 'Unable to save (storage unavailable).');
      if (ok) setSaveStatusNote(null);
    }
  }, [showToast]);

  const triggerSpin = useCallback((strength?: number, explicitDirection?: 1 | -1) => {
    audioRef.current?.unlock();
    const s = saveRef.current;
    const effStrength = strength ?? spinStrength;
    if (!physicsRef.current.isSpinning) {
      spinPointsThisRunRef.current = 0;
    }
    applyManualSpin(physicsRef.current, statsRef.current, s.activeTechnique, effStrength, explicitDirection);
    s.stats.totalSpins += 1;
    s.stats.peakRpmEver = Math.max(s.stats.peakRpmEver, physicsRef.current.rpm);
    audioRef.current?.playSpinStart(effStrength, statsRef.current);
    sceneRef.current?.wake();
    syncUi(true);
  }, [spinStrength, syncUi]);

  const triggerStop = useCallback(() => {
    const prev = applyBrakeStop(physicsRef.current);
    if (prev > 15) {
      audioRef.current?.playSpinStop();
    }
    sceneRef.current?.wake();
    syncUi(true);
  }, [syncUi]);

  const startLab = useCallback(() => {
    audioRef.current?.unlock();
    setPhase('playing');
    document.body.dataset.state = 'playing';
    sceneRef.current?.setTitleMode(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
  }, []);

  // Mirror state machine to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  // Mount Three.js scene & Audio engine once
  useEffect(() => {
    const audio = new AsmrAudioEngine();
    audio.setSettings(saveRef.current.audio);
    audioRef.current = audio;

    if (!canvasHostRef.current) return;
    const scene = new SpinnerScene3D(
      canvasHostRef.current,
      saveRef.current.graphics,
      {
        onManualFlick: (strength, direction) => {
          triggerSpin(strength, direction);
        },
        onManualDrag: (deltaAngle) => {
          if (Math.abs(physicsRef.current.rpm) < 120) {
            physicsRef.current.angle = (physicsRef.current.angle + deltaAngle) % (Math.PI * 2000);
          }
        },
        onTelemetry: (t) => setTelemetry(t),
      },
      () => ({ physics: physicsRef.current, stats: statsRef.current }),
      (dt) => {
        const res = stepPhysics(physicsRef.current, statsRef.current, dt, saveRef.current.activeTechnique);
        const s = saveRef.current;

        if (res.earnedSpinPoints > 0) {
          s.currencies.spinPoints += res.earnedSpinPoints;
          s.stats.lifetimeSpinPoints += res.earnedSpinPoints;
          spinPointsThisRunRef.current += res.earnedSpinPoints;
        }
        if (res.earnedResearch > 0) {
          s.currencies.researchData += res.earnedResearch;
          s.stats.lifetimeResearchData += res.earnedResearch;
        }
        if (res.earnedMaterials > 0) {
          s.currencies.materials += res.earnedMaterials;
          s.stats.lifetimeMaterials += res.earnedMaterials;
        }
        if (res.revolutionsDelta > 0) {
          applyFixedRevolutionReward(s, res.revolutionsDelta);
          s.stats.totalSpinTimeSec += dt;
        }
        if (physicsRef.current.isSpinning) {
          s.stats.longestSpinSec = Math.max(s.stats.longestSpinSec, physicsRef.current.currentSpinTime);
          s.stats.peakRpmEver = Math.max(s.stats.peakRpmEver, physicsRef.current.rpm);
          if (physicsRef.current.rpm >= 1000) {
            s.stats.bestStabilityAtHighRpm = Math.max(s.stats.bestStabilityAtHighRpm, physicsRef.current.stability);
          }
        }

        if (res.justStopped && res.completedSpinDuration > 1.0) {
          s.stats.spinHistory.unshift({
            timestamp: Date.now(),
            durationSec: res.completedSpinDuration,
            peakRpm: res.completedSpinPeakRpm,
            avgStability: physicsRef.current.stability,
            quality: res.completedSpinQuality,
            earnedPoints: spinPointsThisRunRef.current,
            technique: s.activeTechnique,
          });
          if (s.stats.spinHistory.length > 40) s.stats.spinHistory.length = 40;
          spinPointsThisRunRef.current = 0;
        }

        const evalRes = evaluateMilestonesAndChallenges(s, physicsRef.current);
        if (evalRes.newlyCompletedChallenges.length > 0) {
          showToast(`Challenge complete: ${evalRes.newlyCompletedChallenges[0]}`);
          audioRef.current?.playEvolutionChord();
        } else if (evalRes.newlyClaimedMilestones.length > 0) {
          showToast(`Milestone reached: ${evalRes.newlyClaimedMilestones[0]}`);
          audioRef.current?.playUpgradeChime(4);
        }

        audioRef.current?.update(physicsRef.current, statsRef.current);

        // Auto-save every 12s
        if (Date.now() - lastAutoSaveRef.current > 12000) {
          performSave(false);
        }

        syncUi(false);
      },
    );
    scene.setTitleMode(!shouldAutostart);
    sceneRef.current = scene;

    const onBeforeUnload = () => performSave(false);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      performSave(false);
      scene.dispose();
      audio.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (phase === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          startLab();
        }
        return;
      }
      if (e.key === 's' || e.key === 'S') {
        triggerStop();
      } else if (e.key === 'm' || e.key === 'M') {
        const next: AudioSettings = { ...saveRef.current.audio, muted: !saveRef.current.audio.muted };
        saveRef.current.audio = next;
        audioRef.current?.setSettings(next);
        syncUi(true);
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((v) => !v);
      } else if (e.key === 'Escape') {
        setActiveNav('spinner');
      } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
        const tech = SPIN_TECHNIQUES[Number(e.key) - 1];
        if (tech) {
          saveRef.current.activeTechnique = tech.id;
          syncUi(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, startLab, triggerSpin, triggerStop, syncUi]);

  // Action handlers
  const handleBuyBearingUpgrade = useCallback((nodeId: string) => {
    const node = BEARING_UPGRADE_MAP[nodeId];
    if (!node) return;
    const s = saveRef.current;
    const lvl = s.bearingUpgrades[nodeId] ?? 0;
    if (node.maxLevel > 0 && lvl >= node.maxLevel) return;
    if (!canUnlockUpgrade(node, s.bearingUpgrades, s).unlocked) return;
    const cost = getUpgradeCost(node, lvl);
    if (s.currencies[node.costCurrency] < cost) return;
    s.currencies[node.costCurrency] -= cost;
    s.bearingUpgrades[nodeId] = lvl + 1;
    audioRef.current?.playUpgradeChime(node.tier);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave]);

  const handleBuyBodyUpgrade = useCallback((nodeId: string) => {
    const node = BODY_UPGRADE_MAP[nodeId];
    if (!node) return;
    const s = saveRef.current;
    const lvl = s.bodyUpgrades[nodeId] ?? 0;
    if (node.maxLevel > 0 && lvl >= node.maxLevel) return;
    if (!canUnlockUpgrade(node, s.bodyUpgrades, s).unlocked) return;
    const cost = getUpgradeCost(node, lvl);
    if (s.currencies[node.costCurrency] < cost) return;
    s.currencies[node.costCurrency] -= cost;
    s.bodyUpgrades[nodeId] = lvl + 1;
    audioRef.current?.playUpgradeChime(node.tier);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave]);

  const handleUnlockMaterial = useCallback((matId: string) => {
    const mat = MATERIALS.find((m) => m.id === matId);
    const s = saveRef.current;
    if (!mat || s.unlockedMaterials.includes(matId)) return;
    if (s.currencies[mat.costCurrency] < mat.unlockCost) return;
    s.currencies[mat.costCurrency] -= mat.unlockCost;
    s.unlockedMaterials.push(matId);
    s.selectedMaterialId = matId;
    audioRef.current?.playUpgradeChime(mat.tier);
    showToast(`Material unlocked: ${mat.name}`);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave, showToast]);

  const handleSelectMaterial = useCallback((matId: string) => {
    if (!saveRef.current.unlockedMaterials.includes(matId)) return;
    saveRef.current.selectedMaterialId = matId;
    recalcStats();
  }, [recalcStats]);

  const handleUnlockEquipment = useCallback((id: string) => {
    const item = EQUIPMENT_MAP[id];
    const s = saveRef.current;
    if (!item || s.unlockedEquipment.includes(id)) return;
    if (item.minPrestige && s.prestigeTier < item.minPrestige) return;
    if (s.currencies[item.costCurrency] < item.unlockCost) return;
    s.currencies[item.costCurrency] -= item.unlockCost;
    s.unlockedEquipment.push(id);
    s.equipped[item.slot] = id;
    audioRef.current?.playUpgradeChime(4);
    showToast(`Manufactured & equipped: ${item.name}`);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave, showToast]);

  const handleEquipItem = useCallback((id: string) => {
    const item = EQUIPMENT_MAP[id];
    if (!item || !saveRef.current.unlockedEquipment.includes(id)) return;
    saveRef.current.equipped[item.slot] = id;
    recalcStats();
  }, [recalcStats]);

  const handleUpgradeEquipment = useCallback((id: string) => {
    const item = EQUIPMENT_MAP[id];
    const s = saveRef.current;
    if (!item || !s.unlockedEquipment.includes(id)) return;
    const lvl = s.equipmentLevels[id] ?? 0;
    if (lvl >= item.maxUpgradeLevel) return;
    const cost = getEquipmentUpgradeCost(item.upgradeBaseCost, lvl);
    if (s.currencies.spinPoints < cost) return;
    s.currencies.spinPoints -= cost;
    s.equipmentLevels[id] = lvl + 1;
    audioRef.current?.playUpgradeChime(5);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave]);

  const handleEvolve = useCallback((evoId: string) => {
    const evo = EVOLUTION_MAP[evoId];
    const s = saveRef.current;
    if (!evo) return;
    const stage = s.evolutions[evoId] ?? 0;
    if (stage >= evo.stages) return;
    if (!canUnlockEvolution(evo, s).unlocked) return;
    const cost = getEvolutionCost(evo, stage);
    if (
      s.currencies.spinPoints < cost.spinPoints ||
      s.currencies.researchData < cost.researchData ||
      s.currencies.materials < cost.materials ||
      s.currencies.prestigeTokens < cost.prestigeTokens
    ) {
      return;
    }
    s.currencies.spinPoints -= cost.spinPoints;
    s.currencies.researchData -= cost.researchData;
    s.currencies.materials -= cost.materials;
    s.currencies.prestigeTokens -= cost.prestigeTokens;
    s.evolutions[evoId] = stage + 1;
    s.evolutionHistory.unshift({ id: evoId, stage: stage + 1, timestamp: Date.now() });
    audioRef.current?.playEvolutionChord();
    showToast(`Evolved ${evo.name} to Stage ${stage + 1}`);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave, showToast]);

  const handleUnlockResearch = useCallback((id: string) => {
    const node = RESEARCH_NODES.find((r) => r.id === id);
    const s = saveRef.current;
    if (!node || s.research.includes(id)) return;
    if (node.minPrestige && s.prestigeTier < node.minPrestige) return;
    if (!node.prerequisites.every((p) => s.research.includes(p))) return;
    if (s.currencies.researchData < node.cost) return;
    s.currencies.researchData -= node.cost;
    s.research.push(id);
    audioRef.current?.playUpgradeChime(6);
    showToast(`Research completed: ${node.name}`);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave, showToast]);

  const handlePrestige = useCallback(() => {
    saveRef.current = performPrestigeReset(saveRef.current);
    physicsRef.current = createInitialPhysics(saveRef.current);
    audioRef.current?.playEvolutionChord();
    showToast(`Prestige Ascension ${saveRef.current.prestigeCount} complete!`);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave, showToast]);

  const handleBuyPrestigeUpgrade = useCallback((id: string) => {
    const pu = PRESTIGE_UPGRADES.find((p) => p.id === id);
    const s = saveRef.current;
    if (!pu || s.prestigeTier < pu.minPrestigeTier) return;
    const lvl = s.prestigeUpgrades[id] ?? 0;
    if (lvl >= pu.maxLevel) return;
    const cost = Math.round(pu.baseCost * Math.pow(pu.costGrowth, lvl));
    if (s.currencies.prestigeTokens < cost) return;
    s.currencies.prestigeTokens -= cost;
    s.prestigeUpgrades[id] = lvl + 1;
    audioRef.current?.playEvolutionChord();
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave]);

  const handleMaintenance = useCallback(() => {
    const s = saveRef.current;
    const cost = getMaintenanceCost(s);
    if (s.currencies.spinPoints < cost) return;
    s.currencies.spinPoints -= cost;
    physicsRef.current.bearingCondition = 100;
    physicsRef.current.mechanicalCondition = 100;
    s.bearingCondition = 100;
    s.mechanicalCondition = 100;
    s.stats.totalMaintenanceCount += 1;
    audioRef.current?.playUpgradeChime(3);
    showToast('Bearing cleaned & re-calibrated to 100%.');
    syncUi(true);
    performSave(false);
  }, [performSave, showToast, syncUi]);

  const handleUpdateGraphics = useCallback((next: GraphicsSettings) => {
    const camChanged = next.cameraPreset !== saveRef.current.graphics.cameraPreset;
    saveRef.current.graphics = next;
    sceneRef.current?.updateGraphics(next);
    if (camChanged) {
      sceneRef.current?.setCameraPreset(next.cameraPreset);
    }
    syncUi(true);
  }, [syncUi]);

  const handleUpdateAudio = useCallback((next: AudioSettings) => {
    saveRef.current.audio = next;
    audioRef.current?.setSettings(next);
    syncUi(true);
  }, [syncUi]);

  const handleImportSave = useCallback((rawText: string) => {
    const parsed = deserializeSave(rawText);
    if (!parsed.ok) return { ok: false, message: parsed.error };
    saveRef.current = parsed.data;
    physicsRef.current = createInitialPhysics(parsed.data);
    sceneRef.current?.updateGraphics(parsed.data.graphics);
    audioRef.current?.setSettings(parsed.data.audio);
    recalcStats();
    performSave(false);
    setSaveStatusNote(null);
    return { ok: true, message: 'Save imported and verified.' };
  }, [recalcStats, performSave]);

  const handleResetSave = useCallback(() => {
    clearStoredSave();
    const fresh = createDefaultSave();
    saveRef.current = fresh;
    physicsRef.current = createInitialPhysics(fresh);
    sceneRef.current?.updateGraphics(fresh.graphics);
    audioRef.current?.setSettings(fresh.audio);
    recalcStats();
    setSaveStatusNote(null);
  }, [recalcStats]);

  const activeBearingName = EQUIPMENT_MAP[saveSnapshot.equipped.bearing ?? '']?.name ?? 'Starter Bearing';
  const activeTech = SPIN_TECHNIQUES.find((t) => t.id === saveSnapshot.activeTechnique) ?? SPIN_TECHNIQUES[1];
  const maintenanceCost = getMaintenanceCost(saveSnapshot);
  const needsService = physicsSnapshot.bearingCondition < 90 || physicsSnapshot.mechanicalCondition < 92;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0e14] select-none">
      {/* Isolated Full-Viewport 3D WebGL Canvas */}
      <div ref={canvasHostRef} className="absolute inset-0 w-full h-full" />

      {/* TITLE SCREEN OVERLAY */}
      {phase === 'title' && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10">
          <div className="max-w-lg pointer-events-auto">
            {/* Bespoke inline SVG Title Emblem */}
            <svg viewBox="0 0 380 86" className="w-72 sm:w-96 h-auto" aria-label="INFINITE SPIN">
              <circle cx="34" cy="43" r="28" fill="none" stroke="#d99b43" strokeWidth="2.5" />
              <circle cx="34" cy="43" r="17" fill="none" stroke="#8cb4d4" strokeWidth="1.5" strokeDasharray="4 4" />
              <circle cx="34" cy="43" r="5" fill="#d99b43" />
              <circle cx="34" cy="21" r="3" fill="#e4e7ec" />
              <circle cx="53" cy="54" r="3" fill="#e4e7ec" />
              <circle cx="15" cy="54" r="3" fill="#e4e7ec" />
              <text x="80" y="45" fill="#f2f4f7" fontSize="34" fontWeight="700" letterSpacing="4" fontFamily="Bahnschrift, DIN Alternate, Segoe UI, sans-serif">
                INFINITE
              </text>
              <text x="80" y="72" fill="#d99b43" fontSize="22" fontWeight="600" letterSpacing="10" fontFamily="Bahnschrift, DIN Alternate, Segoe UI, sans-serif">
                SPIN
              </text>
            </svg>
            <p className="mt-2 text-xs sm:text-sm text-slate-300 max-w-sm">
              Precision bearing laboratory, rotational physics, and procedural ASMR simulation.
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={startLab}
                className="px-6 py-2.5 text-sm font-semibold rounded bg-amber-500 text-[#0b0d11] hover:bg-amber-400 transition-colors"
              >
                Start Lab
              </button>
            </div>
          </div>

          <div className="text-xs text-slate-400 tracking-wide">
            Swipe spinner edge to spin · S Brake · M Mute · H Hide Controls
          </div>
        </div>
      )}

      {/* MAIN PLAYING HUD */}
      {phase === 'playing' && (
        <>
          {/* TOP BAR (left telemetry + right currencies & utilities) */}
          <div className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex flex-wrap items-start justify-between gap-3 p-3 sm:p-4">
            {/* Top-Left Primary Spin Readout */}
            <div className="pointer-events-auto px-3.5 py-2.5 rounded border border-white/10 bg-[#0d1016]/90 min-w-[205px]">
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono-num text-3xl sm:text-4xl font-semibold text-[#f3f5f8] leading-none" data-testid="rpm-readout">
                  {Math.round(physicsSnapshot.rpm).toLocaleString()}
                </span>
                <span className="text-[11px] font-medium text-amber-300 uppercase tracking-wider">RPM</span>
                <span className="ml-auto font-mono-num text-xs font-semibold text-sky-300">
                  {physicsSnapshot.spinQuality}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-[11px] font-mono-num text-slate-400">
                <span data-testid="duration-readout">
                  {formatDuration(physicsSnapshot.isSpinning ? physicsSnapshot.currentSpinTime : physicsSnapshot.lastSpinTime)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{physicsSnapshot.direction === 1 ? 'CCW' : physicsSnapshot.direction === -1 ? 'CW' : 'Idle'}</span>
                <span aria-hidden="true">·</span>
                <span>Stab {Math.round(physicsSnapshot.stability)}%</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-400 truncate max-w-[260px]">
                {activeBearingName} · {statsSnapshot.bodyMaterial.name}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] font-mono-num text-slate-500">
                <span>Cond {Math.round(physicsSnapshot.bearingCondition)}% · {physicsSnapshot.temperatureC.toFixed(1)}°C</span>
                {needsService && (
                  <button
                    type="button"
                    disabled={saveSnapshot.currencies.spinPoints < maintenanceCost}
                    onClick={handleMaintenance}
                    className={`ml-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-medium ${
                      saveSnapshot.currencies.spinPoints >= maintenanceCost
                        ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                        : 'text-slate-600 cursor-not-allowed'
                    }`}
                  >
                    <Wrench className="w-3 h-3" /> Service {formatNum(maintenanceCost)}
                  </button>
                )}
              </div>
            </div>

            {/* Top-Right Currency Strip & Quick Utilities */}
            <div className="pointer-events-auto flex flex-col items-end gap-2">
              <div className="flex items-center gap-3 px-3.5 py-2 rounded border border-white/10 bg-[#0d1016]/90 text-xs font-mono-num">
                <div className="text-right">
                  <div className="text-[10px] text-slate-400">SP</div>
                  <div className="text-amber-300 font-semibold" data-testid="currency-sp">{formatNum(saveSnapshot.currencies.spinPoints)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-400">RD</div>
                  <div className="text-sky-300 font-semibold">{formatNum(saveSnapshot.currencies.researchData)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-400">MAT</div>
                  <div className="text-emerald-300 font-semibold">{formatNum(saveSnapshot.currencies.materials)}</div>
                </div>
                <div className="text-right" title="Fixed 1 per completed revolution">
                  <div className="text-[10px] text-slate-400">REV</div>
                  <div className="text-violet-300 font-semibold" data-testid="currency-rev">
                    {saveSnapshot.currencies.revolutions >= 10000
                      ? formatNum(saveSnapshot.currencies.revolutions)
                      : Math.floor(saveSnapshot.currencies.revolutions).toLocaleString()}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-400">PT</div>
                  <div className="text-slate-200 font-semibold">{formatNum(saveSnapshot.currencies.prestigeTokens)}</div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleUpdateGraphics({ ...saveRef.current.graphics, powerSavingMode: !saveRef.current.graphics.powerSavingMode })}
                  aria-label="Toggle Power Saving Mode"
                  title={saveSnapshot.graphics.powerSavingMode ? 'Power Saving ON (30 FPS cap)' : 'Power Saving OFF'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-[11px] font-medium ${
                    saveSnapshot.graphics.powerSavingMode
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200'
                      : 'bg-[#0d1016]/90 border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{saveSnapshot.graphics.powerSavingMode ? 'Eco 30' : 'Eco'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateAudio({ ...saveRef.current.audio, muted: !saveRef.current.audio.muted })}
                  aria-label={saveSnapshot.audio.muted ? 'Unmute audio' : 'Mute audio'}
                  className="p-1.5 rounded border border-white/10 bg-[#0d1016]/90 text-slate-200 hover:border-white/25"
                >
                  {saveSnapshot.audio.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setDockCollapsed((v) => !v)}
                  aria-label={dockCollapsed ? 'Show controls' : 'Hide controls'}
                  className="p-1.5 rounded border border-white/10 bg-[#0d1016]/90 text-slate-200 hover:border-white/25"
                >
                  {dockCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Toast Feedback */}
          {toast && (
            <div className="pointer-events-none fixed bottom-[128px] sm:bottom-auto sm:top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded border border-amber-500/45 bg-[#12161f] text-xs font-medium text-amber-100 whitespace-nowrap max-w-[92vw] truncate">
              {toast}
            </div>
          )}

          {/* ACTIVE LAB PANEL OVERLAY (non-spinner tabs) */}
          {activeNav !== 'spinner' && (
            <div
              className="fixed inset-x-2 sm:inset-x-4 top-[134px] bottom-[126px] sm:bottom-[116px] z-30 rounded border border-white/12 bg-[#0d1017]/95 overflow-hidden flex flex-col max-w-6xl mx-auto"
              role="region"
              aria-label={`${activeNav} panel`}
            >
              {activeNav === 'bearings' && (
                <UpgradeLabPanel
                  mode="bearings"
                  families={BEARING_FAMILIES}
                  nodes={BEARING_UPGRADES}
                  save={saveSnapshot}
                  onBuyUpgrade={handleBuyBearingUpgrade}
                />
              )}
              {activeNav === 'body' && (
                <UpgradeLabPanel
                  mode="body"
                  families={BODY_FAMILIES}
                  nodes={BODY_UPGRADES}
                  save={saveSnapshot}
                  onBuyUpgrade={handleBuyBodyUpgrade}
                  onUnlockMaterial={handleUnlockMaterial}
                  onSelectMaterial={handleSelectMaterial}
                />
              )}
              {activeNav === 'equipment' && (
                <EquipmentPanel
                  save={saveSnapshot}
                  onUnlockEquipment={handleUnlockEquipment}
                  onEquipItem={handleEquipItem}
                  onUpgradeEquipment={handleUpgradeEquipment}
                />
              )}
              {activeNav === 'evolution' && (
                <EvolutionPanel save={saveSnapshot} onEvolve={handleEvolve} />
              )}
              {activeNav === 'research' && (
                <ResearchPanel save={saveSnapshot} onUnlockResearch={handleUnlockResearch} />
              )}
              {activeNav === 'prestige' && (
                <PrestigePanel
                  save={saveSnapshot}
                  onPrestige={handlePrestige}
                  onBuyPrestigeUpgrade={handleBuyPrestigeUpgrade}
                />
              )}
              {activeNav === 'stats' && (
                <StatsPanel save={saveSnapshot} physics={physicsSnapshot} stats={statsSnapshot} />
              )}
              {activeNav === 'settings' && (
                <SettingsPanel
                  save={saveSnapshot}
                  telemetry={telemetry}
                  saveStatusNote={saveStatusNote}
                  onUpdateGraphics={handleUpdateGraphics}
                  onUpdateAudio={handleUpdateAudio}
                  onManualSave={() => performSave(true)}
                  onImportSave={handleImportSave}
                  onResetSave={handleResetSave}
                />
              )}
            </div>
          )}

          {/* UNIFIED COLLAPSIBLE BOTTOM DOCK */}
          <div
            className={`fixed bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-16px)] max-w-5xl rounded border border-white/12 bg-[#0d1016]/94 transition-transform duration-200 ${
              dockCollapsed ? 'translate-y-[120%]' : 'translate-y-0'
            }`}
          >
            {/* Primary spin action row */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-white/8">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerSpin()}
                  className="px-4 py-1.5 text-xs font-semibold rounded bg-amber-500 text-[#0b0d11] hover:bg-amber-400 whitespace-nowrap shrink-0"
                >
                  Spin
                </button>
                <button
                  type="button"
                  onClick={triggerStop}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-white/15 bg-white/6 text-slate-200 hover:bg-white/12 whitespace-nowrap shrink-0"
                >
                  Stop
                </button>
                <select
                  value={saveSnapshot.activeTechnique}
                  onChange={(e) => {
                    saveRef.current.activeTechnique = e.target.value as SpinTechniqueId;
                    syncUi(true);
                  }}
                  aria-label="Spin technique"
                  className="px-2 py-1.5 text-xs rounded bg-[#141821] border border-white/12 text-slate-200"
                >
                  {SPIN_TECHNIQUES.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{t.keyHint}] {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3 text-xs">
                <label className="hidden sm:flex items-center gap-2">
                  <span className="text-slate-400 whitespace-nowrap">Force</span>
                  <input
                    type="range"
                    min={0.4}
                    max={1.6}
                    step={0.05}
                    value={spinStrength}
                    onChange={(e) => setSpinStrength(Number(e.target.value))}
                    aria-label="Spin launch force"
                    className="w-24 lab-slider"
                  />
                  <span className="font-mono-num text-slate-300 w-9">{Math.round(spinStrength * 100)}%</span>
                </label>
                <span className="hidden md:inline text-[11px] text-slate-500 truncate max-w-[190px]" title={activeTech.description}>
                  {telemetry.idleSuspended ? 'Idle' : `${telemetry.fps} FPS`} · {saveSnapshot.graphics.powerSavingMode ? 'Eco 30' : saveSnapshot.graphics.preset}
                </span>
              </div>
            </div>

            {/* Navigation row across all 9 laboratory sections */}
            <nav className="flex items-center gap-1 px-2 py-1.5 overflow-x-auto lab-scroll" aria-label="Laboratory sections">
              {NAV_ITEMS.map((item) => {
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveNav(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-500/45'
                        : 'text-slate-300 hover:bg-white/6 border border-transparent'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </>
      )}
    </div>
  );
}
