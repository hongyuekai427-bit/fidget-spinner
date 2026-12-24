export type CurrencyKey = 'spinPoints' | 'researchData' | 'materials' | 'revolutions' | 'prestigeTokens';

export interface Currencies {
  spinPoints: number;
  researchData: number;
  materials: number;
  revolutions: number;
  prestigeTokens: number;
}

export type GraphicsPreset = 'CINEMATIC' | 'HIGH' | 'BALANCED' | 'LOW';

export type ModelQuality = 'realistic' | 'standard' | 'lowpoly';

export type CameraPreset = 'studio' | 'top' | 'macro' | 'side';

export type LanguageCode = 'en' | 'zh-CN' | 'zh-TW';

export type NavSection =
  | 'spinner'
  | 'upgrades'
  | 'research'
  | 'prestige'
  | 'stats'
  | 'settings';

export type SpinTechniqueId = 'gentle' | 'precision' | 'power' | 'reverse' | 'burst';

export interface SpinTechniqueDef {
  id: SpinTechniqueId;
  name: string;
  keyHint: string;
  torqueMult: number;
  stabilityBonus: number;
  heatMult: number;
  wearMult: number;
  reverse: boolean;
  description: string;
}

/**
 * Aggregated additive/multiplicative mechanical modifiers contributed by
 * upgrades, materials, equipment, evolutions, research, and prestige.
 */
export interface StatEffect {
  frictionMul?: number; // < 1 reduces bearing friction
  viscousDragMul?: number; // < 1 reduces speed-proportional bearing drag
  aeroDragMul?: number; // < 1 reduces aerodynamic drag
  inertiaAdd?: number; // adds rotational inertia (kg*cm^2 proxy)
  inertiaMul?: number; // multiplies inertia
  massAdd?: number; // grams
  stabilityAdd?: number; // additive stability points (0-100 scale)
  imbalanceMul?: number; // < 1 reduces wobble/imbalance
  vibrationMul?: number; // < 1 reduces vibration amplitude
  thermalDissipationMul?: number; // > 1 cools bearing faster
  heatGenMul?: number; // < 1 generates less friction heat
  durabilityMul?: number; // > 1 reduces bearing & mechanical wear
  spinTorqueMul?: number; // > 1 boosts manual flick strength
  spinPointMul?: number; // > 1 boosts spin points gain
  researchMul?: number; // > 1 boosts research data gain
  materialMul?: number; // > 1 boosts engineering materials gain
  autoRepairPerSec?: number; // passively restores condition
  maxRpmBonus?: number; // additive max RPM ceiling
  acousticClarity?: number; // improves ASMR harmonic quality
  efficiencyBonus?: number; // additive bearing efficiency (0..1 scale boost)
  clearanceStability?: number; // reduces thermal expansion loss
  bearingGradeBonus?: number; // numeric grade progress
}

export interface BearingFamilyDef {
  id: string;
  index: number;
  name: string;
  subtitle: string;
  accent: string;
}

export interface UpgradeNodeDef {
  id: string;
  familyId: string;
  tier: number; // 1..10
  generation: string; // e.g., Crude, Chrome, Ceramic, Experimental, Endgame
  name: string;
  description: string;
  tradeoff?: string;
  baseCost: number;
  costCurrency: CurrencyKey;
  costGrowth: number;
  maxLevel: number; // 0 = unlimited scaling
  prerequisites: string[];
  minPrestige?: number;
  minTotalSpins?: number;
  minPeakRpm?: number;
  effectPerLevel: StatEffect;
}

export interface MaterialDef {
  id: string;
  name: string;
  tier: number;
  density: number; // g/cm^3
  stiffness: number; // 0..1 affects vibration damping & stability
  roughness: number; // PBR roughness
  metalness: number; // PBR metalness
  colorHex: number;
  accentHex: number;
  emissiveHex?: number;
  emissiveIntensity?: number;
  clearcoat?: number;
  anisotropy?: number;
  acousticPitch: number; // Hz multiplier for body resonance
  acousticDamping: number; // 0..1
  unlockCost: number;
  costCurrency: CurrencyKey;
  description: string;
  tradeoff: string;
  stats: StatEffect;
}

export type EquipmentSlotId =
  | 'bearing'
  | 'body'
  | 'armWeights'
  | 'centerHub'
  | 'outerWeights'
  | 'lubricant'
  | 'coating'
  | 'balanceSystem'
  | 'stabilizer'
  | 'accessory';

export type Rarity = 'salvage' | 'standard' | 'precision' | 'masterwork' | 'experimental' | 'singular';

export interface EquipmentDef {
  id: string;
  slot: EquipmentSlotId;
  name: string;
  rarity: Rarity;
  quality: number; // 1..100 base
  specialization: string;
  description: string;
  tradeoff?: string;
  unlockCost: number;
  costCurrency: CurrencyKey;
  minPrestige?: number;
  maxUpgradeLevel: number;
  upgradeBaseCost: number;
  visualStyle: {
    arms?: 2 | 3 | 4 | 6;
    bearingClass?: 'crude' | 'steel' | 'ceramic' | 'precision' | 'experimental';
    weightShape?: 'none' | 'cylinder' | 'stepped' | 'fluted' | 'orbital' | 'toroid';
    colorHex?: number;
    accentHex?: number;
    glowHex?: number;
  };
  baseEffect: StatEffect;
  effectPerLevel: StatEffect;
}

export interface EvolutionPathDef {
  id: string;
  category:
    | 'bearing'
    | 'weight'
    | 'body'
    | 'material'
    | 'lubrication'
    | 'stability'
    | 'experimental'
    | 'hybrid';
  name: string;
  branch: string; // e.g., Endurance, Stability, Precision, Thermal, Acoustic, Hybrid
  stages: number;
  description: string;
  tradeoff: string;
  prerequisites: string[]; // other evolution IDs or upgrade IDs
  minPrestige?: number;
  minBearingNodes?: number;
  minBodyNodes?: number;
  costSpinPoints: number;
  costResearch: number;
  costMaterials: number;
  costRevolutions?: number;
  costPrestige?: number;
  visualTrait: 'halo' | 'fins' | 'coreGlow' | 'fluted' | 'dualRing' | 'none';
  visualColor: number;
  effectPerStage: StatEffect;
}

export interface ResearchNodeDef {
  id: string;
  branch: 'tribology' | 'metallurgy' | 'aerodynamics' | 'acoustics' | 'quantum';
  name: string;
  description: string;
  cost: number; // researchData
  prerequisites: string[];
  minPrestige?: number;
  effect: StatEffect;
  unlockNote?: string;
}

export interface PrestigeTierDef {
  tier: number;
  name: string;
  minLifetimeSpinPoints: number;
  tokenRewardBase: number;
  description: string;
  unlocks: string;
  permanentBonus: StatEffect;
}

export interface PrestigeUpgradeDef {
  id: string;
  name: string;
  description: string;
  baseCost: number; // prestigeTokens
  costGrowth: number;
  maxLevel: number;
  minPrestigeTier: number;
  effectPerLevel: StatEffect;
}

export interface ChallengeDef {
  id: string;
  name: string;
  description: string;
  targetType: 'duration' | 'rpm' | 'stability' | 'spins' | 'condition';
  targetValue: number;
  rewardTokens: number;
  rewardMaterials: number;
}

export interface MilestoneDef {
  id: string;
  name: string;
  description: string;
  checkKey: 'totalSpins' | 'peakRpm' | 'longestSpin' | 'bearingLevels' | 'bodyLevels' | 'evolutions' | 'prestigeCount';
  threshold: number;
  rewardCurrency: CurrencyKey;
  rewardAmount: number;
}

export interface EffectiveStats {
  massGrams: number;
  inertia: number; // normalized kg*cm^2 style metric
  coulombFriction: number; // base bearing rolling friction
  viscousFriction: number; // speed-dependent bearing drag
  aeroDrag: number; // air drag coefficient
  bearingEfficiency: number; // 0..0.9999
  imbalance: number; // 0..1
  stabilityBase: number; // 0..100
  vibrationFactor: number; // 0..2
  thermalDissipation: number;
  heatGeneration: number;
  durability: number; // higher = slower wear
  spinTorque: number; // impulse strength multiplier
  maxRpm: number;
  spinPointMult: number;
  researchMult: number;
  materialMult: number;
  autoRepairPerSec: number;
  acousticClarity: number;
  clearanceStability: number;
  bearingClass: 'crude' | 'steel' | 'ceramic' | 'precision' | 'experimental';
  arms: 2 | 3 | 4 | 6;
  weightShape: 'none' | 'cylinder' | 'stepped' | 'fluted' | 'orbital' | 'toroid';
  bodyMaterial: MaterialDef;
  accentHex: number;
  bearingColorHex: number;
  visualTraits: Set<EvolutionPathDef['visualTrait']>;
  visualGlowHex: number;
  equippedBearingId: string;
  equippedBodyId: string;
  equippedArmWeightId: string;
  equippedHubId: string;
  equippedOuterWeightId: string;
  equippedLubricantId: string;
  equippedCoatingId: string;
  equippedBalanceId: string;
  equippedStabilizerId: string;
  equippedAccessoryId: string;
  subComponents: SubComponentTiers;
}

export interface SubComponentTiers {
  ballTier: number;
  ballFinishTier: number;
  raceTier: number;
  cageTier: number;
  lubeTier: number;
  sealTier: number;
  collarTier: number;
  capTier: number;
  bodyFinishTier: number;
  outerWeightTier: number;
  alloyTier: number;
}

export interface PhysicsState {
  angularVelocity: number; // rad/s (signed: + CW, - CCW)
  angularAcceleration: number; // rad/s^2
  angle: number; // rad
  rpm: number; // absolute RPM
  direction: 1 | -1 | 0;
  angularMomentum: number;
  temperatureC: number; // ambient ~24 C
  vibration: number; // 0..100 normalized
  stability: number; // 0..100 normalized
  spinQuality: 'D' | 'C' | 'B' | 'A' | 'S' | 'S+' | 'S++';
  isSpinning: boolean;
  currentSpinTime: number; // s
  lastSpinTime: number; // s
  currentSpinPeakRpm: number;
  lastSpinPeakRpm: number;
  bearingCondition: number; // 0..100
  mechanicalCondition: number; // 0..100
  lastTorqueFriction: number;
  lastTorqueAero: number;
  estimatedRemainingSec: number;
}

export interface SpinHistoryEntry {
  timestamp: number;
  durationSec: number;
  peakRpm: number;
  avgStability: number;
  quality: PhysicsState['spinQuality'];
  earnedPoints: number;
  technique: SpinTechniqueId;
}

export interface AudioSettings {
  muted: boolean;
  masterVolume: number; // 0..1
  bearingVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  quality: 'low' | 'medium' | 'high';
}

export interface GraphicsSettings {
  preset: GraphicsPreset;
  modelQuality: ModelQuality;
  powerSavingMode: boolean;
  resolutionScale: number; // 0.5..2.0
  shadowsEnabled: boolean;
  postProcessingEnabled: boolean;
  bloomEnabled: boolean;
  motionBlurEnabled: boolean;
  installCutsceneEnabled: boolean;
  adaptiveQuality: boolean;
  cameraPreset: CameraPreset;
}

export interface ResolvedGraphicsConfig {
  preset: GraphicsPreset;
  modelQuality: ModelQuality;
  flatShading: boolean;
  microDetailsEnabled: boolean;
  powerSavingMode: boolean;
  fpsCap: number; // 0 = uncapped (GPU rAF), 30 = power saving hard cap
  pixelRatio: number;
  geometrySegments: number;
  ballCount: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  postProcessingEnabled: boolean;
  bloomEnabled: boolean;
  bloomStrength: number;
  envMapIntensity: number;
  materialTier: 'physical' | 'standard' | 'lambert';
  particlesEnabled: boolean;
  particleCount: number;
  softboxesEnabled: boolean;
  decorativeAnimations: boolean;
}

export interface RendererTelemetry {
  rendererName: string;
  isSoftwareGl: boolean;
  fps: number;
  drawCalls: number;
  triangles: number;
  activePixelRatio: number;
  idleSuspended: boolean;
  effectiveFpsCap: number;
}

export interface GameStats {
  totalSpins: number;
  totalRevolutions: number;
  fractionalRevolutions: number; // signed accumulator in (-1, 1) so CW/CCW cancel tiny oscillations and persist across saves
  totalSpinTimeSec: number;
  longestSpinSec: number;
  peakRpmEver: number;
  lifetimeSpinPoints: number;
  lifetimeResearchData: number;
  lifetimeMaterials: number;
  bestStabilityAtHighRpm: number;
  totalMaintenanceCount: number;
  spinHistory: SpinHistoryEntry[];
}

export interface EvolutionRecord {
  id: string;
  stage: number;
  timestamp: number;
}

export interface SaveDataV1 {
  version: 1;
  savedAt: number;
  currencies: Currencies;
  bearingUpgrades: Record<string, number>;
  bodyUpgrades: Record<string, number>;
  unlockedTierIds: string[];
  calibrationLevels: Record<string, number>;
  unlockedTunings: string[];
  activeTuningId: string;
  unlockedMaterials: string[];
  selectedMaterialId: string;
  unlockedEquipment: string[];
  equipmentLevels: Record<string, number>;
  equipped: Partial<Record<EquipmentSlotId, string>>;
  evolutions: Record<string, number>;
  evolutionHistory: EvolutionRecord[];
  research: string[];
  prestigeCount: number;
  prestigeTier: number;
  prestigeUpgrades: Record<string, number>;
  completedChallenges: string[];
  claimedMilestones: string[];
  bearingCondition: number;
  mechanicalCondition: number;
  stats: GameStats;
  audio: AudioSettings;
  graphics: GraphicsSettings;
  activeTechnique: SpinTechniqueId;
  language: LanguageCode;
  tutorialCompleted: boolean;
}

export interface SavedEnvelope {
  magic: 'INFINITE_SPIN_SAVE';
  version: 1;
  checksum: string;
  payload: SaveDataV1;
}
