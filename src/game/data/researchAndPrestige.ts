import {
  ChallengeDef,
  MilestoneDef,
  PrestigeTierDef,
  PrestigeUpgradeDef,
  ResearchNodeDef,
  SpinTechniqueDef,
} from '../types';

export const SPIN_TECHNIQUES: SpinTechniqueDef[] = [
  {
    id: 'gentle',
    name: 'Gentle Flick',
    keyHint: '1',
    torqueMult: 0.72,
    stabilityBonus: 8,
    heatMult: 0.55,
    wearMult: 0.5,
    reverse: false,
    description: 'Light controlled push ideal for ASMR listening and minimal bearing wear.',
  },
  {
    id: 'precision',
    name: 'Precision Pull',
    keyHint: '2',
    torqueMult: 1.0,
    stabilityBonus: 4,
    heatMult: 0.85,
    wearMult: 0.78,
    reverse: false,
    description: 'Balanced radial draw yielding clean high stability and strong spin points.',
  },
  {
    id: 'power',
    name: 'Power Snap',
    keyHint: '3',
    torqueMult: 1.48,
    stabilityBonus: -5,
    heatMult: 1.45,
    wearMult: 1.38,
    reverse: false,
    description: 'Explosive finger snap maximizing peak RPM at higher heat and wear cost.',
  },
  {
    id: 'reverse',
    name: 'Reverse Spin',
    keyHint: '4',
    torqueMult: 1.05,
    stabilityBonus: 2,
    heatMult: 0.9,
    wearMult: 0.85,
    reverse: true,
    description: 'Counter-clockwise launch evens directional raceway wear.',
  },
  {
    id: 'burst',
    name: 'Burst Pulse',
    keyHint: '5',
    torqueMult: 1.82,
    stabilityBonus: -9,
    heatMult: 1.9,
    wearMult: 1.75,
    reverse: false,
    description: 'Aggressive two-finger impulse pushing bearing RPM to its absolute ceiling.',
  },
];

export const RESEARCH_NODES: ResearchNodeDef[] = [
  // Tribology (6)
  { id: 'res_tri_1', branch: 'tribology', name: 'Stribeck Curve Mapping', description: 'Characterizes mixed-to-hydrodynamic friction transitions across RPM.', cost: 12, prerequisites: [], effect: { frictionMul: 0.9, researchMul: 1.15 } },
  { id: 'res_tri_2', branch: 'tribology', name: 'Surface Asperity Modeling', description: 'Quantifies micro-peak fatigue inside low-cost steel races.', cost: 32, prerequisites: ['res_tri_1'], effect: { durabilityMul: 1.25, frictionMul: 0.92 } },
  { id: 'res_tri_3', branch: 'tribology', name: 'Elastohydrodynamic Films', description: 'Optimizes oil thickness at peak Hertzian contact pressure.', cost: 75, prerequisites: ['res_tri_2'], effect: { viscousDragMul: 0.85, heatGenMul: 0.88 } },
  { id: 'res_tri_4', branch: 'tribology', name: 'Dry Solid-Lubricant Lattices', description: 'Models lamellar shear planes in PTFE and tungsten disulfide.', cost: 160, prerequisites: ['res_tri_3'], effect: { frictionMul: 0.86, viscousDragMul: 0.86 } },
  { id: 'res_tri_5', branch: 'tribology', name: 'Superlubricity Regimes', description: 'Incommensurate atomic alignment suppresses sliding resistance.', cost: 340, prerequisites: ['res_tri_4'], effect: { frictionMul: 0.78, spinPointMul: 1.35 } },
  { id: 'res_tri_6', branch: 'tribology', name: 'Zero-Wear Contact Theory', description: 'Stabilizes boundary chemistry for near-immortal bearings.', cost: 720, prerequisites: ['res_tri_5'], minPrestige: 1, effect: { durabilityMul: 2.2, autoRepairPerSec: 0.25 } },

  // Metallurgy (6)
  { id: 'res_met_1', branch: 'metallurgy', name: 'Alloy Density Profiling', description: 'Optimizes rim-mass material selection for angular momentum.', cost: 15, prerequisites: [], effect: { inertiaMul: 1.06, materialMul: 1.2 } },
  { id: 'res_met_2', branch: 'metallurgy', name: 'Residual Stress Relief', description: 'Eliminates hidden warp from machining and casting.', cost: 38, prerequisites: ['res_met_1'], effect: { imbalanceMul: 0.86, stabilityAdd: 3.0 } },
  { id: 'res_met_3', branch: 'metallurgy', name: 'Thermal Expansion Pairing', description: 'Matches inner/outer race coefficients to hold clearance.', cost: 88, prerequisites: ['res_met_2'], effect: { clearanceStability: 0.16, thermalDissipationMul: 1.2 } },
  { id: 'res_met_4', branch: 'metallurgy', name: 'Sintered Ceramic Composites', description: 'Advances dense ceramic-metal hybrid manufacturing.', cost: 185, prerequisites: ['res_met_3'], effect: { materialMul: 1.45, inertiaMul: 1.09, durabilityMul: 1.25 } },
  { id: 'res_met_5', branch: 'metallurgy', name: 'Bulk Metallic Glass Casting', description: 'Produces grain-free alloys with extraordinary elastic recovery.', cost: 390, prerequisites: ['res_met_4'], effect: { stabilityAdd: 6.0, frictionMul: 0.86, spinPointMul: 1.3 } },
  { id: 'res_met_6', branch: 'metallurgy', name: 'Vacuum-Lattice Synthesis', description: 'Unlocks metamaterial densities beyond classical alloys.', cost: 850, prerequisites: ['res_met_5'], minPrestige: 1, effect: { inertiaMul: 1.18, materialMul: 1.75, spinPointMul: 1.5 } },

  // Aerodynamics (6)
  { id: 'res_aer_1', branch: 'aerodynamics', name: 'Boundary Layer Smoke Study', description: 'Reveals wasteful wake eddies behind flat arm faces.', cost: 14, prerequisites: [], effect: { aeroDragMul: 0.9, spinPointMul: 1.08 } },
  { id: 'res_aer_2', branch: 'aerodynamics', name: 'Tip Vortex Suppression', description: 'Shapes outer radii to trim parasitic drag torque.', cost: 36, prerequisites: ['res_aer_1'], effect: { aeroDragMul: 0.88, maxRpmBonus: 600 } },
  { id: 'res_aer_3', branch: 'aerodynamics', name: 'Micro-Roughness Air Trip', description: 'Reduces pressure separation during mid-RPM coast.', cost: 82, prerequisites: ['res_aer_2'], effect: { aeroDragMul: 0.86, acousticClarity: 0.1 } },
  { id: 'res_aer_4', branch: 'aerodynamics', name: 'Shrouded Disk Flow', description: 'Approximates enclosed disc air shear around multi-arm bodies.', cost: 175, prerequisites: ['res_aer_3'], effect: { aeroDragMul: 0.82, maxRpmBonus: 1400 } },
  { id: 'res_aer_5', branch: 'aerodynamics', name: 'Low-Pressure Slipstream', description: 'Minimizes air density drag immediately adjacent to arms.', cost: 370, prerequisites: ['res_aer_4'], effect: { aeroDragMul: 0.78, spinPointMul: 1.28 } },
  { id: 'res_aer_6', branch: 'aerodynamics', name: 'Near-Vacuum Aero Envelope', description: 'Models idealized zero-turbulence fluid boundary.', cost: 790, prerequisites: ['res_aer_5'], minPrestige: 1, effect: { aeroDragMul: 0.68, maxRpmBonus: 3200 } },

  // Acoustics (6)
  { id: 'res_aco_1', branch: 'acoustics', name: 'Ball-Pass Frequency Analysis', description: 'Isolates crisp tonal harmonics from rough grinding chatter.', cost: 16, prerequisites: [], effect: { acousticClarity: 0.15, researchMul: 1.18 } },
  { id: 'res_aco_2', branch: 'acoustics', name: 'Resonator Cavity Tuning', description: 'Transforms bearing hub into an organic ASMR chamber.', cost: 42, prerequisites: ['res_aco_1'], effect: { acousticClarity: 0.22, vibrationMul: 0.9 } },
  { id: 'res_aco_3', branch: 'acoustics', name: 'Harmonic Damping Curves', description: 'Cuts shrill fatigue frequencies above 3,000 RPM.', cost: 92, prerequisites: ['res_aco_2'], effect: { vibrationMul: 0.82, stabilityAdd: 3.0, researchMul: 1.22 } },
  { id: 'res_aco_4', branch: 'acoustics', name: 'Binaural Spin Mapping', description: 'Extracts extra engineering telemetry from pure tone stability.', cost: 195, prerequisites: ['res_aco_3'], effect: { researchMul: 1.4, acousticClarity: 0.28 } },
  { id: 'res_aco_5', branch: 'acoustics', name: 'Standing-Wave Cancellation', description: 'Self-silences chassis buzz via phase-opposed geometry.', cost: 410, prerequisites: ['res_aco_4'], effect: { vibrationMul: 0.72, frictionMul: 0.9, spinPointMul: 1.25 } },
  { id: 'res_aco_6', branch: 'acoustics', name: 'Pure-Tone Harmonic Stillness', description: 'Sings like a tuned crystal bell while turning for ages.', cost: 820, prerequisites: ['res_aco_5'], minPrestige: 1, effect: { acousticClarity: 0.5, researchMul: 1.65, spinPointMul: 1.35 } },

  // Quantum / Experimental (6)
  { id: 'res_qnt_1', branch: 'quantum', name: 'Diamagnetic Gap Theory', description: 'Explores passive pyrolytic lift assisting bearing races.', cost: 110, prerequisites: ['res_tri_2', 'res_met_2'], effect: { frictionMul: 0.86, stabilityAdd: 4.0 } },
  { id: 'res_qnt_2', branch: 'quantum', name: 'Flux-Pinned Axis Modeling', description: 'Stabilizes rotor orientation against external tilt forces.', cost: 240, prerequisites: ['res_qnt_1'], effect: { imbalanceMul: 0.74, stabilityAdd: 6.0 } },
  { id: 'res_qnt_3', branch: 'quantum', name: 'Phonon-Loss Suppression', description: 'Limits vibration energy converting into useless bearing heat.', cost: 460, prerequisites: ['res_qnt_2'], effect: { heatGenMul: 0.72, thermalDissipationMul: 1.4 } },
  { id: 'res_qnt_4', branch: 'quantum', name: 'Coherent Flywheel Coupling', description: 'Amplifies momentum yield across all prestige technologies.', cost: 880, prerequisites: ['res_qnt_3'], minPrestige: 1, effect: { inertiaMul: 1.15, spinPointMul: 1.6 } },
  { id: 'res_qnt_5', branch: 'quantum', name: 'Casimir-Scale Clearance', description: 'Pushes micro-tolerances into theoretical fiction.', cost: 1500, prerequisites: ['res_qnt_4'], minPrestige: 2, effect: { frictionMul: 0.72, viscousDragMul: 0.72 } },
  { id: 'res_qnt_6', branch: 'quantum', name: 'Perpetual Spin Hypothesis', description: 'Approaches the outer horizon of simulated spin endurance.', cost: 2600, prerequisites: ['res_qnt_5'], minPrestige: 3, effect: { frictionMul: 0.62, viscousDragMul: 0.62, aeroDragMul: 0.76, spinPointMul: 2.5 } },
];

export const PRESTIGE_TIERS: PrestigeTierDef[] = [
  {
    tier: 1, name: 'Calibration Reset I', minLifetimeSpinPoints: 25000, tokenRewardBase: 3,
    description: 'Retire your workshop bench, retain discoveries, and establish a Precision Metrology Lab.',
    unlocks: 'Unlocks Zero-Loss Frontier bearing family (T1-T4), Singular Equipment & Endgame Evolutions.',
    permanentBonus: { spinPointMul: 1.6, researchMul: 1.35, materialMul: 1.3, frictionMul: 0.88 },
  },
  {
    tier: 2, name: 'Cryo-Lab Ascension II', minLifetimeSpinPoints: 180000, tokenRewardBase: 8,
    description: 'Upgrade the entire laboratory into a temperature-stabilized vacuum metrology suite.',
    unlocks: 'Unlocks Topological Super-Lube, Harmonic Harvester & Quantum-Lattice Evolutions.',
    permanentBonus: { spinPointMul: 2.4, researchMul: 1.85, materialMul: 1.75, frictionMul: 0.78, stabilityAdd: 8 },
  },
  {
    tier: 3, name: 'Harmonic Observatory III', minLifetimeSpinPoints: 1200000, tokenRewardBase: 18,
    description: 'Transition from classical mechanics into precision acoustic and diamagnetic mastery.',
    unlocks: 'Unlocks Relativistic Balance, Infinite-Q Race & Perpetual Spin Research.',
    permanentBonus: { spinPointMul: 3.8, researchMul: 2.6, materialMul: 2.4, frictionMul: 0.68, aeroDragMul: 0.84, stabilityAdd: 14 },
  },
  {
    tier: 4, name: 'Zero-Entropy Foundry IV', minLifetimeSpinPoints: 8000000, tokenRewardBase: 35,
    description: 'Synthesize materials immune to micro-creep, heat buildup, and air shear.',
    unlocks: 'Unlocks Perpetual-Horizon Bearing apex node.',
    permanentBonus: { spinPointMul: 6.2, researchMul: 3.8, materialMul: 3.6, frictionMul: 0.58, aeroDragMul: 0.75, stabilityAdd: 22 },
  },
  {
    tier: 5, name: 'Chronos Singularity V', minLifetimeSpinPoints: 50000000, tokenRewardBase: 70,
    description: 'Cross the theoretical threshold where a single flick coasts across epochs.',
    unlocks: 'Ultimate laboratory mastery bonus.',
    permanentBonus: { spinPointMul: 10.0, researchMul: 5.5, materialMul: 5.2, frictionMul: 0.48, aeroDragMul: 0.68, stabilityAdd: 30 },
  },
];

export const PRESTIGE_UPGRADES: PrestigeUpgradeDef[] = [
  { id: 'pr_friction', name: 'Permanent Race Polish', description: 'Permanently slashes rolling friction across every bearing generation.', baseCost: 1, costGrowth: 1.8, maxLevel: 10, minPrestigeTier: 1, effectPerLevel: { frictionMul: 0.86 } },
  { id: 'pr_points', name: 'Metrology Prestige Multiplier', description: 'Multiplies Spin Points earned from every revolution.', baseCost: 1, costGrowth: 1.75, maxLevel: 15, minPrestigeTier: 1, effectPerLevel: { spinPointMul: 1.38 } },
  { id: 'pr_research', name: 'Automated Data Synthesis', description: 'Multiplies Research Data generated during spins.', baseCost: 1, costGrowth: 1.7, maxLevel: 12, minPrestigeTier: 1, effectPerLevel: { researchMul: 1.32 } },
  { id: 'pr_materials', name: 'Foundry Material Yield', description: 'Boosts Engineering Materials recovered on spin milestones.', baseCost: 1, costGrowth: 1.75, maxLevel: 12, minPrestigeTier: 1, effectPerLevel: { materialMul: 1.35 } },
  { id: 'pr_inertia', name: 'Angular Momentum Scaling', description: 'Increases effective flywheel inertia of every body configuration.', baseCost: 2, costGrowth: 1.9, maxLevel: 8, minPrestigeTier: 1, effectPerLevel: { inertiaMul: 1.14 } },
  { id: 'pr_torque', name: 'Kinetic Launch Calibration', description: 'Stronger manual flicks with lower heat penalty.', baseCost: 2, costGrowth: 1.8, maxLevel: 8, minPrestigeTier: 1, effectPerLevel: { spinTorqueMul: 1.18, heatGenMul: 0.9 } },
  { id: 'pr_repair', name: 'Micro-Self-Repair Nanobots', description: 'Continuously restores bearing and mechanical condition.', baseCost: 2, costGrowth: 2.0, maxLevel: 6, minPrestigeTier: 1, effectPerLevel: { autoRepairPerSec: 0.45, durabilityMul: 1.25 } },
  { id: 'pr_stability', name: 'Axiomatic Balance Lock', description: 'Permanent stability and imbalance reduction from spin one.', baseCost: 3, costGrowth: 2.0, maxLevel: 8, minPrestigeTier: 2, effectPerLevel: { stabilityAdd: 5.0, imbalanceMul: 0.85 } },
  { id: 'pr_aero', name: 'Boundary Vacuum Aura', description: 'Reduces ambient aerodynamic drag everywhere.', baseCost: 3, costGrowth: 2.1, maxLevel: 6, minPrestigeTier: 2, effectPerLevel: { aeroDragMul: 0.86 } },
  { id: 'pr_rpm', name: 'Overspeed Governor Unlock', description: 'Raises safe rotational speed ceiling significantly.', baseCost: 4, costGrowth: 2.0, maxLevel: 6, minPrestigeTier: 2, effectPerLevel: { maxRpmBonus: 2500 } },
  { id: 'pr_viscous', name: 'Zero-Shear Core Heritage', description: 'Cuts viscous bearing drag permanently across resets.', baseCost: 5, costGrowth: 2.2, maxLevel: 6, minPrestigeTier: 3, effectPerLevel: { viscousDragMul: 0.8 } },
  { id: 'pr_acoustic', name: 'Harmonic Resonance Mastery', description: 'Elevates ASMR harmonic purity and bonus earnings.', baseCost: 5, costGrowth: 2.2, maxLevel: 5, minPrestigeTier: 3, effectPerLevel: { acousticClarity: 0.35, spinPointMul: 1.5, researchMul: 1.25 } },
];

export const CHALLENGES: ChallengeDef[] = [
  { id: 'ch_first_minute', name: 'One-Minute Coast', description: 'Sustain a single continuous spin for 60 seconds.', targetType: 'duration', targetValue: 60, rewardTokens: 1, rewardMaterials: 25 },
  { id: 'ch_three_minute', name: 'Three-Minute Endurance', description: 'Keep the spinner turning for 180 seconds on one flick.', targetType: 'duration', targetValue: 180, rewardTokens: 3, rewardMaterials: 80 },
  { id: 'ch_high_rpm', name: 'Five-Thousand Club', description: 'Reach 5,000 RPM in a single spin.', targetType: 'rpm', targetValue: 5000, rewardTokens: 2, rewardMaterials: 50 },
  { id: 'ch_ten_k', name: 'Mach-Tone Spinner', description: 'Reach 10,000 RPM peak angular speed.', targetType: 'rpm', targetValue: 10000, rewardTokens: 5, rewardMaterials: 140 },
  { id: 'ch_perfect_stability', name: 'Glass Stillness', description: 'Achieve 96% stability while spinning above 1,000 RPM.', targetType: 'stability', targetValue: 96, rewardTokens: 2, rewardMaterials: 60 },
];

export const MILESTONES: MilestoneDef[] = [
  { id: 'ms_spin_1', name: 'First Rotation', description: 'Complete your first manual spin.', checkKey: 'totalSpins', threshold: 1, rewardCurrency: 'spinPoints', rewardAmount: 25 },
  { id: 'ms_spin_10', name: 'Warming Up', description: 'Perform 10 manual spins.', checkKey: 'totalSpins', threshold: 10, rewardCurrency: 'researchData', rewardAmount: 8 },
  { id: 'ms_spin_50', name: 'Tactile Rhythm', description: 'Perform 50 manual spins.', checkKey: 'totalSpins', threshold: 50, rewardCurrency: 'materials', rewardAmount: 20 },
  { id: 'ms_rpm_1000', name: 'Thousand RPM', description: 'Spin past 1,000 RPM.', checkKey: 'peakRpm', threshold: 1000, rewardCurrency: 'spinPoints', rewardAmount: 180 },
  { id: 'ms_rpm_3000', name: 'High-Speed Whistle', description: 'Spin past 3,000 RPM.', checkKey: 'peakRpm', threshold: 3000, rewardCurrency: 'researchData', rewardAmount: 25 },
  { id: 'ms_rpm_6000', name: 'Turbine Threshold', description: 'Spin past 6,000 RPM.', checkKey: 'peakRpm', threshold: 6000, rewardCurrency: 'materials', rewardAmount: 55 },
  { id: 'ms_rpm_12000', name: 'Ultrasonic Precision', description: 'Spin past 12,000 RPM.', checkKey: 'peakRpm', threshold: 12000, rewardCurrency: 'prestigeTokens', rewardAmount: 2 },
  { id: 'ms_dur_15', name: 'Breaking Free', description: 'Coast continuously for 15 seconds.', checkKey: 'longestSpin', threshold: 15, rewardCurrency: 'spinPoints', rewardAmount: 90 },
  { id: 'ms_dur_45', name: 'Smooth Bearing', description: 'Coast continuously for 45 seconds.', checkKey: 'longestSpin', threshold: 45, rewardCurrency: 'researchData', rewardAmount: 18 },
  { id: 'ms_dur_120', name: 'Two-Minute Milestone', description: 'Coast continuously for 2 minutes.', checkKey: 'longestSpin', threshold: 120, rewardCurrency: 'materials', rewardAmount: 65 },
  { id: 'ms_dur_300', name: 'Five-Minute Masterpiece', description: 'Coast continuously for 5 minutes.', checkKey: 'longestSpin', threshold: 300, rewardCurrency: 'prestigeTokens', rewardAmount: 3 },
  { id: 'ms_br_10', name: 'Bearing Tinkerer', description: 'Reach 10 total bearing upgrade levels.', checkKey: 'bearingLevels', threshold: 10, rewardCurrency: 'researchData', rewardAmount: 12 },
  { id: 'ms_br_50', name: 'Tribologist', description: 'Reach 50 total bearing upgrade levels.', checkKey: 'bearingLevels', threshold: 50, rewardCurrency: 'materials', rewardAmount: 45 },
  { id: 'ms_br_150', name: 'Master Race Engineer', description: 'Reach 150 total bearing upgrade levels.', checkKey: 'bearingLevels', threshold: 150, rewardCurrency: 'prestigeTokens', rewardAmount: 3 },
  { id: 'ms_bd_15', name: 'Machinist Apprentice', description: 'Reach 15 total body/weight levels.', checkKey: 'bodyLevels', threshold: 15, rewardCurrency: 'spinPoints', rewardAmount: 350 },
  { id: 'ms_bd_60', name: 'Flywheel Architect', description: 'Reach 60 total body/weight levels.', checkKey: 'bodyLevels', threshold: 60, rewardCurrency: 'materials', rewardAmount: 65 },
  { id: 'ms_evo_3', name: 'First Divergences', description: 'Unlock 3 evolution stages.', checkKey: 'evolutions', threshold: 3, rewardCurrency: 'researchData', rewardAmount: 30 },
  { id: 'ms_pr_1', name: 'Ascended Lab', description: 'Complete your first Prestige calibration.', checkKey: 'prestigeCount', threshold: 1, rewardCurrency: 'materials', rewardAmount: 120 },
];
