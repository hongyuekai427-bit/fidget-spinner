import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Film,
  Globe,
  Unlock,
  Volume2,
  VolumeX,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import { AsmrAudioEngine } from './game/audio';
import {
  CutsceneTargetPart,
  PrestigeCutsceneInfo,
  resolveCutscenePartFromBearingFamily,
  resolveCutscenePartFromBodyFamily,
  resolveCutscenePartFromEquipmentSlot,
  resolveCutscenePartFromEvolutionCategory,
} from './game/cutscene';
import { BEARING_FAMILIES, BEARING_UPGRADES, BEARING_UPGRADE_MAP } from './game/data/bearings';
import { BODY_FAMILIES, BODY_UPGRADES, BODY_UPGRADE_MAP } from './game/data/bodyWeights';
import {
  CALIBRATION_MAP,
  EXPERIMENTAL_TUNING_MAP,
  getCalibrationCostRev,
  getEquipmentManufacturingReqs,
  getMaterialManufacturingReqs,
  getTierUnlockRevCost,
} from './game/data/engineering';
import { EQUIPMENT_MAP } from './game/data/equipment';
import { EVOLUTION_MAP } from './game/data/evolutions';
import { MATERIALS } from './game/data/materials';
import { PRESTIGE_UPGRADES, RESEARCH_NODES, SPIN_TECHNIQUES } from './game/data/researchAndPrestige';
import {
  applyAirJetBoost,
  applyBearingCleanCompletion,
  applyBrakeStop,
  applyFixedRevolutionReward,
  applyManualSpin,
  buyAllEquipmentHighestTierFirst,
  buyAllEvolutionsHighestTierFirst,
  buyAllMaterialsHighestTierFirst,
  buyAllNodesHighestTierFirst,
  canUnlockEvolution,
  canUnlockUpgrade,
  computeEffectiveStats,
  computePrestigeReward,
  computeThermalFrictionStats,
  createDefaultSave,
  createInitialPhysics,
  equipBestLoadout,
  evaluateMilestonesAndChallenges,
  formatDuration,
  formatNum,
  getEquipmentUpgradeCost,
  getEvolutionCost,
  getMaintenanceCost,
  getNextPrestigeTier,
  getThermalStatus,
  getUpgradeCost,
  isTierNodeUnlocked,
  performPrestigeReset,
  previewBulkCounts,
  previewEquipBestCount,
  previewUnlockCategoryTiers,
  stepPhysics,
  unlockCategoryContent,
} from './game/physics';
import {
  clearStoredSave,
  deserializeSave,
  readSaveFromStorage,
  writeSaveToStorage,
} from './game/save';
import { SpinnerScene3D } from './game/scene3d';
import {
  getTechniqueName,
  getTranslations,
  LANGUAGE_OPTIONS,
} from './game/i18n';
import {
  AudioSettings,
  EffectiveStats,
  GraphicsSettings,
  LanguageCode,
  NavSection,
  PhysicsState,
  RendererTelemetry,
  SaveDataV1,
  SpinTechniqueId,
} from './game/types';
import { CleanBearingModal } from './components/CleanBearingModal';
import { ThermalFrictionChart, ThermalSamplePoint } from './components/ThermalFrictionChart';
import { TutorialOverlay } from './components/TutorialOverlay';
import { EngineeringPanel } from './components/EngineeringPanel';
import { EquipmentPanel } from './components/EquipmentPanel';
import { EvolutionPanel } from './components/EvolutionPanel';
import { PrestigePanel, ResearchPanel } from './components/ResearchPrestigePanels';
import { SettingsPanel, StatsPanel } from './components/StatsSettingsPanels';
import { UpgradeLabPanel } from './components/UpgradeLabPanel';

type UpgradeSubTab = 'bearings' | 'body' | 'equipment' | 'evolution' | 'engineering';

const UPGRADE_SUB_TABS: Array<{ id: UpgradeSubTab; label: string }> = [
  { id: 'bearings', label: 'Bearings' },
  { id: 'body', label: 'Body & Weights' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'evolution', label: 'Evolution' },
  { id: 'engineering', label: 'Engineering' },
];

const NAV_ITEMS: Array<{ id: NavSection; label: string }> = [
  { id: 'spinner', label: 'Spinner' },
  { id: 'upgrades', label: 'Upgrades' },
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
  const [upgradeTab, setUpgradeTab] = useState<UpgradeSubTab>('bearings');
  const [cutsceneActive, setCutsceneActive] = useState(false);
  const [prestigeOverlay, setPrestigeOverlay] = useState<{
    active: boolean;
    flashOpacity: number;
    titleOpacity: number;
    info: PrestigeCutsceneInfo | null;
  }>({ active: false, flashOpacity: 0, titleOpacity: 0, info: null });
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [airJetActive, setAirJetActive] = useState(false);
  const [cleanModalOpen, setCleanModalOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialStep, setTutorialStep] = useState(0);
  const airJetHeldRef = useRef(false);
  const cleanModalOpenRef = useRef(false);
  const tutorialOpenRef = useRef(false);
  const thermalHistoryRef = useRef<ThermalSamplePoint[]>([{ tempC: 24.0, frictionPct: 0 }]);
  const lastThermalSampleRef = useRef(0);
  const [thermalSamples, setThermalSamples] = useState<ThermalSamplePoint[]>([{ tempC: 24.0, frictionPct: 0 }]);
  const [saveSnapshot, setSaveSnapshot] = useState<SaveDataV1>(() => ({ ...initialLoad.data }));
  const [physicsSnapshot, setPhysicsSnapshot] = useState<PhysicsState>(() => ({ ...physicsRef.current }));
  const [statsSnapshot, setStatsSnapshot] = useState<EffectiveStats>(() => statsRef.current);
  const [telemetry, setTelemetry] = useState<RendererTelemetry>(INITIAL_TELEMETRY);
  const [spinStrength, setSpinStrength] = useState<number>(1.0);
  const [toast, setToast] = useState<string | null>(null);
  const [saveStatusNote, setSaveStatusNote] = useState<string | null>(
    initialLoad.status === 'recovered' || initialLoad.status === 'corrupted' ? initialLoad.message ?? null : null,
  );

  useEffect(() => {
    cleanModalOpenRef.current = cleanModalOpen;
    if (cleanModalOpen) {
      airJetHeldRef.current = false;
      setAirJetActive(false);
      sceneRef.current?.setAirJetActive(false);
    }
  }, [cleanModalOpen]);

  useEffect(() => {
    tutorialOpenRef.current = tutorialOpen;
    if (tutorialOpen) {
      airJetHeldRef.current = false;
      setAirJetActive(false);
      sceneRef.current?.setAirJetActive(false);
    }
  }, [tutorialOpen]);

  useEffect(() => {
    const opt = LANGUAGE_OPTIONS.find((o) => o.code === saveSnapshot.language);
    document.documentElement.lang = opt?.htmlLang ?? 'en';
  }, [saveSnapshot.language]);

  const setAirJetHeld = useCallback((held: boolean) => {
    if (held && (cleanModalOpenRef.current || sceneRef.current?.isCutsceneActive())) return;
    airJetHeldRef.current = held;
    setAirJetActive(held);
    if (held) {
      audioRef.current?.unlock();
      const dir: 1 | -1 = saveRef.current.activeTechnique === 'reverse' ? -1 : 1;
      sceneRef.current?.setAirJetActive(true, dir);
      sceneRef.current?.wake();
    } else {
      sceneRef.current?.setAirJetActive(false);
      if (!cleanModalOpenRef.current) {
        audioRef.current?.setAirJetActive(false, 0);
      }
    }
  }, []);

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
      unlockedTierIds: [...(saveRef.current.unlockedTierIds ?? [])],
      calibrationLevels: { ...(saveRef.current.calibrationLevels ?? {}) },
      unlockedTunings: [...(saveRef.current.unlockedTunings ?? ['tune_balanced'])],
      evolutions: { ...saveRef.current.evolutions },
      stats: { ...saveRef.current.stats },
    });
    if (now - lastThermalSampleRef.current >= 320) {
      lastThermalSampleRef.current = now;
      const tStats = computeThermalFrictionStats(physicsRef.current, statsRef.current);
      const next = thermalHistoryRef.current;
      next.push({ tempC: physicsRef.current.temperatureC, frictionPct: tStats.thermalFrictionPct });
      if (next.length > 75) next.shift();
      setThermalSamples([...next]);
    }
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

  const handleChangeLanguage = useCallback((lang: LanguageCode) => {
    saveRef.current.language = lang;
    syncUi(true);
    performSave(false);
  }, [performSave, syncUi]);

  const handleOpenTutorial = useCallback(() => {
    setActiveNav('spinner');
    setTutorialStep(0);
    setTutorialOpen(true);
  }, []);

  const handleFinishTutorial = useCallback(() => {
    setTutorialOpen(false);
    if (!saveRef.current.tutorialCompleted) {
      saveRef.current.tutorialCompleted = true;
      syncUi(true);
      performSave(false);
    }
  }, [performSave, syncUi]);

  const startLab = useCallback(() => {
    audioRef.current?.unlock();
    setPhase('playing');
    document.body.dataset.state = 'playing';
    sceneRef.current?.setTitleMode(false);
    if (!saveRef.current.tutorialCompleted && !window.location.search.includes('notutorial=1')) {
      setActiveNav('spinner');
      setTutorialStep(0);
      setTutorialOpen(true);
    }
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
        const s = saveRef.current;
        const canBlow =
          airJetHeldRef.current &&
          !cleanModalOpenRef.current &&
          !sceneRef.current?.isCutsceneActive();
        if (canBlow) {
          const blowDir: 1 | -1 =
            s.activeTechnique === 'reverse'
              ? -1
              : Math.abs(physicsRef.current.angularVelocity) > 0.5
                ? (physicsRef.current.angularVelocity >= 0 ? 1 : -1)
                : 1;
          const boost = applyAirJetBoost(physicsRef.current, statsRef.current, dt, blowDir);
          sceneRef.current?.setAirJetActive(true, blowDir);
          audioRef.current?.setAirJetActive(true, boost.rpmOverdriveRatio);
        } else {
          sceneRef.current?.setAirJetActive(false);
          if (!cleanModalOpenRef.current) {
            audioRef.current?.setAirJetActive(false, 0);
          }
        }
        const res = stepPhysics(physicsRef.current, statsRef.current, dt, s.activeTechnique);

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
        if (res.signedRevolutionsDelta !== 0) {
          applyFixedRevolutionReward(s, res.signedRevolutionsDelta);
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
      if (tutorialOpenRef.current) {
        return;
      }
      if (e.key === 's' || e.key === 'S') {
        triggerStop();
      } else if (e.key === 'b' || e.key === 'B') {
        if (!e.repeat && !cleanModalOpenRef.current) {
          setAirJetHeld(true);
        }
      } else if (e.key === 'm' || e.key === 'M') {
        const next: AudioSettings = { ...saveRef.current.audio, muted: !saveRef.current.audio.muted };
        saveRef.current.audio = next;
        audioRef.current?.setSettings(next);
        syncUi(true);
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((v) => !v);
      } else if (e.key === 'Escape') {
        if (cleanModalOpenRef.current) {
          setCleanModalOpen(false);
        } else if (sceneRef.current?.isCutsceneActive()) {
          sceneRef.current.skipCutscene();
        } else {
          setActiveNav('spinner');
        }
      } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
        const tech = SPIN_TECHNIQUES[Number(e.key) - 1];
        if (tech) {
          saveRef.current.activeTechnique = tech.id;
          syncUi(true);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'b' || e.key === 'B') {
        setAirJetHeld(false);
      }
    };
    const onReleaseAll = () => setAirJetHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onReleaseAll);
    document.addEventListener('visibilitychange', onReleaseAll);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onReleaseAll);
      document.removeEventListener('visibilitychange', onReleaseAll);
    };
  }, [phase, startLab, triggerSpin, triggerStop, syncUi, setAirJetHeld]);

  const triggerInstallCutscene = useCallback((part: CutsceneTargetPart) => {
    if (!saveRef.current.graphics.installCutsceneEnabled) return;
    const scene = sceneRef.current;
    if (!scene) return;
    setCutsceneActive(true);
    scene.playInstallCutscene(part, statsRef.current, () => {
      setCutsceneActive(false);
    });
  }, []);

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
    if (lvl === 0) {
      triggerInstallCutscene(resolveCutscenePartFromBearingFamily(node.familyId));
    }
  }, [recalcStats, performSave, triggerInstallCutscene]);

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
    if (lvl === 0) {
      triggerInstallCutscene(resolveCutscenePartFromBodyFamily(node.familyId));
    }
  }, [recalcStats, performSave, triggerInstallCutscene]);

  const handleUnlockTier = useCallback((mode: 'bearings' | 'body', nodeId: string) => {
    const node = mode === 'bearings' ? BEARING_UPGRADE_MAP[nodeId] : BODY_UPGRADE_MAP[nodeId];
    if (!node) return;
    const s = saveRef.current;
    const levelsMap = mode === 'bearings' ? s.bearingUpgrades : s.bodyUpgrades;
    if (isTierNodeUnlocked(node, levelsMap, s)) return;
    if (node.minPrestige && s.prestigeTier < node.minPrestige) return;
    if (!node.prerequisites.every((p) => (levelsMap[p] ?? 0) > 0)) return;
    const revCost = getTierUnlockRevCost(node.tier);
    if (s.currencies.revolutions < revCost) return;
    s.currencies.revolutions -= revCost;
    if (!s.unlockedTierIds) s.unlockedTierIds = [];
    if (!s.unlockedTierIds.includes(nodeId)) s.unlockedTierIds.push(nodeId);
    audioRef.current?.playUpgradeChime(Math.min(6, node.tier));
    showToast(`Tier ${node.tier} unlocked: ${node.name} (-${formatNum(revCost)} REV)`);
    syncUi(true);
    performSave(false);
  }, [performSave, showToast, syncUi]);

  const handleBuyCalibration = useCallback((calId: string) => {
    const cal = CALIBRATION_MAP[calId];
    if (!cal) return;
    const s = saveRef.current;
    if (!s.calibrationLevels) s.calibrationLevels = {};
    const lvl = s.calibrationLevels[calId] ?? 0;
    if (lvl >= cal.maxLevel) return;
    const cost = getCalibrationCostRev(cal, lvl);
    if (s.currencies.revolutions < cost) return;
    s.currencies.revolutions -= cost;
    s.calibrationLevels[calId] = lvl + 1;
    audioRef.current?.playUpgradeChime(4);
    showToast(`Calibrated ${cal.name} to Lv ${lvl + 1}`);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave, showToast]);

  const handleUnlockTuning = useCallback((tuningId: string) => {
    const tune = EXPERIMENTAL_TUNING_MAP[tuningId];
    if (!tune) return;
    const s = saveRef.current;
    if (!s.unlockedTunings) s.unlockedTunings = ['tune_balanced'];
    if (s.unlockedTunings.includes(tuningId)) return;
    if (tune.requiresResearchId && !s.research.includes(tune.requiresResearchId)) return;
    if (s.currencies.revolutions < tune.unlockCostRev) return;
    s.currencies.revolutions -= tune.unlockCostRev;
    s.unlockedTunings.push(tuningId);
    s.activeTuningId = tuningId;
    audioRef.current?.playEvolutionChord();
    showToast(`Experimental tuning unlocked & active: ${tune.name}`);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave, showToast]);

  const handleSelectTuning = useCallback((tuningId: string) => {
    const s = saveRef.current;
    if (tuningId !== 'tune_balanced' && !(s.unlockedTunings?.includes(tuningId))) return;
    s.activeTuningId = tuningId;
    audioRef.current?.playUpgradeChime(2);
    recalcStats();
    performSave(false);
  }, [recalcStats, performSave]);

  const handleUnlockMaterial = useCallback((matId: string) => {
    const mat = MATERIALS.find((m) => m.id === matId);
    const s = saveRef.current;
    if (!mat || s.unlockedMaterials.includes(matId)) return;
    const reqs = getMaterialManufacturingReqs(mat);
    if (reqs.researchId && !s.research.includes(reqs.researchId)) return;
    if (s.currencies[mat.costCurrency] < mat.unlockCost) return;
    if (s.currencies.revolutions < reqs.revCost) return;
    s.currencies[mat.costCurrency] -= mat.unlockCost;
    s.currencies.revolutions -= reqs.revCost;
    s.unlockedMaterials.push(matId);
    s.selectedMaterialId = matId;
    audioRef.current?.playUpgradeChime(mat.tier);
    showToast(`Material unlocked: ${mat.name}`);
    recalcStats();
    performSave(false);
    triggerInstallCutscene('body');
  }, [recalcStats, performSave, showToast, triggerInstallCutscene]);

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
    const reqs = getEquipmentManufacturingReqs(item);
    if (reqs.researchId && !s.research.includes(reqs.researchId)) return;
    if (s.currencies[item.costCurrency] < item.unlockCost) return;
    if (s.currencies.revolutions < reqs.revCost) return;
    s.currencies[item.costCurrency] -= item.unlockCost;
    s.currencies.revolutions -= reqs.revCost;
    s.unlockedEquipment.push(id);
    s.equipped[item.slot] = id;
    audioRef.current?.playUpgradeChime(4);
    showToast(`Manufactured & equipped: ${item.name}`);
    recalcStats();
    performSave(false);
    triggerInstallCutscene(resolveCutscenePartFromEquipmentSlot(item.slot));
  }, [recalcStats, performSave, showToast, triggerInstallCutscene]);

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
      s.currencies.revolutions < cost.revolutions ||
      s.currencies.prestigeTokens < cost.prestigeTokens
    ) {
      return;
    }
    s.currencies.spinPoints -= cost.spinPoints;
    s.currencies.researchData -= cost.researchData;
    s.currencies.materials -= cost.materials;
    s.currencies.revolutions -= cost.revolutions;
    s.currencies.prestigeTokens -= cost.prestigeTokens;
    s.evolutions[evoId] = stage + 1;
    s.evolutionHistory.unshift({ id: evoId, stage: stage + 1, timestamp: Date.now() });
    audioRef.current?.playEvolutionChord();
    showToast(`Evolved ${evo.name} to Stage ${stage + 1}`);
    recalcStats();
    performSave(false);
    if (stage === 0) {
      triggerInstallCutscene(resolveCutscenePartFromEvolutionCategory(evo.category));
    }
  }, [recalcStats, performSave, showToast, triggerInstallCutscene]);

  const handleBulkAction = useCallback((action: 'buy' | 'upgrade') => {
    if (upgradeTab === 'engineering') return;
    const s = saveRef.current;
    let total = 0;
    let topName: string | null = null;
    let cutscenePart: CutsceneTargetPart | null = null;
    let isEvo = false;

    if (upgradeTab === 'bearings') {
      const res = buyAllNodesHighestTierFirst(s, 'bearings', action);
      total = res.purchases;
      topName = res.topName;
      if (action === 'buy' && res.topFamilyId) {
        cutscenePart = resolveCutscenePartFromBearingFamily(res.topFamilyId);
      }
    } else if (upgradeTab === 'body') {
      if (action === 'buy') {
        const matRes = buyAllMaterialsHighestTierFirst(s);
        const nodeRes = buyAllNodesHighestTierFirst(s, 'body', 'buy');
        total = matRes.purchases + nodeRes.purchases;
        topName = matRes.topName ?? nodeRes.topName;
        if (matRes.purchases > 0) {
          cutscenePart = 'body';
        } else if (nodeRes.topFamilyId) {
          cutscenePart = resolveCutscenePartFromBodyFamily(nodeRes.topFamilyId);
        }
      } else {
        const nodeRes = buyAllNodesHighestTierFirst(s, 'body', 'upgrade');
        total = nodeRes.purchases;
        topName = nodeRes.topName;
      }
    } else if (upgradeTab === 'equipment') {
      const res = buyAllEquipmentHighestTierFirst(s, action);
      total = res.purchases;
      topName = res.topName;
      if (action === 'buy' && res.topFamilyId) {
        cutscenePart = resolveCutscenePartFromEquipmentSlot(
          res.topFamilyId as Parameters<typeof resolveCutscenePartFromEquipmentSlot>[0],
        );
      }
    } else {
      const res = buyAllEvolutionsHighestTierFirst(s, action);
      total = res.purchases;
      topName = res.topName;
      isEvo = true;
      if (action === 'buy' && res.topFamilyId) {
        cutscenePart = resolveCutscenePartFromEvolutionCategory(
          res.topFamilyId as Parameters<typeof resolveCutscenePartFromEvolutionCategory>[0],
        );
      }
    }

    if (total <= 0) return;
    if (isEvo) audioRef.current?.playEvolutionChord();
    else audioRef.current?.playUpgradeChime(5);
    const verb = action === 'buy' ? 'Bought' : 'Upgraded';
    showToast(`${verb} ${total} item${total === 1 ? '' : 's'} (highest tier first)${topName ? ` · Top: ${topName}` : ''}`);
    recalcStats();
    performSave(false);
    if (cutscenePart) {
      triggerInstallCutscene(cutscenePart);
    }
  }, [upgradeTab, recalcStats, performSave, showToast, triggerInstallCutscene]);

  const handleUnlockAll = useCallback(() => {
    const res = unlockCategoryContent(saveRef.current, upgradeTab);
    if (res.unlockedCount <= 0) {
      if (res.remainingLocked > 0) {
        showToast(`Not enough REV to unlock remaining ${res.label} tiers`);
      } else {
        showToast(`All eligible ${res.label} tiers are already unlocked`);
      }
      return;
    }
    audioRef.current?.playEvolutionChord();
    const remNote = res.remainingLocked > 0 ? ` · ${res.remainingLocked} need more REV` : '';
    showToast(
      `Unlocked ${res.unlockedCount} ${res.label} tier${res.unlockedCount === 1 ? '' : 's'} (-${formatNum(res.revSpent)} REV)${remNote}`,
    );
    recalcStats();
    performSave(false);
  }, [upgradeTab, recalcStats, performSave, showToast]);

  const handleEquipBest = useCallback(() => {
    const res = equipBestLoadout(saveRef.current);
    if (res.changedCount <= 0) {
      showToast('Already wearing your best unlocked gear and material');
      return;
    }
    audioRef.current?.playUpgradeChime(5);
    showToast(
      `Equipped best loadout (${res.changedCount} changed)${res.topName ? ` · Top: ${res.topName}` : ''}`,
    );
    recalcStats();
    performSave(false);
    if (res.topEquipmentSlot) {
      triggerInstallCutscene(resolveCutscenePartFromEquipmentSlot(res.topEquipmentSlot));
    } else if (res.materialChanged) {
      triggerInstallCutscene('body');
    }
  }, [recalcStats, performSave, showToast, triggerInstallCutscene]);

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
    const curSave = saveRef.current;
    const nextTier = getNextPrestigeTier(curSave);
    const rewardTokens = computePrestigeReward(curSave);
    const previewInfo: PrestigeCutsceneInfo = {
      prestigeCount: curSave.prestigeCount + 1,
      prestigeTier: nextTier ? Math.max(curSave.prestigeTier, nextTier.tier) : curSave.prestigeTier,
      tierName: nextTier ? nextTier.name : `Ascension Tier ${curSave.prestigeTier}`,
      rewardTokens,
    };

    const scene = sceneRef.current;
    if (!scene) {
      saveRef.current = performPrestigeReset(saveRef.current);
      physicsRef.current = createInitialPhysics(saveRef.current);
      audioRef.current?.playPrestigeAscension();
      showToast(`Prestige Ascension ${saveRef.current.prestigeCount} complete!`);
      recalcStats();
      performSave(false);
      return;
    }

    setCutsceneActive(true);
    audioRef.current?.playPrestigeAscension();
    scene.playPrestigeCutscene(
      previewInfo,
      () => {
        saveRef.current = performPrestigeReset(saveRef.current);
        physicsRef.current = createInitialPhysics(saveRef.current);
        recalcStats();
        performSave(false);
      },
      () => {
        setCutsceneActive(false);
        setPrestigeOverlay({ active: false, flashOpacity: 0, titleOpacity: 0, info: null });
        showToast(`Prestige Ascension ${saveRef.current.prestigeCount} complete!`);
      },
      (ui) => {
        setPrestigeOverlay(ui);
      },
    );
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
    applyBearingCleanCompletion(physicsRef.current, s);
    audioRef.current?.playUpgradeChime(3);
    showToast('Bearing serviced & cooled to 100%.');
    syncUi(true);
    performSave(false);
  }, [performSave, showToast, syncUi]);

  const handleCleanMiniGameComplete = useCallback(() => {
    applyBearingCleanCompletion(physicsRef.current, saveRef.current);
    audioRef.current?.playCleanComplete();
    showToast('Bearing degreased, scrubbed & dried to 100%!');
    syncUi(true);
    performSave(false);
  }, [performSave, showToast, syncUi]);

  const handleDryAirAudio = useCallback((active: boolean, intensity = 0) => {
    audioRef.current?.setAirJetActive(active, intensity);
  }, []);

  const handlePlayCleanSplash = useCallback(() => {
    audioRef.current?.playCleanSplash();
  }, []);

  const handlePlayCleanScrub = useCallback(() => {
    audioRef.current?.playScrubTick();
  }, []);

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

  const t = getTranslations(saveSnapshot.language);
  const activeBearingName = EQUIPMENT_MAP[saveSnapshot.equipped.bearing ?? '']?.name ?? 'Starter Bearing';
  const activeTech = SPIN_TECHNIQUES.find((tech) => tech.id === saveSnapshot.activeTechnique) ?? SPIN_TECHNIQUES[1];
  const maintenanceCost = getMaintenanceCost(saveSnapshot);
  const needsService = physicsSnapshot.bearingCondition < 90 || physicsSnapshot.mechanicalCondition < 92;
  const thermalStatus = getThermalStatus(physicsSnapshot.temperatureC);
  const thermalStats = useMemo(
    () => computeThermalFrictionStats(physicsSnapshot, statsSnapshot),
    [physicsSnapshot.temperatureC, statsSnapshot],
  );
  const bulkCounts = useMemo(
    () => (
      activeNav === 'upgrades' && upgradeTab !== 'engineering'
        ? previewBulkCounts(saveSnapshot, upgradeTab)
        : { buyCount: 0, upgradeCount: 0 }
    ),
    [activeNav, saveSnapshot, upgradeTab],
  );
  const equipBestCount = useMemo(
    () => (activeNav === 'upgrades' ? previewEquipBestCount(saveSnapshot) : 0),
    [activeNav, saveSnapshot],
  );
  const unlockTiersPreview = useMemo(
    () => (
      activeNav === 'upgrades'
        ? previewUnlockCategoryTiers(saveSnapshot, upgradeTab)
        : { hasTierGates: false, lockedCount: 0, totalRevCost: 0, affordableCount: 0, affordableRevCost: 0, label: '' }
    ),
    [activeNav, saveSnapshot, upgradeTab],
  );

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
              {t.tagline}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={startLab}
                className="px-6 py-2.5 text-sm font-semibold rounded bg-amber-500 text-[#0b0d11] hover:bg-amber-400 transition-colors"
              >
                {t.startLab}
              </button>
              <div
                className="inline-flex items-center gap-1 p-1 rounded border border-white/15 bg-[#0d1118]/85"
                role="group"
                aria-label={t.languageLabel}
              >
                <Globe className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5" />
                {LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    data-testid={`title-lang-${opt.code}`}
                    onClick={() => handleChangeLanguage(opt.code)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      saveSnapshot.language === opt.code
                        ? 'bg-amber-500 text-[#0b0d11] font-semibold'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="text-xs text-slate-400 tracking-wide">
            {t.titleControlsHint}
          </div>
        </div>
      )}

      {/* Silent click-to-skip catcher while all HUD/UI is hidden during install or prestige cutscene */}
      {phase === 'playing' && cutsceneActive && (
        <div
          className="fixed inset-0 z-50 cursor-pointer"
          data-testid={prestigeOverlay.active ? 'prestige-cutscene-layer' : 'cutscene-active-layer'}
          aria-label={prestigeOverlay.active ? 'Prestige Ascension cutscene playing' : 'Install cutscene playing'}
          onClick={() => sceneRef.current?.skipCutscene()}
        >
          {/* Eye-safe radial gold-ivory climax pulse during Singularity Ascent */}
          {prestigeOverlay.active && prestigeOverlay.flashOpacity > 0.01 && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                opacity: prestigeOverlay.flashOpacity,
                background:
                  'radial-gradient(circle at 50% 46%, rgba(255,235,180,0.88) 0%, rgba(242,188,88,0.42) 32%, rgba(92,186,255,0.14) 58%, transparent 80%)',
              }}
            />
          )}

          {/* Cinematic Ascension Emblem & Title Reveal */}
          {prestigeOverlay.active && prestigeOverlay.info && prestigeOverlay.titleOpacity > 0.02 && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-[14%] flex flex-col items-center text-center px-6"
              style={{ opacity: prestigeOverlay.titleOpacity }}
              data-testid="prestige-title-card"
            >
              <div className="text-[11px] sm:text-xs font-semibold tracking-[0.38em] text-amber-300/95 uppercase drop-shadow">
                {t.ascension} {prestigeOverlay.info.prestigeCount}
              </div>
              <div className="mt-1.5 font-display text-3xl sm:text-5xl font-bold tracking-[0.06em] text-[#fff6df] drop-shadow-[0_4px_24px_rgba(242,180,72,0.55)]">
                {prestigeOverlay.info.tierName}
              </div>
              <div className="mt-2 font-mono-num text-xs sm:text-sm tracking-[0.14em] text-sky-200/95 uppercase">
                +{prestigeOverlay.info.rewardTokens} PT · {t.tier} {prestigeOverlay.info.prestigeTier}
              </div>
            </div>
          )}

          {/* Subtle skip hint pill strictly for the long Prestige sequence */}
          {prestigeOverlay.active && (
            <div className="pointer-events-none absolute bottom-4 inset-x-0 flex justify-center">
              <span className="px-3 py-1 rounded-full bg-[#050811]/70 border border-white/10 text-[11px] tracking-[0.18em] text-slate-200/80 uppercase">
                {t.skipHint}
              </span>
            </div>
          )}
        </div>
      )}

      {/* MAIN PLAYING HUD (kept mounted during cutscenes so sub-tabs, sub-sections & scroll persist) */}
      {phase === 'playing' && (
        <div
          className={cutsceneActive ? 'invisible pointer-events-none opacity-0 fixed inset-0 overflow-hidden' : 'contents'}
          aria-hidden={cutsceneActive}
        >
          {/* TOP BAR (left telemetry + right currencies & utilities) */}
          <div className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex flex-wrap items-start justify-between gap-3 p-3 sm:p-4">
            {/* Top-Left Primary Spin Readout + Dual-Axis Thermal/Friction Mini-Chart */}
            <div className="pointer-events-none flex flex-wrap items-stretch gap-2">
              <div className="pointer-events-auto px-3.5 py-2.5 rounded border border-white/10 bg-[#0d1016]/90 min-w-[205px]">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono-num text-3xl sm:text-4xl font-semibold text-[#f3f5f8] leading-none" data-testid="rpm-readout">
                    {Math.round(physicsSnapshot.rpm).toLocaleString()}
                  </span>
                  <span className="text-[11px] font-medium text-amber-300 uppercase tracking-wider">{t.rpm}</span>
                  <span className="ml-auto font-mono-num text-xs font-semibold text-sky-300">
                    {physicsSnapshot.spinQuality}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2 text-[11px] font-mono-num text-slate-400">
                  <span data-testid="duration-readout">
                    {formatDuration(physicsSnapshot.isSpinning ? physicsSnapshot.currentSpinTime : physicsSnapshot.lastSpinTime)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{physicsSnapshot.direction === 1 ? t.ccw : physicsSnapshot.direction === -1 ? t.cw : t.idle}</span>
                  <span aria-hidden="true">·</span>
                  <span>{t.stab} {Math.round(physicsSnapshot.stability)}%</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400 truncate max-w-[260px]">
                  {activeBearingName} · {statsSnapshot.bodyMaterial.name}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono-num">
                  <span className="text-slate-400">
                    {t.cond} {Math.round(physicsSnapshot.bearingCondition)}% ·{' '}
                    <span
                      data-testid="temp-readout"
                      title={t.tempTitle}
                      className={
                        thermalStatus === 'critical'
                          ? 'text-red-400 font-semibold'
                          : thermalStatus === 'hot'
                            ? 'text-orange-400 font-semibold'
                            : thermalStatus === 'warm'
                              ? 'text-amber-300'
                              : 'text-slate-400'
                      }
                    >
                      {physicsSnapshot.temperatureC.toFixed(1)}°C
                      {thermalStatus === 'critical' ? ` ${t.crit}` : thermalStatus === 'hot' ? ` ${t.hot}` : ''}
                    </span>
                  </span>
                  {needsService && (
                    <button
                      type="button"
                      data-testid="clean-bearing-btn"
                      onClick={() => setCleanModalOpen(true)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-medium bg-sky-500/20 text-sky-200 border border-sky-400/35 hover:bg-sky-500/30 whitespace-nowrap"
                    >
                      <Wrench className="w-3 h-3" /> {t.cleanBearing}
                    </button>
                  )}
                </div>
              </div>

              <ThermalFrictionChart
                samples={thermalSamples}
                current={thermalStats}
                temperatureC={physicsSnapshot.temperatureC}
                language={saveSnapshot.language}
              />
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
                <div className="text-right" title={t.revTooltip}>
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
                  aria-label={saveSnapshot.graphics.powerSavingMode ? t.ecoTitleOn : t.ecoTitleOff}
                  title={saveSnapshot.graphics.powerSavingMode ? t.ecoTitleOn : t.ecoTitleOff}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-[11px] font-medium ${
                    saveSnapshot.graphics.powerSavingMode
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200'
                      : 'bg-[#0d1016]/90 border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{saveSnapshot.graphics.powerSavingMode ? t.eco30 : t.eco}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateAudio({ ...saveRef.current.audio, muted: !saveRef.current.audio.muted })}
                  aria-label={saveSnapshot.audio.muted ? t.unmuteAudio : t.muteAudio}
                  className="p-1.5 rounded border border-white/10 bg-[#0d1016]/90 text-slate-200 hover:border-white/25"
                >
                  {saveSnapshot.audio.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setDockCollapsed((v) => !v)}
                  aria-label={dockCollapsed ? t.showControls : t.hideControls}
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
              {activeNav === 'upgrades' && (
                <div className="flex flex-col flex-1 min-h-0">
                  <div className="border-b border-white/10 bg-[#0a0d13] shrink-0">
                    {/* Line 1: Category tabs + Cutscene toggle only */}
                    <div className="flex items-center justify-between gap-2 px-3 py-2">
                      <div
                        className="flex items-center gap-1 overflow-x-auto lab-scroll min-w-0"
                        role="tablist"
                        aria-label="Upgrade categories"
                      >
                        {UPGRADE_SUB_TABS.map((sub) => {
                          const active = upgradeTab === sub.id;
                          const label =
                            sub.id === 'bearings'
                              ? t.subBearings
                              : sub.id === 'body'
                                ? t.subBody
                                : sub.id === 'equipment'
                                  ? t.subEquipment
                                  : sub.id === 'evolution'
                                    ? t.subEvolution
                                    : t.subEngineering;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              data-testid={`upgrade-subtab-${sub.id}`}
                              onClick={() => setUpgradeTab(sub.id)}
                              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                                active
                                  ? 'bg-amber-500/20 text-amber-200 border border-amber-500/45'
                                  : 'text-slate-300 hover:bg-white/6 border border-transparent'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        data-testid="cutscene-toggle-btn"
                        aria-pressed={saveSnapshot.graphics.installCutsceneEnabled}
                        onClick={() => {
                          const nextVal = !saveRef.current.graphics.installCutsceneEnabled;
                          saveRef.current.graphics = { ...saveRef.current.graphics, installCutsceneEnabled: nextVal };
                          syncUi(true);
                          performSave(false);
                        }}
                        title={saveSnapshot.graphics.installCutsceneEnabled ? 'Install cutscenes ON' : 'Install cutscenes OFF'}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 transition-colors ${
                          saveSnapshot.graphics.installCutsceneEnabled
                            ? 'bg-sky-500/18 border-sky-400/45 text-sky-200 hover:bg-sky-500/28'
                            : 'bg-white/5 border-white/12 text-slate-400 hover:border-white/25 hover:text-slate-200'
                        }`}
                      >
                        <Film className="w-3.5 h-3.5" />
                        <span>{saveSnapshot.graphics.installCutsceneEnabled ? t.cutsceneOn : t.cutsceneOff}</span>
                      </button>
                    </div>

                    {/* Line 2: All action buttons */}
                    <div
                      className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 border-t border-white/6 bg-[#080b10]"
                      data-testid="upgrade-actions-row"
                    >
                      {unlockTiersPreview.hasTierGates && (
                        <button
                          type="button"
                          data-testid="unlock-all-btn"
                          disabled={unlockTiersPreview.affordableCount <= 0}
                          onClick={handleUnlockAll}
                          title={
                            unlockTiersPreview.lockedCount === 0
                              ? t.allTiersUnlocked
                              : unlockTiersPreview.affordableCount > 0
                                ? `${t.unlockTiers} (${unlockTiersPreview.affordableCount}/${unlockTiersPreview.lockedCount} · ${formatNum(unlockTiersPreview.affordableRevCost)} REV)`
                                : `${unlockTiersPreview.lockedCount} ${t.locked} · ${formatNum(unlockTiersPreview.totalRevCost)} REV`
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 transition-colors ${
                            unlockTiersPreview.affordableCount > 0
                              ? 'bg-violet-500/18 border-violet-400/45 text-violet-200 hover:bg-violet-500/28'
                              : 'bg-white/5 border-white/10 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>
                            {unlockTiersPreview.lockedCount === 0
                              ? t.allTiersUnlocked
                              : unlockTiersPreview.affordableCount > 0
                                ? `${t.unlockTiers} (${unlockTiersPreview.affordableCount} · ${formatNum(unlockTiersPreview.affordableRevCost)} REV)`
                                : `${t.unlockTiers} (${unlockTiersPreview.lockedCount} ${t.locked})`}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="equip-best-btn"
                        disabled={equipBestCount <= 0}
                        onClick={handleEquipBest}
                        title={t.equipBest}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 transition-colors ${
                          equipBestCount > 0
                            ? 'bg-emerald-500/18 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/28'
                            : 'bg-white/5 border-white/10 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>{t.equipBest}{equipBestCount > 0 ? ` (${equipBestCount})` : ''}</span>
                      </button>
                      {upgradeTab !== 'engineering' && (
                        <>
                          <button
                            type="button"
                            data-testid="buy-all-btn"
                            disabled={bulkCounts.buyCount <= 0}
                            onClick={() => handleBulkAction('buy')}
                            title={t.buyAll}
                            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                              bulkCounts.buyCount > 0
                                ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                                : 'bg-white/6 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            {t.buyAll}{bulkCounts.buyCount > 0 ? ` (${bulkCounts.buyCount})` : ''}
                          </button>
                          <button
                            type="button"
                            data-testid="upgrade-all-btn"
                            disabled={bulkCounts.upgradeCount <= 0}
                            onClick={() => handleBulkAction('upgrade')}
                            title={t.upgradeAll}
                            className={`px-3 py-1.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 transition-colors ${
                              bulkCounts.upgradeCount > 0
                                ? 'bg-amber-500/20 border-amber-500/50 text-amber-200 hover:bg-amber-500/30'
                                : 'bg-white/5 border-white/10 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            {t.upgradeAll}{bulkCounts.upgradeCount > 0 ? ` (${bulkCounts.upgradeCount})` : ''}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                    {upgradeTab === 'bearings' && (
                      <UpgradeLabPanel
                        mode="bearings"
                        families={BEARING_FAMILIES}
                        nodes={BEARING_UPGRADES}
                        save={saveSnapshot}
                        language={saveSnapshot.language}
                        onBuyUpgrade={handleBuyBearingUpgrade}
                        onUnlockTier={(id) => handleUnlockTier('bearings', id)}
                      />
                    )}
                    {upgradeTab === 'body' && (
                      <UpgradeLabPanel
                        mode="body"
                        families={BODY_FAMILIES}
                        nodes={BODY_UPGRADES}
                        save={saveSnapshot}
                        language={saveSnapshot.language}
                        onBuyUpgrade={handleBuyBodyUpgrade}
                        onUnlockTier={(id) => handleUnlockTier('body', id)}
                        onUnlockMaterial={handleUnlockMaterial}
                        onSelectMaterial={handleSelectMaterial}
                      />
                    )}
                    {upgradeTab === 'equipment' && (
                      <EquipmentPanel
                        save={saveSnapshot}
                        language={saveSnapshot.language}
                        onUnlockEquipment={handleUnlockEquipment}
                        onEquipItem={handleEquipItem}
                        onUpgradeEquipment={handleUpgradeEquipment}
                      />
                    )}
                    {upgradeTab === 'evolution' && (
                      <EvolutionPanel
                        save={saveSnapshot}
                        language={saveSnapshot.language}
                        onEvolve={handleEvolve}
                      />
                    )}
                    {upgradeTab === 'engineering' && (
                      <EngineeringPanel
                        save={saveSnapshot}
                        language={saveSnapshot.language}
                        onBuyCalibration={handleBuyCalibration}
                        onUnlockTuning={handleUnlockTuning}
                        onSelectTuning={handleSelectTuning}
                      />
                    )}
                  </div>
                </div>
              )}
              {activeNav === 'research' && (
                <ResearchPanel
                  save={saveSnapshot}
                  language={saveSnapshot.language}
                  onUnlockResearch={handleUnlockResearch}
                />
              )}
              {activeNav === 'prestige' && (
                <PrestigePanel
                  save={saveSnapshot}
                  language={saveSnapshot.language}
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
                  onChangeLanguage={handleChangeLanguage}
                  onOpenTutorial={handleOpenTutorial}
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
                  {t.spin}
                </button>
                <button
                  type="button"
                  onClick={triggerStop}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-white/15 bg-white/6 text-slate-200 hover:bg-white/12 whitespace-nowrap shrink-0"
                >
                  {t.stop}
                </button>
                <button
                  type="button"
                  data-testid="air-jet-btn"
                  title={t.airJetTitle}
                  onPointerDown={() => setAirJetHeld(true)}
                  onPointerUp={() => setAirJetHeld(false)}
                  onPointerLeave={() => setAirJetHeld(false)}
                  onPointerCancel={() => setAirJetHeld(false)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border whitespace-nowrap shrink-0 transition-colors touch-none ${
                    airJetActive
                      ? 'bg-cyan-400 text-[#071319] border-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                      : 'bg-cyan-500/16 text-cyan-200 border-cyan-400/35 hover:bg-cyan-500/26'
                  }`}
                >
                  <Wind className="w-3.5 h-3.5" />
                  <span>{airJetActive ? t.blowing : t.airJet}</span>
                </button>
                <select
                  value={saveSnapshot.activeTechnique}
                  onChange={(e) => {
                    saveRef.current.activeTechnique = e.target.value as SpinTechniqueId;
                    syncUi(true);
                  }}
                  aria-label={t.spinTechniqueLabel}
                  className="px-2 py-1.5 text-xs rounded bg-[#141821] border border-white/12 text-slate-200"
                >
                  {SPIN_TECHNIQUES.map((tech) => (
                    <option key={tech.id} value={tech.id}>
                      [{tech.keyHint}] {getTechniqueName(saveSnapshot.language, tech.id, tech.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3 text-xs">
                <label className="hidden sm:flex items-center gap-2">
                  <span className="text-slate-400 whitespace-nowrap">{t.force}</span>
                  <input
                    type="range"
                    min={0.4}
                    max={1.6}
                    step={0.05}
                    value={spinStrength}
                    onChange={(e) => setSpinStrength(Number(e.target.value))}
                    aria-label={t.force}
                    className="w-24 lab-slider"
                  />
                  <span className="font-mono-num text-slate-300 w-9">{Math.round(spinStrength * 100)}%</span>
                </label>
                <span className="hidden md:inline text-[11px] text-slate-500 truncate max-w-[190px]" title={activeTech.description}>
                  {telemetry.idleSuspended ? t.idle : `${telemetry.fps} FPS`} · {saveSnapshot.graphics.powerSavingMode ? t.eco30 : saveSnapshot.graphics.preset}
                </span>
              </div>
            </div>

            {/* Navigation row across laboratory sections */}
            <nav className="flex items-center gap-1 px-2 py-1.5 overflow-x-auto lab-scroll" aria-label="Laboratory sections">
              {NAV_ITEMS.map((item) => {
                const active = activeNav === item.id;
                const label =
                  item.id === 'spinner'
                    ? t.navSpinner
                    : item.id === 'upgrades'
                      ? t.navUpgrades
                      : item.id === 'research'
                        ? t.navResearch
                        : item.id === 'prestige'
                          ? t.navPrestige
                          : item.id === 'stats'
                            ? t.navStats
                            : t.navSettings;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-${item.id}`}
                    onClick={() => setActiveNav(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-500/45'
                        : 'text-slate-300 hover:bg-white/6 border border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </nav>
          </div>

          {cleanModalOpen && (
            <CleanBearingModal
              bearingCondition={physicsSnapshot.bearingCondition}
              temperatureC={physicsSnapshot.temperatureC}
              maintenanceCost={maintenanceCost}
              spinPoints={saveSnapshot.currencies.spinPoints}
              language={saveSnapshot.language}
              onComplete={handleCleanMiniGameComplete}
              onQuickService={handleMaintenance}
              onClose={() => setCleanModalOpen(false)}
              onPlaySplash={handlePlayCleanSplash}
              onPlayScrub={handlePlayCleanScrub}
              onSetDryAir={handleDryAirAudio}
            />
          )}

          {tutorialOpen && (
            <TutorialOverlay
              language={saveSnapshot.language}
              stepIndex={tutorialStep}
              onChangeStep={setTutorialStep}
              onChangeLanguage={handleChangeLanguage}
              onFinish={handleFinishTutorial}
            />
          )}
        </div>
      )}
    </div>
  );
}
