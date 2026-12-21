import { BearingFamilyDef, StatEffect, UpgradeNodeDef } from '../types';

export const BEARING_FAMILIES: BearingFamilyDef[] = [
  { id: 'raceway', index: 1, name: 'Raceway Engineering', subtitle: 'Groove geometry, honing & curvature', accent: '#d99b43' },
  { id: 'ball_mfg', index: 2, name: 'Ball Manufacturing', subtitle: 'Forging, lapping & micro-batch sorting', accent: '#8cb4d4' },
  { id: 'ball_mat', index: 3, name: 'Ball Material Science', subtitle: 'Chrome steel to monocrystalline ceramic', accent: '#c8a97e' },
  { id: 'diameter', index: 4, name: 'Diameter Precision', subtitle: 'Sub-micron load sharing uniformity', accent: '#7ab8a3' },
  { id: 'roundness', index: 5, name: 'Ball Roundness', subtitle: 'Sphericity deviation & harmonic polish', accent: '#a8a2d1' },
  { id: 'surface', index: 6, name: 'Surface Finishing', subtitle: 'Ra roughness reduction & superfinishing', accent: '#d48d72' },
  { id: 'cage', index: 7, name: 'Cage Engineering', subtitle: 'Retainer mass, drag & ball spacing', accent: '#89a3b8' },
  { id: 'lubrication', index: 8, name: 'Lubrication Chemistry', subtitle: 'Boundary film, viscosity & dry coats', accent: '#e0b865' },
  { id: 'seals', index: 9, name: 'Seal Engineering', subtitle: 'Shield drag vs dust exclusion tradeoff', accent: '#789e92' },
  { id: 'clearance', index: 10, name: 'Internal Clearance', subtitle: 'Radial play, C3/C4 tuning & preload', accent: '#b492b8' },
  { id: 'geometry', index: 11, name: 'Bearing Geometry', subtitle: 'Contact angle, osculation & width', accent: '#c9886b' },
  { id: 'tolerances', index: 12, name: 'Manufacturing Tolerances', subtitle: 'ABEC-1 through ISO-P2 metrology', accent: '#8ab3cc' },
  { id: 'thermal', index: 13, name: 'Thermal Stability', subtitle: 'Heat transfer, expansion & soak control', accent: '#d97a63' },
  { id: 'vibration', index: 14, name: 'Vibration Control', subtitle: 'Chatter suppression & acoustic purity', accent: '#9bc490' },
  { id: 'experimental', index: 15, name: 'Experimental Systems', subtitle: 'Mag-assist, fluid film & vacuum modes', accent: '#62a8d1' },
  { id: 'endgame_bearing', index: 16, name: 'Zero-Loss Frontier', subtitle: 'Fictional sub-quantum friction nullifiers', accent: '#f2b55c' },
];

const GENERATIONS = [
  'Crude Metal',
  'Low Steel',
  'Chrome Steel',
  'Precision Steel',
  'Stainless Grade',
  'Hybrid Ceramic',
  'Full Ceramic',
  'Nano-Engineered',
  'Experimental',
  'Endgame Precision',
];

interface FamilyBlueprint {
  familyId: string;
  costBase: number;
  currency: 'spinPoints' | 'researchData' | 'materials';
  nodes: Array<{
    name: string;
    desc: string;
    tradeoff?: string;
    effect: StatEffect;
    maxLevel?: number;
    minPrestige?: number;
  }>;
}

const BLUEPRINTS: FamilyBlueprint[] = [
  {
    familyId: 'raceway',
    costBase: 18,
    currency: 'spinPoints',
    nodes: [
      { name: 'Deburred Outer Track', desc: 'Files down stamping burrs along the cheap outer groove.', effect: { frictionMul: 0.91, durabilityMul: 1.06 } },
      { name: 'Single-Pass Ground Inner Race', desc: 'Replaces raw stamped channel with ground bearing steel.', effect: { frictionMul: 0.9, stabilityAdd: 1.5 } },
      { name: 'Concentric Bore Alignment', desc: 'Reduces radial runout inside the bearing seat.', effect: { imbalanceMul: 0.92, vibrationMul: 0.9 } },
      { name: 'Parabolic Osculation Profile', desc: 'Matches groove arc slightly wider than ball radius to lower contact area.', tradeoff: 'Slightly lower shock load capacity.', effect: { frictionMul: 0.88, durabilityMul: 0.97, stabilityAdd: 1.2 } },
      { name: 'Micro-Honed Track Shoulders', desc: 'Eliminates edge scraping during tilted spins.', effect: { viscousDragMul: 0.91, acousticClarity: 0.05 } },
      { name: 'Dual-Axis Diamond Lapping', desc: 'Produces mirror-continuous rolling paths across both races.', effect: { frictionMul: 0.86, stabilityAdd: 2.0 } },
      { name: 'Cryo-Relieved Race Steel', desc: 'Stabilizes martensite grain structure for long-term geometry retention.', effect: { clearanceStability: 0.08, durabilityMul: 1.18 } },
      { name: 'Hybrid Ceramic Track Liner', desc: 'Deposits an ultra-hard thin film over steel contact zones.', effect: { frictionMul: 0.84, heatGenMul: 0.88 } },
      { name: 'Harmonic-Tuned Groove Pitch', desc: 'Shapes track micro-geometry to cancel resonant beat frequencies.', effect: { vibrationMul: 0.78, acousticClarity: 0.12, frictionMul: 0.9 } },
      { name: 'Atomically Planar Raceway', desc: 'Laser-annealed race surface approaching molecular flatness.', effect: { frictionMul: 0.78, viscousDragMul: 0.84, spinPointMul: 1.22 }, maxLevel: 8 },
    ],
  },
  {
    familyId: 'ball_mfg',
    costBase: 22,
    currency: 'spinPoints',
    nodes: [
      { name: 'Sorted Cold-Heading Stock', desc: 'Discards visibly chipped starter spheres before assembly.', effect: { frictionMul: 0.93, vibrationMul: 0.92 } },
      { name: 'Tumbler Flash Removal', desc: 'Tumbles away equator seams left by cheap die pressing.', effect: { frictionMul: 0.91, acousticClarity: 0.04 } },
      { name: 'Rough Cast-Iron Lapping', desc: 'Grinds spheres between grooved plates for better symmetry.', effect: { frictionMul: 0.9, stabilityAdd: 1.4 } },
      { name: 'Automated Optical Grading', desc: 'Sorts rolling elements into matched 2-micron bins.', effect: { imbalanceMul: 0.9, vibrationMul: 0.88 } },
      { name: 'Precision Heat Quenching', desc: 'Hardens cores uniformly so balls resist flat-spotting.', effect: { durabilityMul: 1.22, frictionMul: 0.94 } },
      { name: 'Cross-Spin Diamond Slurry', desc: 'Alternates spin axes during lapping for isotropic polish.', effect: { frictionMul: 0.87, viscousDragMul: 0.92 } },
      { name: 'Ultrasonic Defect Screening', desc: 'Rejects any sphere containing subsurface micro-voids.', effect: { durabilityMul: 1.3, stabilityAdd: 2.2 } },
      { name: 'Zero-Stress Annealing Cycle', desc: 'Releases internal forging tension prior to final finish.', effect: { clearanceStability: 0.09, frictionMul: 0.89 } },
      { name: 'Magnetic Levitation Finishing', desc: 'Polishes spheres without mechanical chuck clamping distortion.', effect: { frictionMul: 0.83, vibrationMul: 0.8, acousticClarity: 0.1 } },
      { name: 'Quantum-Matched Ball Set', desc: 'Every sphere verified identical down to angstrom mass variance.', effect: { frictionMul: 0.79, stabilityAdd: 3.6, spinPointMul: 1.25 }, maxLevel: 8 },
    ],
  },
  {
    familyId: 'ball_mat',
    costBase: 32,
    currency: 'spinPoints',
    nodes: [
      { name: 'Low-Carbon Iron Replacements', desc: 'Swaps soft rusted mystery spheres for uniform iron stock.', effect: { frictionMul: 0.92, durabilityMul: 1.1 } },
      { name: 'AISI 52100 Chrome Steel', desc: 'Classic hardened bearing alloy with dependable rolling wear.', effect: { frictionMul: 0.89, bearingGradeBonus: 1, stabilityAdd: 1.5 } },
      { name: '440C Stainless Spheres', desc: 'Corrosion-resistant balls that resist humidity pitting.', tradeoff: 'Marginally higher rolling elasticity loss than 52100.', effect: { durabilityMul: 1.28, frictionMul: 0.94, thermalDissipationMul: 1.06 } },
      { name: 'Nitrogen-Doped Steel Alloy', desc: 'Ultra-clean stainless matrix with tighter carbide distribution.', effect: { frictionMul: 0.89, durabilityMul: 1.24, vibrationMul: 0.92 } },
      { name: 'Tungsten-Carbide Core Balls', desc: 'Extreme stiffness spheres that eliminate elastic deformation.', tradeoff: 'Heavier balls increase centrifugal drag at peak RPM.', effect: { stabilityAdd: 2.8, frictionMul: 0.88, viscousDragMul: 1.04 } },
      { name: 'Silicon Nitride (Si3N4) Hybrid', desc: 'Lighter, harder ceramic spheres running inside precision steel races.', effect: { frictionMul: 0.82, heatGenMul: 0.82, maxRpmBonus: 900, bearingGradeBonus: 2 } },
      { name: 'Black Zirconia Ceramic Balls', desc: 'Fracture-tough ceramic elements with glassy low adhesion.', effect: { frictionMul: 0.84, durabilityMul: 1.38, acousticClarity: 0.1 } },
      { name: 'Sapphire Corundum Spheres', desc: 'Synthetic Al2O3 balls yielding crystalline acoustic shimmer.', effect: { frictionMul: 0.83, stabilityAdd: 3.0, acousticClarity: 0.18, maxRpmBonus: 1100 } },
      { name: 'CVD Diamond-Coated Si3N4', desc: 'Vapor-deposited carbon shell with vanishing rolling hysteresis.', effect: { frictionMul: 0.77, durabilityMul: 1.65, heatGenMul: 0.75 } },
      { name: 'Monocrystalline Boron Lattice', desc: 'Fictional defect-free crystal spheres immune to surface fatigue.', effect: { frictionMul: 0.72, maxRpmBonus: 2200, spinPointMul: 1.35 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'diameter',
    costBase: 26,
    currency: 'spinPoints',
    nodes: [
      { name: 'Caliper Hand-Selection', desc: 'Eliminates grossly oversized spheres that bind the cage.', effect: { frictionMul: 0.93, imbalanceMul: 0.94 } },
      { name: '10-Micron Gauge Binning', desc: 'Matches sphere diameters tightly enough to share radial load.', effect: { stabilityAdd: 1.4, durabilityMul: 1.12 } },
      { name: '5-Micron Pneumatic Sorting', desc: 'Air-gauge flow classifies rolling elements automatically.', effect: { frictionMul: 0.91, vibrationMul: 0.9 } },
      { name: '2-Micron Laser Micrometry', desc: 'Cuts load spikes caused by a single tall ball.', effect: { frictionMul: 0.89, stabilityAdd: 1.8 } },
      { name: 'Sub-Micron Pair Matching', desc: 'Pairs each ball set directly to its measured raceway pitch.', effect: { frictionMul: 0.87, clearanceStability: 0.08 } },
      { name: 'Thermal-Matched Diameter Spec', desc: 'Sizes spheres for peak smoothness at operating temperature.', effect: { heatGenMul: 0.88, frictionMul: 0.9 } },
      { name: 'Interferometric Sizing Grid', desc: 'Maps diameter deviations across three orthogonal axes.', effect: { vibrationMul: 0.82, stabilityAdd: 2.4 } },
      { name: '100-Nanometer Metrology Tier', desc: 'Achieves true instrument-grade load distribution.', effect: { frictionMul: 0.84, durabilityMul: 1.28 } },
      { name: 'Adaptive Pitch Compensation', desc: 'Sizes alternating balls to damp harmonic cage resonance.', effect: { acousticClarity: 0.14, vibrationMul: 0.8 } },
      { name: 'Picometer Gauge Standard', desc: 'Theoretical reference sphere uniformity across the entire set.', effect: { frictionMul: 0.79, spinPointMul: 1.2, stabilityAdd: 3.0 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'roundness',
    costBase: 30,
    currency: 'spinPoints',
    nodes: [
      { name: 'Egg-Shape Rejection', desc: 'Removes visibly elliptical balls from the starter bearing.', effect: { vibrationMul: 0.9, frictionMul: 0.93 } },
      { name: 'Grade-200 Sphericity', desc: 'Brings deviation below 5 microns for calmer coasting.', effect: { stabilityAdd: 1.2, frictionMul: 0.92 } },
      { name: 'Grade-100 Sphericity', desc: 'Noticeably quiets low-RPM ticking and chatter.', effect: { vibrationMul: 0.88, acousticClarity: 0.06 } },
      { name: 'Grade-25 Chrome Standard', desc: 'Standard precision skate/spinner ball roundness.', effect: { frictionMul: 0.89, stabilityAdd: 1.6 } },
      { name: 'Grade-10 Instrument Grade', desc: 'Reduces lobing harmonics during high-speed decay.', effect: { frictionMul: 0.88, vibrationMul: 0.84 } },
      { name: 'Grade-5 Ceramic Sphericity', desc: 'Within 0.13 microns of an ideal geometric sphere.', effect: { frictionMul: 0.85, acousticClarity: 0.12, maxRpmBonus: 600 } },
      { name: 'Grade-3 Aerospace Gyro', desc: 'Built to hold attitude inside inertial navigation units.', effect: { stabilityAdd: 2.8, vibrationMul: 0.8, frictionMul: 0.87 } },
      { name: 'Three-Lobe Error Cancellation', desc: 'Removes triangular cross-section errors missed by calipers.', effect: { vibrationMul: 0.78, viscousDragMul: 0.9 } },
      { name: 'Optical-Round Polishing', desc: 'Sphericity verified by monochromatic fringe patterns.', effect: { frictionMul: 0.83, acousticClarity: 0.15 } },
      { name: 'Euclidean Ideal Spheres', desc: 'Indistinguishable from a mathematically perfect sphere.', effect: { frictionMul: 0.78, stabilityAdd: 4.0, spinPointMul: 1.22 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'surface',
    costBase: 24,
    currency: 'spinPoints',
    nodes: [
      { name: 'Wire-Brush Rust Removal', desc: 'Clears brown factory oxidation that grinds on every turn.', effect: { frictionMul: 0.9, acousticClarity: 0.05 } },
      { name: 'Fine Alumina Paste Polish', desc: 'Smooths rough grinding peaks along rolling tracks.', effect: { frictionMul: 0.91, viscousDragMul: 0.95 } },
      { name: 'Ra 0.2µm Satin Hone', desc: 'Consistent micro-finish slashes startup breakaway torque.', effect: { frictionMul: 0.9, spinTorqueMul: 1.05 } },
      { name: 'Ra 0.08µm Mirror Buff', desc: 'Eliminates audible gritty hiss above 400 RPM.', effect: { acousticClarity: 0.09, vibrationMul: 0.9 } },
      { name: 'Electrolytic Polishing Bath', desc: 'Dissolves microscopic asperity peaks without subsurface stress.', effect: { frictionMul: 0.88, durabilityMul: 1.15 } },
      { name: 'Isotropic Superfinishing', desc: 'Produces non-directional valleys that retain thin boundary films.', effect: { frictionMul: 0.86, heatGenMul: 0.88 } },
      { name: 'Plasma Ion Nitriding Skin', desc: 'Hardens outer microns while preserving mirror gloss.', effect: { durabilityMul: 1.32, frictionMul: 0.92 } },
      { name: 'Graphitic Micro-Burnishing', desc: 'Seals residual pores with ultra-thin carbon lamellae.', effect: { viscousDragMul: 0.86, frictionMul: 0.89 } },
      { name: 'Atomic Force Smoothing', desc: 'Targets individual surface ridges using focused ion beams.', effect: { frictionMul: 0.82, acousticClarity: 0.14 } },
      { name: 'Sub-Angstrom Specular Finish', desc: 'Zero mechanical friction peaks remain anywhere on contact lines.', effect: { frictionMul: 0.77, viscousDragMul: 0.85, researchMul: 1.12 }, maxLevel: 7 },
    ],
  },
  {
    familyId: 'cage',
    costBase: 28,
    currency: 'spinPoints',
    nodes: [
      { name: 'Bent-Tab Retainer Straightening', desc: 'Stops the cheap ribbon cage from rubbing the inner race.', effect: { frictionMul: 0.92, acousticClarity: 0.05 } },
      { name: 'Stamped Steel Ribbon Upgrade', desc: 'Uniform pocket spacing keeps balls from clumping.', effect: { stabilityAdd: 1.3, imbalanceMul: 0.93 } },
      { name: 'Brass Crown Retainer', desc: 'Lower sliding friction against steel balls with warm acoustics.', tradeoff: 'Slightly heavier cage raises drag at low torque.', effect: { frictionMul: 0.89, acousticClarity: 0.08, spinTorqueMul: 0.98 } },
      { name: 'Nylon PA66 Snap Cage', desc: 'Featherweight polymer retainer cuts centrifugal chatter.', effect: { viscousDragMul: 0.9, vibrationMul: 0.88, maxRpmBonus: 500 } },
      { name: 'PTFE-Impregnated Crown', desc: 'Self-lubricating fluoropolymer pockets eliminate dry squeal.', effect: { frictionMul: 0.87, durabilityMul: 1.16 } },
      { name: 'PEEK Aerospace Retainer', desc: 'High-temperature polymer holds tight pocket geometry at speed.', effect: { clearanceStability: 0.09, maxRpmBonus: 800, frictionMul: 0.9 } },
      { name: 'Skeletonized Titanium Cage', desc: 'Minimum-mass rigid pockets tuned for zero whipping oscillation.', effect: { viscousDragMul: 0.85, stabilityAdd: 2.2, vibrationMul: 0.84 } },
      { name: 'Airfoil-Shaped Pocket Bridges', desc: 'Reduces internal air churning inside the spinning bearing.', effect: { aeroDragMul: 0.92, viscousDragMul: 0.88 } },
      { name: 'Counter-Balanced Dual Retainer', desc: 'Twin micro-cages isolate odd and even ball contact rhythms.', effect: { vibrationMul: 0.78, stabilityAdd: 3.0 } },
      { name: 'Cageless Magnetic Spacing', desc: 'Eliminates solid retainer sliding friction completely.', effect: { frictionMul: 0.76, viscousDragMul: 0.8, maxRpmBonus: 1800 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'lubrication',
    costBase: 20,
    currency: 'spinPoints',
    nodes: [
      { name: 'Solvent Degreasing Flush', desc: 'Washes out thick sticky factory shipping grease.', effect: { frictionMul: 0.86, viscousDragMul: 0.88, durabilityMul: 0.95 }, tradeoff: 'Unprotected dry races wear slightly faster.' },
      { name: 'Light Mineral Spindle Oil', desc: 'Thin clean film cuts viscous drag while buffering noise.', effect: { frictionMul: 0.92, durabilityMul: 1.18, acousticClarity: 0.05 } },
      { name: 'Ultra-Low-Viscosity ISO 2', desc: 'Micro-dosed watchmaker oil optimized for free-spin inertia.', effect: { viscousDragMul: 0.86, frictionMul: 0.9 } },
      { name: 'Synthetic PAO Micro-Film', desc: 'Resists thinning under frictional heating during power snaps.', effect: { heatGenMul: 0.88, thermalDissipationMul: 1.08, durabilityMul: 1.14 } },
      { name: 'Dry PTFE Micro-Coating', desc: 'Near-zero shear dry film for dramatic free-spin duration.', tradeoff: 'Requires higher acoustic precision to avoid dry hiss.', effect: { viscousDragMul: 0.8, frictionMul: 0.87, acousticClarity: -0.02 } },
      { name: 'WS2 Tungsten Disulfide Layer', desc: 'Ultra-slippery laminar solid lubricant bonding to steel asperities.', effect: { frictionMul: 0.84, durabilityMul: 1.25 } },
      { name: 'Perfluoropolyether (PFPE) Vapor', desc: 'Space-grade inert film with negligible evaporation or drag.', effect: { viscousDragMul: 0.84, clearanceStability: 0.1, durabilityMul: 1.3 } },
      { name: 'Graphene Nano-Platelet Dispersion', desc: 'Atomic carbon sheets roll smoothly between contact pairs.', effect: { frictionMul: 0.8, heatGenMul: 0.8, spinPointMul: 1.15 } },
      { name: 'Ionic Boundary Fluid', desc: 'Electrically pinned molecular monolayer that never slings off.', effect: { viscousDragMul: 0.82, durabilityMul: 1.45, stabilityAdd: 2.0 } },
      { name: 'Superfluid Helium-Film Analog', desc: 'Theoretical zero-viscosity quantum shear barrier.', effect: { viscousDragMul: 0.65, frictionMul: 0.78, spinPointMul: 1.3 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'seals',
    costBase: 25,
    currency: 'spinPoints',
    nodes: [
      { name: 'Strip Contact Rubber Seals', desc: 'Removes dragging rubber lips that crush starter spin time.', tradeoff: 'Exposes raceway to dust and faster wear.', effect: { frictionMul: 0.85, viscousDragMul: 0.84, durabilityMul: 0.9 } },
      { name: 'Low-Drag Z-Metal Shields', desc: 'Non-contact steel shields protect balls without lip friction.', effect: { durabilityMul: 1.22, frictionMul: 0.95 } },
      { name: 'Chamfered Labyrinth Lip', desc: 'Tortuous micro-gap traps dust via airflow instead of rubbing.', effect: { durabilityMul: 1.28, aeroDragMul: 0.96, frictionMul: 0.94 } },
      { name: 'Open-Side Acoustic Vents', desc: 'Optimizes pressure relief for cleaner, crisper resonance.', effect: { acousticClarity: 0.1, viscousDragMul: 0.93 } },
      { name: 'Hydrophobic Nano-Barrier', desc: 'Repels moisture vapor without adding rotating seal mass.', effect: { durabilityMul: 1.35, clearanceStability: 0.06 } },
      { name: 'Counter-Pressure Air Seal', desc: 'Spins a faint outward air curtain to eject stray particulates.', effect: { durabilityMul: 1.4, aeroDragMul: 0.94, frictionMul: 0.91 } },
      { name: 'Titanium Micro-Shroud', desc: 'Stiffens the outer ring against cap-pinching distortion.', effect: { stabilityAdd: 2.0, imbalanceMul: 0.9 } },
      { name: 'Zero-Contact Magnetic Curtain', desc: 'Suspends micro-dust outside the bore electromagnetically.', effect: { durabilityMul: 1.5, frictionMul: 0.88 } },
      { name: 'Hermetic Inert-Gas Chamber', desc: 'Encloses bearing interior in ultra-low-density helium.', effect: { aeroDragMul: 0.86, viscousDragMul: 0.84, heatGenMul: 0.84 } },
      { name: 'Micro-Vacuum Shroud Ring', desc: 'Near-zero ambient molecule count around rotating balls.', effect: { aeroDragMul: 0.78, frictionMul: 0.83, spinPointMul: 1.2 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'clearance',
    costBase: 36,
    currency: 'spinPoints',
    nodes: [
      { name: 'Axial Play De-Binding', desc: 'Frees up pinched starter hub spacers crushing the bearing.', effect: { frictionMul: 0.9, spinTorqueMul: 1.06 } },
      { name: 'CN Standard Radial Fit', desc: 'Establishes predictable radial gap for light spinner loads.', effect: { stabilityAdd: 1.5, frictionMul: 0.93 } },
      { name: 'C3 High-Speed Clearance', desc: 'Allows slight room for thermal expansion without binding.', effect: { clearanceStability: 0.1, maxRpmBonus: 500, heatGenMul: 0.92 } },
      { name: 'C4 Free-Spin Tuning', desc: 'Widens play slightly to slash parasitic preload drag.', tradeoff: 'Slightly noisier during off-axis hand flips.', effect: { frictionMul: 0.88, stabilityAdd: -0.5, viscousDragMul: 0.9 } },
      { name: 'Balanced Zero-Tilt Preload', desc: 'Holds balls gently centered along the horizontal spin plane.', effect: { stabilityAdd: 2.6, vibrationMul: 0.88 } },
      { name: 'Thermal-Matched Housing Fit', desc: 'Pairs inner/outer ring alloys to maintain constant gap as heat rises.', effect: { clearanceStability: 0.14, frictionMul: 0.9 } },
      { name: 'Micrometer Shim Stack', desc: 'Calibrates axial end-play down to 0.002 mm steps.', effect: { imbalanceMul: 0.88, stabilityAdd: 2.0 } },
      { name: 'Elastic Wave Preload Ring', desc: 'Absorbs shock without locking balls against track shoulders.', effect: { vibrationMul: 0.82, durabilityMul: 1.25 } },
      { name: 'Centrifugal Clearance Governor', desc: 'Auto-tightens optimal play as RPM climbs.', effect: { maxRpmBonus: 1200, stabilityAdd: 3.2, frictionMul: 0.86 } },
      { name: 'Dynamic Zero-Play Suspension', desc: 'Ideal equilibrium clearance across every speed and temperature.', effect: { frictionMul: 0.8, stabilityAdd: 4.0, clearanceStability: 0.2 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'geometry',
    costBase: 40,
    currency: 'spinPoints',
    nodes: [
      { name: 'R188 Retention Conversion', desc: 'Replaces bulky sluggish 608 bore with nimble R188 geometry.', effect: { frictionMul: 0.86, viscousDragMul: 0.88, maxRpmBonus: 700 } },
      { name: 'Optimized 8-Ball Distribution', desc: 'Distributes contact load evenly around the pitch circle.', effect: { stabilityAdd: 1.8, durabilityMul: 1.15 } },
      { name: '10-Ball High-Smoothness Core', desc: 'Shorter spacing lowers pulse ripple for silky ASMR coasting.', effect: { acousticClarity: 0.1, vibrationMul: 0.87, frictionMul: 0.92 } },
      { name: 'Angular Contact Optimization', desc: 'Balances radial and axial thrust when tilting in hand.', effect: { stabilityAdd: 2.2, imbalanceMul: 0.9 } },
      { name: 'Ultra-Low Cross-Section Ring', desc: 'Reduces rotating inner race inertia for snappier launches.', effect: { spinTorqueMul: 1.08, viscousDragMul: 0.9 } },
      { name: 'Asymmetric Pitch Ratio', desc: 'Optimizes ball-to-race diameter ratio to slash rolling creep.', effect: { frictionMul: 0.87, efficiencyBonus: 0.02 } },
      { name: 'Double-Row Micro-Alignment', desc: 'Shares gyroscopic tilt forces across twin precision tracks.', tradeoff: 'Adds modest rotational mass inside the core.', effect: { stabilityAdd: 4.2, inertiaAdd: 0.35, durabilityMul: 1.25 } },
      { name: 'Stepped Crown Shoulder Arc', desc: 'Lowers edge shear while spinning vertically.', effect: { frictionMul: 0.88, vibrationMul: 0.86 } },
      { name: 'Toroidal Roller-Sphere Hybrid', desc: 'Self-aligns axis instantly under hand tremor.', effect: { stabilityAdd: 3.6, imbalanceMul: 0.82 } },
      { name: 'Optimal Gyroscopic Core Ratio', desc: 'Mathematically perfected bearing envelope for pure spin longevity.', effect: { frictionMul: 0.8, spinPointMul: 1.24, efficiencyBonus: 0.04 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'tolerances',
    costBase: 45,
    currency: 'spinPoints',
    nodes: [
      { name: 'ABEC-1 Baseline Sorting', desc: 'Moves beyond unrated hardware-store rejects.', effect: { frictionMul: 0.93, stabilityAdd: 1.0 } },
      { name: 'ABEC-3 Uniform Grinding', desc: 'Consistent ring concentricity reduces wobble pulse.', effect: { imbalanceMul: 0.93, frictionMul: 0.92 } },
      { name: 'ABEC-5 Workshop Precision', desc: 'Tight bore roundness allows repeatable high-RPM launches.', effect: { frictionMul: 0.9, maxRpmBonus: 450 } },
      { name: 'ABEC-7 Laboratory Grade', desc: 'Smooth quiet glide with minimal radial play scatter.', effect: { frictionMul: 0.88, vibrationMul: 0.86, acousticClarity: 0.07 } },
      { name: 'ABEC-9 Gyro Instrument Spec', desc: 'Micron-level axial/radial runout control across both rings.', effect: { frictionMul: 0.86, stabilityAdd: 2.6, maxRpmBonus: 800 } },
      { name: 'ISO P4S Super-Precision', desc: 'Verified multi-plane parallelism eliminates tilt bind.', effect: { frictionMul: 0.85, durabilityMul: 1.25 } },
      { name: 'ISO P2 Metrology Standard', desc: 'Reserved for optical spindles and precision balances.', effect: { frictionMul: 0.83, stabilityAdd: 3.2, researchMul: 1.1 } },
      { name: 'Laser-Calibrated Datum Faces', desc: 'Locks ring faces square within sub-arcsecond error.', effect: { imbalanceMul: 0.82, vibrationMul: 0.82 } },
      { name: 'Automated CMM Certification', desc: 'Digital twin verification of every internal surface.', effect: { frictionMul: 0.81, spinPointMul: 1.18 } },
      { name: 'Zero-Tolerance Reference Spec', desc: 'Exceeds every published international bearing standard.', effect: { frictionMul: 0.77, stabilityAdd: 4.5, spinPointMul: 1.3 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'thermal',
    costBase: 55,
    currency: 'spinPoints',
    nodes: [
      { name: 'Clean Bore Airflow Gap', desc: 'Opens button clearance so frictional heat escapes faster.', effect: { thermalDissipationMul: 1.18, heatGenMul: 0.94 } },
      { name: 'Copper Thermal Ring Insert', desc: 'Draws heat radially out from the inner raceway.', effect: { thermalDissipationMul: 1.28, stabilityAdd: 0.8 } },
      { name: 'Low-Expansion Invar Spacer', desc: 'Stops axial thermal drift from squeezing balls.', effect: { clearanceStability: 0.12, heatGenMul: 0.92 } },
      { name: 'Micro-Fin Heat Spreader Cap', desc: 'Adds hidden convective ribs inside the center hub.', effect: { thermalDissipationMul: 1.32, aeroDragMul: 1.01 } },
      { name: 'High-Conductivity Ceramic Sleeve', desc: 'Balances rapid heat dissipation with electrical isolation.', effect: { thermalDissipationMul: 1.35, durabilityMul: 1.18 } },
      { name: 'Phase-Change Micro-Core', desc: 'Absorbs sudden heat spikes from burst flicks.', effect: { heatGenMul: 0.8, thermalDissipationMul: 1.25 } },
      { name: 'Cryo-Tempered Stability Pass', desc: 'Locks steel dimensions across extreme temperature swings.', effect: { clearanceStability: 0.16, frictionMul: 0.91 } },
      { name: 'Graphene Thermal Bridge', desc: 'Conducts friction heat instantaneously across the hub.', effect: { thermalDissipationMul: 1.55, heatGenMul: 0.86 } },
      { name: 'Active Radiative Blackening', desc: 'Treats internal race backs for superior infrared shedding.', effect: { thermalDissipationMul: 1.4, acousticClarity: 0.05 } },
      { name: 'Isothermal Equilibrium Lock', desc: 'Maintains near-ambient bearing temperature even at peak RPM.', effect: { heatGenMul: 0.65, thermalDissipationMul: 1.85, clearanceStability: 0.25 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'vibration',
    costBase: 60,
    currency: 'spinPoints',
    nodes: [
      { name: 'Concentric Button Press', desc: 'Centers grip caps to kill thumb-induced chatter.', effect: { vibrationMul: 0.9, stabilityAdd: 1.2 } },
      { name: 'Elastomer Micro-Isolation Ring', desc: 'Softens high-frequency rattle from cheap races.', tradeoff: 'Absorbs a trace of sharp acoustic brilliance.', effect: { vibrationMul: 0.86, acousticClarity: -0.02, stabilityAdd: 1.8 } },
      { name: 'Harmonic Notch Undercut', desc: 'Machines subtle grooves into the housing to break standing waves.', effect: { vibrationMul: 0.84, acousticClarity: 0.1 } },
      { name: 'Dynamic Modal Balancing', desc: 'Matches bearing stiffness away from spinner arm resonance.', effect: { imbalanceMul: 0.88, stabilityAdd: 2.0 } },
      { name: 'Acoustic Waveguide Chamfer', desc: 'Shapes sound emission into a soothing velvety hum.', effect: { acousticClarity: 0.16, vibrationMul: 0.88 } },
      { name: 'Piezo Micro-Damping Collar', desc: 'Passively drains mechanical tremor energy out of the race seat.', effect: { vibrationMul: 0.78, frictionMul: 0.92 } },
      { name: 'Tri-Axis Impulse Decoupling', desc: 'Isolates hand tilt jitter from pure rotational inertia.', effect: { stabilityAdd: 3.4, imbalanceMul: 0.82 } },
      { name: 'Phase-Inverted Counter-Ring', desc: 'Cancels ball-pass ripple harmonics via twin offset rings.', effect: { vibrationMul: 0.74, acousticClarity: 0.2 } },
      { name: 'Whisper-Silent Micro-Hone', desc: 'Brings rolling noise floor into studio ASMR territory.', effect: { acousticClarity: 0.22, frictionMul: 0.87 } },
      { name: 'Absolute Stillness Damper', desc: 'Near-zero tactile vibration even past 15,000 RPM.', effect: { vibrationMul: 0.62, stabilityAdd: 5.0, spinPointMul: 1.25 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'experimental',
    costBase: 45,
    currency: 'researchData',
    nodes: [
      { name: 'Aerostatic Air-Film Jets', desc: 'Self-pumped micro-grooves float the inner race at high RPM.', effect: { frictionMul: 0.8, viscousDragMul: 0.82, maxRpmBonus: 1400 } },
      { name: 'Diamagnetic Levitation Assist', desc: 'Pyrolytic carbon shims reduce axial gravity load.', effect: { frictionMul: 0.82, stabilityAdd: 3.5 } },
      { name: 'Halbach Magnetic Centering', desc: 'Self-stabilizes rotor concentricity without physical contact.', effect: { imbalanceMul: 0.75, vibrationMul: 0.8, frictionMul: 0.84 } },
      { name: 'Electrostatic Micro-Suspension', desc: 'Balanced charge ring cushions ball contact pressure.', effect: { frictionMul: 0.83, heatGenMul: 0.82 } },
      { name: 'Superconducting Pinning Ring', desc: 'Flux-pinned core locks spin axis like a gyroscope in space.', effect: { stabilityAdd: 6.0, imbalanceMul: 0.65, durabilityMul: 1.6 } },
      { name: 'Acoustic Levitation Pocket', desc: 'Ultrasonic standing waves assist ball lift inside the race.', effect: { frictionMul: 0.78, acousticClarity: 0.28 } },
      { name: 'Carbon-Nanotube Dry Track', desc: 'Aligned nanotube forest slashes shear stress tenfold.', effect: { frictionMul: 0.76, viscousDragMul: 0.76 } },
      { name: 'Foil-Bearing Boundary Layer', desc: 'Compliant micro-foils adapt dynamically to spin velocity.', effect: { maxRpmBonus: 2400, frictionMul: 0.81, stabilityAdd: 4.0 } },
      { name: 'Coherent Spin-Coupling Shell', desc: 'Recycles stray micro-vibrations back into angular impulse.', effect: { frictionMul: 0.77, spinPointMul: 1.35, researchMul: 1.2 } },
      { name: 'Near-Frictionless Vacuum Core', desc: 'Integrates sealed magnetic radial lift with zero-drag housing.', effect: { frictionMul: 0.68, aeroDragMul: 0.82, spinPointMul: 1.5 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'endgame_bearing',
    costBase: 85,
    currency: 'materials',
    nodes: [
      { name: 'Casimir-Gap Clearance Tuning', desc: 'Theoretical micro-spacing engineered below standard drag limits.', effect: { frictionMul: 0.78, spinPointMul: 1.35 }, minPrestige: 1 },
      { name: 'Zero-Entropy Raceway Lattice', desc: 'Phonon-matched crystal tracks suppress frictional heat.', effect: { heatGenMul: 0.6, frictionMul: 0.76 }, minPrestige: 1 },
      { name: 'Time-Symmetric Contact Field', desc: 'Minimizes mechanical hysteresis during rolling compression.', effect: { viscousDragMul: 0.72, efficiencyBonus: 0.03 }, minPrestige: 1 },
      { name: 'Gravitomagnetic Stabilizer', desc: 'Anchors angular momentum against laboratory wobble.', effect: { stabilityAdd: 8.0, imbalanceMul: 0.55 }, minPrestige: 1 },
      { name: 'Topological Super-Lube', desc: 'Self-healing frictionless boundary layer persisting indefinitely.', effect: { durabilityMul: 2.5, viscousDragMul: 0.7 }, minPrestige: 2 },
      { name: 'Harmonic Resonance Harvester', desc: 'Converts acoustic purity directly into sustained angular velocity.', effect: { frictionMul: 0.74, acousticClarity: 0.35, spinPointMul: 1.5 }, minPrestige: 2 },
      { name: 'Relativistic Rim Balance', desc: 'Compensates for extreme micro-elastic arm expansion.', effect: { maxRpmBonus: 4500, stabilityAdd: 6.5 }, minPrestige: 2 },
      { name: 'Quantum-Locked Axis Core', desc: 'Spin axis exhibits uncanny stillness under any perturbation.', effect: { vibrationMul: 0.5, imbalanceMul: 0.45 }, minPrestige: 3 },
      { name: 'Infinite-Q Resonator Race', desc: 'Quality factor pushes decay half-life into extraordinary durations.', effect: { frictionMul: 0.66, viscousDragMul: 0.68, spinPointMul: 1.8 }, minPrestige: 3 },
      { name: 'Perpetual-Horizon Bearing', desc: 'The pinnacle of fictional bearing engineering: friction approaching zero.', effect: { frictionMul: 0.55, viscousDragMul: 0.6, aeroDragMul: 0.85, spinPointMul: 2.2 }, maxLevel: 10, minPrestige: 4 },
    ],
  },
];

export const BEARING_UPGRADES: UpgradeNodeDef[] = [];

for (const bp of BLUEPRINTS) {
  let prevId: string | null = null;
  bp.nodes.forEach((n, idx) => {
    const id = `br_${bp.familyId}_${idx + 1}`;
    const tierScale = Math.pow(idx + 1, 2.15);
    const baseCost = Math.round(bp.costBase * tierScale * (idx >= 7 ? 1.4 : 1));
    BEARING_UPGRADES.push({
      id,
      familyId: bp.familyId,
      tier: idx + 1,
      generation: GENERATIONS[idx],
      name: n.name,
      description: n.desc,
      tradeoff: n.tradeoff,
      baseCost,
      costCurrency: bp.currency,
      costGrowth: bp.currency === 'spinPoints' ? 1.52 : 1.65,
      maxLevel: n.maxLevel ?? 5,
      prerequisites: prevId ? [prevId] : [],
      minPrestige: n.minPrestige,
      effectPerLevel: n.effect,
    });
    prevId = id;
  });
}

export const BEARING_UPGRADE_MAP: Record<string, UpgradeNodeDef> = Object.fromEntries(
  BEARING_UPGRADES.map((u) => [u.id, u]),
);
