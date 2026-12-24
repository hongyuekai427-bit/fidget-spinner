export type MetalSurfacePattern =
  | 'mold_stipple'
  | 'die_cast'
  | 'graphite_flake'
  | 'pewter_swirl'
  | 'linear_brush'
  | 'mill_rolled'
  | 'cnc_toolpath'
  | 'satined_alloy'
  | 'rust_oxide'
  | 'lead_matte'
  | 'carbide_speckle'
  | 'mirror_wave'
  | 'crystal_facet'
  | 'bead_blasted'
  | 'radial_lathe'
  | 'sintered_pebble'
  | 'turbine_swirl'
  | 'porcelain_glaze'
  | 'carbon_weave'
  | 'metaglass_flow'
  | 'chronos_lattice';

export interface MaterialTextureRecipe {
  id: string;
  seed: number;
  pattern: MetalSurfacePattern;
  baseHex: number;
  accentHex: number;
  secondaryHex: number;
  grainStrength: number; // 0..1 visual texture contrast in albedo map
  streakDensity: number; // 0.5..3.0 directional lines / machining density
  pitDensity: number; // 0..1 pores / specks / flakes
  roughMin: number; // 0.03..0.95
  roughMax: number; // 0.05..0.98
  metalMin: number; // 0..1
  metalMax: number; // 0..1
  bumpContrast: number; // 0.05..1.0
  uvScale: number; // physical UV tiling scale
}

function makeRecipe(
  id: string,
  seed: number,
  pattern: MetalSurfacePattern,
  baseHex: number,
  accentHex: number,
  secondaryHex: number,
  opts: Partial<Omit<MaterialTextureRecipe, 'id' | 'seed' | 'pattern' | 'baseHex' | 'accentHex' | 'secondaryHex'>> = {},
): MaterialTextureRecipe {
  return {
    id,
    seed,
    pattern,
    baseHex,
    accentHex,
    secondaryHex,
    grainStrength: opts.grainStrength ?? 0.55,
    streakDensity: opts.streakDensity ?? 1.2,
    pitDensity: opts.pitDensity ?? 0.25,
    roughMin: opts.roughMin ?? 0.14,
    roughMax: opts.roughMax ?? 0.42,
    metalMin: opts.metalMin ?? 0.85,
    metalMax: opts.metalMax ?? 0.99,
    bumpContrast: opts.bumpContrast ?? 0.48,
    uvScale: opts.uvScale ?? 0.85,
  };
}

/**
 * Dedicated, uniquely seeded procedural texture recipe for EVERY body material.
 * Guarantees no two materials ever share the same texture set on any graphics tier.
 */
export const MATERIAL_TEXTURE_RECIPES: Record<string, MaterialTextureRecipe> = {
  plastic_abs: makeRecipe('plastic_abs', 1001, 'mold_stipple', 0x3b414b, 0x4c5360, 0x2c3038, {
    grainStrength: 0.45, pitDensity: 0.55, roughMin: 0.48, roughMax: 0.68, metalMin: 0.02, metalMax: 0.1, bumpContrast: 0.45, uvScale: 1.05,
  }),
  magnesium_az31: makeRecipe('magnesium_az31', 1007, 'bead_blasted', 0xaab2ba, 0xc3ccd4, 0x89929c, {
    grainStrength: 0.52, pitDensity: 0.42, roughMin: 0.28, roughMax: 0.48, metalMin: 0.78, metalMax: 0.9, bumpContrast: 0.42, uvScale: 0.95,
  }),
  zinc_alloy: makeRecipe('zinc_alloy', 1013, 'die_cast', 0x7b8087, 0x9aa0a8, 0x565b62, {
    grainStrength: 0.62, pitDensity: 0.65, roughMin: 0.34, roughMax: 0.6, metalMin: 0.64, metalMax: 0.82, bumpContrast: 0.62, uvScale: 0.88,
  }),
  cast_iron: makeRecipe('cast_iron', 1019, 'graphite_flake', 0x4c4f54, 0x6a6e75, 0x292b2f, {
    grainStrength: 0.78, pitDensity: 0.88, roughMin: 0.46, roughMax: 0.78, metalMin: 0.52, metalMax: 0.8, bumpContrast: 0.82, uvScale: 0.92,
  }),
  pewter_alloy: makeRecipe('pewter_alloy', 1025, 'pewter_swirl', 0x989da3, 0xbec3c9, 0x6d7278, {
    grainStrength: 0.58, streakDensity: 0.9, pitDensity: 0.38, roughMin: 0.3, roughMax: 0.54, metalMin: 0.74, metalMax: 0.88, bumpContrast: 0.48, uvScale: 0.78,
  }),
  aluminum_6061: makeRecipe('aluminum_6061', 1031, 'linear_brush', 0xb5bcc4, 0xd4dbe3, 0x8e96a0, {
    grainStrength: 0.52, streakDensity: 1.9, pitDensity: 0.08, roughMin: 0.2, roughMax: 0.38, metalMin: 0.84, metalMax: 0.94, bumpContrast: 0.46, uvScale: 0.82,
  }),
  carbon_steel_1018: makeRecipe('carbon_steel_1018', 1037, 'mill_rolled', 0x7e8690, 0x9ea8b4, 0x525861, {
    grainStrength: 0.64, streakDensity: 1.5, pitDensity: 0.44, roughMin: 0.24, roughMax: 0.48, metalMin: 0.84, metalMax: 0.94, bumpContrast: 0.58, uvScale: 0.84,
  }),
  aluminum_7075: makeRecipe('aluminum_7075', 1043, 'cnc_toolpath', 0xc2cbd4, 0xdfe7f0, 0x97a2ad, {
    grainStrength: 0.54, streakDensity: 2.3, pitDensity: 0.06, roughMin: 0.16, roughMax: 0.32, metalMin: 0.88, metalMax: 0.96, bumpContrast: 0.5, uvScale: 0.76,
  }),
  brass_c360: makeRecipe('brass_c360', 1049, 'linear_brush', 0xc89d54, 0xe8c982, 0x8f6b2f, {
    grainStrength: 0.58, streakDensity: 1.75, pitDensity: 0.16, roughMin: 0.16, roughMax: 0.34, metalMin: 0.9, metalMax: 0.99, bumpContrast: 0.48, uvScale: 0.8,
  }),
  phosphor_bronze: makeRecipe('phosphor_bronze', 1055, 'satined_alloy', 0xa87648, 0xd4a168, 0x6e4727, {
    grainStrength: 0.62, streakDensity: 1.4, pitDensity: 0.22, roughMin: 0.18, roughMax: 0.38, metalMin: 0.88, metalMax: 0.97, bumpContrast: 0.52, uvScale: 0.82,
  }),
  lead_antimony: makeRecipe('lead_antimony', 1061, 'lead_matte', 0x5c626b, 0x7a818c, 0x383d45, {
    grainStrength: 0.68, pitDensity: 0.78, roughMin: 0.44, roughMax: 0.74, metalMin: 0.6, metalMax: 0.84, bumpContrast: 0.72, uvScale: 0.92,
  }),
  tool_steel_d2: makeRecipe('tool_steel_d2', 1067, 'carbide_speckle', 0x6f7782, 0x98a2b0, 0x454b54, {
    grainStrength: 0.6, streakDensity: 1.6, pitDensity: 0.58, roughMin: 0.18, roughMax: 0.36, metalMin: 0.88, metalMax: 0.97, bumpContrast: 0.54, uvScale: 0.9,
  }),
  stainless_316l: makeRecipe('stainless_316l', 1073, 'linear_brush', 0xced4da, 0xeef2f6, 0x9da6b0, {
    grainStrength: 0.48, streakDensity: 2.5, pitDensity: 0.05, roughMin: 0.13, roughMax: 0.28, metalMin: 0.92, metalMax: 0.99, bumpContrast: 0.4, uvScale: 0.86,
  }),
  chromium_pure: makeRecipe('chromium_pure', 1079, 'mirror_wave', 0xdce4ed, 0xf7fbff, 0x9ec0de, {
    grainStrength: 0.42, streakDensity: 1.2, pitDensity: 0.02, roughMin: 0.05, roughMax: 0.16, metalMin: 0.97, metalMax: 1.0, bumpContrast: 0.24, uvScale: 0.72,
  }),
  nickel_200: makeRecipe('nickel_200', 1085, 'mill_rolled', 0xd4cfc4, 0xebe6db, 0xa39e93, {
    grainStrength: 0.5, streakDensity: 1.8, pitDensity: 0.14, roughMin: 0.14, roughMax: 0.3, metalMin: 0.91, metalMax: 0.98, bumpContrast: 0.38, uvScale: 0.84,
  }),
  beryllium_copper: makeRecipe('beryllium_copper', 1091, 'cnc_toolpath', 0xd1945a, 0xf2bf86, 0x8f5b2e, {
    grainStrength: 0.58, streakDensity: 2.1, pitDensity: 0.12, roughMin: 0.14, roughMax: 0.3, metalMin: 0.91, metalMax: 0.99, bumpContrast: 0.48, uvScale: 0.78,
  }),
  copper_c110: makeRecipe('copper_c110', 1097, 'satined_alloy', 0xc2704a, 0xe89c72, 0x823e22, {
    grainStrength: 0.62, streakDensity: 1.65, pitDensity: 0.24, roughMin: 0.16, roughMax: 0.36, metalMin: 0.9, metalMax: 0.99, bumpContrast: 0.48, uvScale: 0.82,
  }),
  cobalt_chrome: makeRecipe('cobalt_chrome', 1103, 'crystal_facet', 0xbac4cf, 0xe4eef7, 0x7a8ca0, {
    grainStrength: 0.54, streakDensity: 1.4, pitDensity: 0.18, roughMin: 0.1, roughMax: 0.24, metalMin: 0.94, metalMax: 0.99, bumpContrast: 0.42, uvScale: 0.88,
  }),
  silver_925: makeRecipe('silver_925', 1109, 'mirror_wave', 0xe8ebf0, 0xffffff, 0xbec5cf, {
    grainStrength: 0.38, streakDensity: 0.95, pitDensity: 0.04, roughMin: 0.05, roughMax: 0.18, metalMin: 0.96, metalMax: 1.0, bumpContrast: 0.22, uvScale: 0.7,
  }),
  titanium_grade5: makeRecipe('titanium_grade5', 1117, 'bead_blasted', 0x8d959e, 0xb4c2d0, 0x626b75, {
    grainStrength: 0.56, pitDensity: 0.52, roughMin: 0.2, roughMax: 0.38, metalMin: 0.88, metalMax: 0.96, bumpContrast: 0.48, uvScale: 0.96,
  }),
  invar_36: makeRecipe('invar_36', 1123, 'radial_lathe', 0x9aa0a6, 0xc2cbd4, 0x697078, {
    grainStrength: 0.5, streakDensity: 2.6, pitDensity: 0.06, roughMin: 0.15, roughMax: 0.3, metalMin: 0.9, metalMax: 0.97, bumpContrast: 0.4, uvScale: 0.84,
  }),
  tantalum_pure: makeRecipe('tantalum_pure', 1129, 'crystal_facet', 0x6a7482, 0x98a8bd, 0x414954, {
    grainStrength: 0.62, pitDensity: 0.36, roughMin: 0.18, roughMax: 0.36, metalMin: 0.88, metalMax: 0.97, bumpContrast: 0.54, uvScale: 0.9,
  }),
  molybdenum_pure: makeRecipe('molybdenum_pure', 1135, 'mill_rolled', 0x8a9199, 0xb8c2cc, 0x5c636b, {
    grainStrength: 0.58, streakDensity: 2.2, pitDensity: 0.28, roughMin: 0.16, roughMax: 0.34, metalMin: 0.9, metalMax: 0.98, bumpContrast: 0.48, uvScale: 0.86,
  }),
  tungsten_alloy: makeRecipe('tungsten_alloy', 1141, 'sintered_pebble', 0x4b5159, 0x767f8c, 0x2a2e33, {
    grainStrength: 0.72, pitDensity: 0.72, roughMin: 0.22, roughMax: 0.46, metalMin: 0.84, metalMax: 0.96, bumpContrast: 0.68, uvScale: 0.94,
  }),
  inconel_718: makeRecipe('inconel_718', 1147, 'turbine_swirl', 0x7c838a, 0xb89d72, 0x4b5159, {
    grainStrength: 0.64, streakDensity: 1.7, pitDensity: 0.26, roughMin: 0.16, roughMax: 0.34, metalMin: 0.89, metalMax: 0.97, bumpContrast: 0.52, uvScale: 0.78,
  }),
  gold_18k: makeRecipe('gold_18k', 1153, 'mirror_wave', 0xe6be5a, 0xfff0b3, 0xb08628, {
    grainStrength: 0.46, streakDensity: 1.15, pitDensity: 0.04, roughMin: 0.06, roughMax: 0.19, metalMin: 0.97, metalMax: 1.0, bumpContrast: 0.26, uvScale: 0.74,
  }),
  zirconia_ceramic: makeRecipe('zirconia_ceramic', 1159, 'porcelain_glaze', 0xd9dee6, 0xf7f9fc, 0xb2bcc9, {
    grainStrength: 0.38, pitDensity: 0.12, roughMin: 0.08, roughMax: 0.2, metalMin: 0.08, metalMax: 0.22, bumpContrast: 0.22, uvScale: 0.85,
  }),
  platinum_950: makeRecipe('platinum_950', 1165, 'satined_alloy', 0xdce0e5, 0xfafcff, 0xa8b0ba, {
    grainStrength: 0.42, streakDensity: 1.6, pitDensity: 0.04, roughMin: 0.07, roughMax: 0.2, metalMin: 0.96, metalMax: 1.0, bumpContrast: 0.26, uvScale: 0.76,
  }),
  rhenium_pure: makeRecipe('rhenium_pure', 1171, 'sintered_pebble', 0x9aa3ad, 0xcad6e3, 0x67707a, {
    grainStrength: 0.62, pitDensity: 0.48, roughMin: 0.12, roughMax: 0.28, metalMin: 0.92, metalMax: 0.99, bumpContrast: 0.5, uvScale: 0.92,
  }),
  carbon_titanium: makeRecipe('carbon_titanium', 1177, 'carbon_weave', 0x262a31, 0x4ba3c3, 0x16191e, {
    grainStrength: 0.75, roughMin: 0.22, roughMax: 0.48, metalMin: 0.3, metalMax: 0.65, bumpContrast: 0.7, uvScale: 0.92,
  }),
  iridium_pure: makeRecipe('iridium_pure', 1183, 'crystal_facet', 0xc2ccd6, 0xeef7ff, 0x7a96b0, {
    grainStrength: 0.58, pitDensity: 0.22, roughMin: 0.08, roughMax: 0.22, metalMin: 0.95, metalMax: 1.0, bumpContrast: 0.42, uvScale: 0.88,
  }),
  osmium_pure: makeRecipe('osmium_pure', 1189, 'crystal_facet', 0x6f8fa8, 0xbbe0ff, 0x3b5870, {
    grainStrength: 0.68, pitDensity: 0.3, roughMin: 0.06, roughMax: 0.2, metalMin: 0.96, metalMax: 1.0, bumpContrast: 0.46, uvScale: 0.84,
  }),
  metaglass_amorphous: makeRecipe('metaglass_amorphous', 1195, 'metaglass_flow', 0x6f7f94, 0x9cd3e8, 0x3c4d63, {
    grainStrength: 0.65, roughMin: 0.05, roughMax: 0.18, metalMin: 0.94, metalMax: 1.0, bumpContrast: 0.35, uvScale: 0.45,
  }),
  chronos_lattice: makeRecipe('chronos_lattice', 1201, 'chronos_lattice', 0x3b4454, 0xf2b55c, 0x1f252e, {
    grainStrength: 0.85, roughMin: 0.05, roughMax: 0.26, metalMin: 0.9, metalMax: 1.0, bumpContrast: 0.85, uvScale: 0.56,
  }),
};

/**
 * Dedicated, uniquely seeded procedural texture recipe for EVERY bearing core.
 * Guarantees every bearing core renders its own distinct surface texture on every graphics tier.
 */
export const BEARING_TEXTURE_RECIPES: Record<string, MaterialTextureRecipe> = {
  eq_br_rusted: makeRecipe('eq_br_rusted', 2001, 'rust_oxide', 0x9e4b22, 0xc76428, 0x4f2917, {
    grainStrength: 1.0, pitDensity: 0.92, roughMin: 0.42, roughMax: 0.95, metalMin: 0.02, metalMax: 0.82, bumpContrast: 0.95, uvScale: 0.72,
  }),
  eq_br_cast_iron: makeRecipe('eq_br_cast_iron', 2007, 'graphite_flake', 0x52565c, 0x767c85, 0x2c2f33, {
    grainStrength: 0.78, pitDensity: 0.85, roughMin: 0.38, roughMax: 0.68, metalMin: 0.6, metalMax: 0.86, bumpContrast: 0.76, uvScale: 0.92,
  }),
  eq_br_brass: makeRecipe('eq_br_brass', 2013, 'radial_lathe', 0xc89d54, 0xf0d28c, 0x8a6428, {
    grainStrength: 0.6, streakDensity: 2.3, pitDensity: 0.14, roughMin: 0.13, roughMax: 0.29, metalMin: 0.92, metalMax: 0.99, bumpContrast: 0.48, uvScale: 0.82,
  }),
  eq_br_bronze: makeRecipe('eq_br_bronze', 2019, 'satined_alloy', 0xa87648, 0xdba86e, 0x6b4523, {
    grainStrength: 0.64, streakDensity: 1.9, pitDensity: 0.2, roughMin: 0.16, roughMax: 0.34, metalMin: 0.9, metalMax: 0.98, bumpContrast: 0.5, uvScale: 0.84,
  }),
  eq_br_chrome: makeRecipe('eq_br_chrome', 2025, 'radial_lathe', 0xcfd6de, 0xf2f7fc, 0x9aa4b0, {
    grainStrength: 0.48, streakDensity: 2.8, pitDensity: 0.04, roughMin: 0.06, roughMax: 0.18, metalMin: 0.96, metalMax: 1.0, bumpContrast: 0.34, uvScale: 0.86,
  }),
  eq_br_copper: makeRecipe('eq_br_copper', 2031, 'radial_lathe', 0xc2704a, 0xf0a67c, 0x7d3a1f, {
    grainStrength: 0.64, streakDensity: 2.2, pitDensity: 0.18, roughMin: 0.13, roughMax: 0.3, metalMin: 0.92, metalMax: 0.99, bumpContrast: 0.46, uvScale: 0.82,
  }),
  eq_br_stainless_440c: makeRecipe('eq_br_stainless_440c', 2037, 'linear_brush', 0xcfd6de, 0xf0f5fa, 0x98a2ad, {
    grainStrength: 0.5, streakDensity: 2.6, pitDensity: 0.06, roughMin: 0.09, roughMax: 0.22, metalMin: 0.94, metalMax: 0.99, bumpContrast: 0.36, uvScale: 0.86,
  }),
  eq_br_aluminum: makeRecipe('eq_br_aluminum', 2043, 'cnc_toolpath', 0xbac4cf, 0xe4edf7, 0x8996a3, {
    grainStrength: 0.56, streakDensity: 2.4, pitDensity: 0.08, roughMin: 0.14, roughMax: 0.29, metalMin: 0.88, metalMax: 0.96, bumpContrast: 0.46, uvScale: 0.78,
  }),
  eq_br_stainless_316l: makeRecipe('eq_br_stainless_316l', 2049, 'satined_alloy', 0xd6dde5, 0xf5f9fc, 0x9fb0c2, {
    grainStrength: 0.48, streakDensity: 2.2, pitDensity: 0.06, roughMin: 0.1, roughMax: 0.24, metalMin: 0.94, metalMax: 0.99, bumpContrast: 0.36, uvScale: 0.84,
  }),
  eq_br_m50_tool: makeRecipe('eq_br_m50_tool', 2055, 'carbide_speckle', 0x7f8894, 0xadb8c4, 0x4c545e, {
    grainStrength: 0.62, streakDensity: 2.1, pitDensity: 0.46, roughMin: 0.11, roughMax: 0.26, metalMin: 0.92, metalMax: 0.98, bumpContrast: 0.48, uvScale: 0.9,
  }),
  eq_br_nickel_monel: makeRecipe('eq_br_nickel_monel', 2061, 'mill_rolled', 0xc4bfb2, 0xe6e1d5, 0x8e887a, {
    grainStrength: 0.54, streakDensity: 2.0, pitDensity: 0.18, roughMin: 0.13, roughMax: 0.28, metalMin: 0.91, metalMax: 0.98, bumpContrast: 0.42, uvScale: 0.84,
  }),
  eq_br_hybrid: makeRecipe('eq_br_hybrid', 2067, 'radial_lathe', 0x3b444e, 0x6a7685, 0x1b2026, {
    grainStrength: 0.58, streakDensity: 2.5, pitDensity: 0.1, roughMin: 0.08, roughMax: 0.22, metalMin: 0.72, metalMax: 0.94, bumpContrast: 0.36, uvScale: 0.86,
  }),
  eq_br_titanium: makeRecipe('eq_br_titanium', 2073, 'bead_blasted', 0x8d959e, 0xb8c8d9, 0x5c6670, {
    grainStrength: 0.56, pitDensity: 0.48, roughMin: 0.15, roughMax: 0.3, metalMin: 0.9, metalMax: 0.97, bumpContrast: 0.46, uvScale: 0.94,
  }),
  eq_br_cobalt_chrome: makeRecipe('eq_br_cobalt_chrome', 2079, 'crystal_facet', 0xbac4cf, 0xe8f2fc, 0x76899e, {
    grainStrength: 0.54, pitDensity: 0.16, roughMin: 0.07, roughMax: 0.2, metalMin: 0.95, metalMax: 1.0, bumpContrast: 0.38, uvScale: 0.88,
  }),
  eq_br_silver: makeRecipe('eq_br_silver', 2085, 'mirror_wave', 0xebeef2, 0xffffff, 0xc0c6cf, {
    grainStrength: 0.4, streakDensity: 1.1, pitDensity: 0.04, roughMin: 0.05, roughMax: 0.16, metalMin: 0.97, metalMax: 1.0, bumpContrast: 0.22, uvScale: 0.72,
  }),
  eq_br_inconel: makeRecipe('eq_br_inconel', 2091, 'turbine_swirl', 0x7c838a, 0xc4a46f, 0x454b52, {
    grainStrength: 0.66, streakDensity: 2.0, pitDensity: 0.22, roughMin: 0.13, roughMax: 0.28, metalMin: 0.91, metalMax: 0.98, bumpContrast: 0.5, uvScale: 0.8,
  }),
  eq_br_full_ceramic: makeRecipe('eq_br_full_ceramic', 2097, 'porcelain_glaze', 0xe2e6ec, 0xffffff, 0xb8c2cf, {
    grainStrength: 0.38, pitDensity: 0.08, roughMin: 0.06, roughMax: 0.16, metalMin: 0.05, metalMax: 0.18, bumpContrast: 0.2, uvScale: 0.86,
  }),
  eq_br_invar: makeRecipe('eq_br_invar', 2103, 'radial_lathe', 0x9aa0a6, 0xc8d2db, 0x626b75, {
    grainStrength: 0.52, streakDensity: 2.9, pitDensity: 0.05, roughMin: 0.11, roughMax: 0.24, metalMin: 0.92, metalMax: 0.98, bumpContrast: 0.38, uvScale: 0.85,
  }),
  eq_br_gold: makeRecipe('eq_br_gold', 2109, 'radial_lathe', 0xe6be5a, 0xfff0ad, 0xab8226, {
    grainStrength: 0.5, streakDensity: 2.2, pitDensity: 0.05, roughMin: 0.06, roughMax: 0.18, metalMin: 0.97, metalMax: 1.0, bumpContrast: 0.28, uvScale: 0.78,
  }),
  eq_br_tungsten_carbide: makeRecipe('eq_br_tungsten_carbide', 2115, 'sintered_pebble', 0x4b5159, 0x7e8794, 0x262a30, {
    grainStrength: 0.68, pitDensity: 0.64, roughMin: 0.07, roughMax: 0.2, metalMin: 0.9, metalMax: 0.98, bumpContrast: 0.48, uvScale: 0.94,
  }),
  eq_br_platinum: makeRecipe('eq_br_platinum', 2121, 'mirror_wave', 0xdce0e5, 0xfcfdff, 0xa2acb8, {
    grainStrength: 0.42, streakDensity: 1.4, pitDensity: 0.04, roughMin: 0.05, roughMax: 0.16, metalMin: 0.97, metalMax: 1.0, bumpContrast: 0.22, uvScale: 0.74,
  }),
  eq_br_maglev: makeRecipe('eq_br_maglev', 2127, 'cnc_toolpath', 0x4b93b8, 0x89d6fa, 0x1a445c, {
    grainStrength: 0.72, streakDensity: 2.6, pitDensity: 0.1, roughMin: 0.1, roughMax: 0.26, metalMin: 0.88, metalMax: 0.97, bumpContrast: 0.56, uvScale: 0.8,
  }),
  eq_br_osmium: makeRecipe('eq_br_osmium', 2133, 'crystal_facet', 0x6f8fa8, 0xc2e3ff, 0x365269, {
    grainStrength: 0.68, pitDensity: 0.28, roughMin: 0.05, roughMax: 0.18, metalMin: 0.96, metalMax: 1.0, bumpContrast: 0.44, uvScale: 0.84,
  }),
  eq_br_chronos: makeRecipe('eq_br_chronos', 2139, 'chronos_lattice', 0x4a3d24, 0xf5c86b, 0x1f1b12, {
    grainStrength: 0.88, roughMin: 0.05, roughMax: 0.22, metalMin: 0.92, metalMax: 1.0, bumpContrast: 0.82, uvScale: 0.56,
  }),
};
