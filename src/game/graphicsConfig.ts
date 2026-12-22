import { GraphicsPreset, GraphicsSettings, ResolvedGraphicsConfig } from './types';

export interface PresetSpec {
  id: GraphicsPreset;
  label: string;
  summary: string;
  resolutionScale: number;
  geometrySegments: number;
  ballCount: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  postProcessingEnabled: boolean;
  bloomStrength: number;
  envMapIntensity: number;
  materialTier: 'physical' | 'standard' | 'lambert';
  particlesEnabled: boolean;
  particleCount: number;
  softboxesEnabled: boolean;
  decorativeAnimations: boolean;
}

export const GRAPHICS_PRESET_SPECS: Record<GraphicsPreset, PresetSpec> = {
  CINEMATIC: {
    id: 'CINEMATIC',
    label: 'Cinematic',
    summary: 'Full resolution, anodized physical PBR, 2048px soft shadows, studio softboxes, bloom & fine dust motes.',
    resolutionScale: 1.5,
    geometrySegments: 48,
    ballCount: 10,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    postProcessingEnabled: true,
    bloomStrength: 0.28,
    envMapIntensity: 1.25,
    materialTier: 'physical',
    particlesEnabled: true,
    particleCount: 120,
    softboxesEnabled: true,
    decorativeAnimations: true,
  },
  HIGH: {
    id: 'HIGH',
    label: 'High',
    summary: 'Crisp PBR metals, 1024px shadows, controlled reflections, subtle selective bloom.',
    resolutionScale: 1.2,
    geometrySegments: 32,
    ballCount: 8,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    postProcessingEnabled: true,
    bloomStrength: 0.16,
    envMapIntensity: 1.05,
    materialTier: 'physical',
    particlesEnabled: true,
    particleCount: 56,
    softboxesEnabled: false,
    decorativeAnimations: true,
  },
  BALANCED: {
    id: 'BALANCED',
    label: 'Balanced',
    summary: 'Standard PBR materials, 512px shadows, minimal overhead and no post-processing.',
    resolutionScale: 1.0,
    geometrySegments: 24,
    ballCount: 8,
    shadowsEnabled: true,
    shadowMapSize: 512,
    postProcessingEnabled: false,
    bloomStrength: 0,
    envMapIntensity: 0.9,
    materialTier: 'standard',
    particlesEnabled: false,
    particleCount: 0,
    softboxesEnabled: false,
    decorativeAnimations: false,
  },
  LOW: {
    id: 'LOW',
    label: 'Low',
    summary: 'Simplified geometry, Lambert shading, shadows & effects disabled for maximum efficiency.',
    resolutionScale: 0.75,
    geometrySegments: 14,
    ballCount: 6,
    shadowsEnabled: false,
    shadowMapSize: 256,
    postProcessingEnabled: false,
    bloomStrength: 0,
    envMapIntensity: 0.55,
    materialTier: 'lambert',
    particlesEnabled: false,
    particleCount: 0,
    softboxesEnabled: false,
    decorativeAnimations: false,
  },
};

export function resolveGraphicsConfig(
  settings: GraphicsSettings,
  devicePixelRatio: number,
  isSoftwareGl: boolean,
  adaptiveScale = 1,
): ResolvedGraphicsConfig {
  const spec = GRAPHICS_PRESET_SPECS[settings.preset] ?? GRAPHICS_PRESET_SPECS.HIGH;
  const clampedDpr = Math.max(1, Math.min(devicePixelRatio || 1, 2));

  // Power Saving Mode overrides expensive rendering features regardless of selected preset
  // while leaving the underlying physics simulation untouched.
  if (settings.powerSavingMode) {
    const rawScale = Math.min(settings.resolutionScale, 0.78);
    return {
      preset: settings.preset,
      powerSavingMode: true,
      fpsCap: 30,
      pixelRatio: Math.max(0.5, Math.min(clampedDpr, 1) * rawScale),
      geometrySegments: Math.min(spec.geometrySegments, 16),
      ballCount: Math.min(spec.ballCount, 6),
      shadowsEnabled: false,
      shadowMapSize: 256,
      postProcessingEnabled: false,
      bloomEnabled: false,
      bloomStrength: 0,
      envMapIntensity: Math.min(spec.envMapIntensity, 0.65),
      materialTier: spec.materialTier === 'lambert' ? 'lambert' : 'standard',
      particlesEnabled: false,
      particleCount: 0,
      softboxesEnabled: false,
      decorativeAnimations: false,
    };
  }

  const effectiveScale = settings.resolutionScale * (settings.adaptiveQuality ? adaptiveScale : 1);
  const targetPixelRatio = isSoftwareGl
    ? Math.max(0.6, Math.min(1, effectiveScale))
    : Math.max(0.5, Math.min(clampedDpr * effectiveScale, 2.0));

  const postFxActive = isSoftwareGl ? false : (settings.postProcessingEnabled && spec.postProcessingEnabled);
  const bloomSetting = settings.bloomEnabled !== false;
  const bloomActive = postFxActive && bloomSetting && spec.bloomStrength > 0;

  return {
    preset: settings.preset,
    powerSavingMode: false,
    fpsCap: 0,
    pixelRatio: targetPixelRatio,
    geometrySegments: spec.geometrySegments,
    ballCount: spec.ballCount,
    shadowsEnabled: isSoftwareGl ? false : (settings.shadowsEnabled && spec.shadowsEnabled),
    shadowMapSize: spec.shadowMapSize,
    postProcessingEnabled: postFxActive,
    bloomEnabled: bloomActive,
    bloomStrength: bloomActive ? spec.bloomStrength : 0,
    envMapIntensity: spec.envMapIntensity,
    materialTier: spec.materialTier,
    particlesEnabled: isSoftwareGl ? false : spec.particlesEnabled,
    particleCount: isSoftwareGl ? 0 : spec.particleCount,
    softboxesEnabled: isSoftwareGl ? false : spec.softboxesEnabled,
    decorativeAnimations: spec.decorativeAnimations,
  };
}
