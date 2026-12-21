import { BearingFamilyDef, StatEffect, UpgradeNodeDef } from '../types';

export const BODY_FAMILIES: BearingFamilyDef[] = [
  { id: 'body_frame', index: 1, name: 'Spinner Body Frame', subtitle: 'Rigidity, CNC pocketing & profile thickness', accent: '#c9a26b' },
  { id: 'arm_geom', index: 2, name: 'Arm Geometry', subtitle: 'Airfoil taper, sweep & drag reduction', accent: '#7aa9c7' },
  { id: 'outer_wt', index: 3, name: 'Outer Weights', subtitle: 'Perimeter ballast for flywheel momentum', accent: '#d99b43' },
  { id: 'center_hub', index: 4, name: 'Center Hub & Caps', subtitle: 'Grip ergonomics, clamping & concentricity', accent: '#9bb8a4' },
  { id: 'housing', index: 5, name: 'Bearing Housing', subtitle: 'Press-fit retention & bore precision', accent: '#a89ec9' },
  { id: 'weight_dist', index: 6, name: 'Weight Distribution', subtitle: 'Polar radius optimization & torque balance', accent: '#cc8870' },
  { id: 'alloy_treat', index: 7, name: 'Material Metallurgy', subtitle: 'Tempering, grain refinement & density tuning', accent: '#8ca6b8' },
  { id: 'finishing', index: 8, name: 'Surface Finishing', subtitle: 'Bead-blast, DLC & mirror drag skins', accent: '#b89f82' },
  { id: 'structural', index: 9, name: 'Structural Engineering', subtitle: 'Modal stiffness & flex suppression', accent: '#75a8a0' },
  { id: 'balancing', index: 10, name: 'Balance Calibration', subtitle: 'Static & two-plane dynamic trimming', accent: '#d4b572' },
  { id: 'interchange', index: 11, name: 'Modular Systems', subtitle: 'Quick-swap rings, dampers & inserts', accent: '#7e9ec9' },
];

const BODY_GENS = [
  'Hobby Grade',
  'Workshop',
  'Machined',
  'Precision',
  'Aerospace',
  'Instrument',
  'Bespoke',
  'Composite',
  'Experimental',
  'Singular',
];

interface BodyBlueprint {
  familyId: string;
  costBase: number;
  currency: 'spinPoints' | 'materials' | 'researchData';
  nodes: Array<{
    name: string;
    desc: string;
    tradeoff?: string;
    effect: StatEffect;
    maxLevel?: number;
    minPrestige?: number;
  }>;
}

const BODY_BLUEPRINTS: BodyBlueprint[] = [
  {
    familyId: 'body_frame',
    costBase: 20,
    currency: 'spinPoints',
    nodes: [
      { name: 'Trimmed Mold Parting Lines', desc: 'Shaves sharp plastic flash off starter edges.', effect: { aeroDragMul: 0.96, stabilityAdd: 0.8 } },
      { name: 'Reinforced Bridge Webs', desc: 'Stiffens the thin neck between bearing bore and arms.', effect: { vibrationMul: 0.94, stabilityAdd: 1.2 } },
      { name: 'CNC Chamfered Perimeter', desc: 'Bevels square walls to slice cleaner through ambient air.', effect: { aeroDragMul: 0.92, spinPointMul: 1.05 } },
      { name: 'Hollowed Interior Pockets', desc: 'Clears dead center mass so rim ratio improves.', effect: { inertiaMul: 1.03, spinTorqueMul: 1.05 } },
      { name: 'Monolithic Billet Body', desc: 'Replaces multi-piece bolted shell with single solid block.', effect: { imbalanceMul: 0.88, stabilityAdd: 2.0, durabilityMul: 1.2 } },
      { name: 'Isogrid Core Relief', desc: 'Aerospace triangular ribbing preserves stiffness at low center mass.', effect: { inertiaMul: 1.05, vibrationMul: 0.9 } },
      { name: 'Swept Toroidal Waist', desc: 'Sculpts body cross-section to eliminate vortex shedding.', effect: { aeroDragMul: 0.86, acousticClarity: 0.08 } },
      { name: 'Thickened Flywheel Skirt', desc: 'Adds outer rim depth for commanding coast persistence.', tradeoff: 'Heavier body feels slower during quick flicks.', effect: { inertiaAdd: 0.85, massAdd: 12, spinTorqueMul: 0.98 } },
      { name: 'Multi-Material Co-Bonded Chassis', desc: 'Fuses dense rim rings around a hyper-stiff low-density spine.', effect: { inertiaAdd: 1.1, stabilityAdd: 3.0, aeroDragMul: 0.88 } },
      { name: 'Zero-Flex Continuum Frame', desc: 'Topology-optimized monocoque eliminating measurable arm deflection.', effect: { inertiaMul: 1.08, vibrationMul: 0.78, spinPointMul: 1.24 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'arm_geom',
    costBase: 24,
    currency: 'spinPoints',
    nodes: [
      { name: 'Rounded Leading Edges', desc: 'Softens blunt flat arm fronts that trap air.', effect: { aeroDragMul: 0.94 } },
      { name: 'Symmetrical Foil Taper', desc: 'Thins trailing edge to minimize wake turbulence.', effect: { aeroDragMul: 0.91, acousticClarity: 0.04 } },
      { name: 'Reduced Frontal Profile', desc: 'Streamlines arm waist height where velocity is highest.', effect: { aeroDragMul: 0.89, maxRpmBonus: 350 } },
      { name: 'Extended Radius Reach', desc: 'Pushes weight tips outward to boost angular momentum squared.', tradeoff: 'Larger sweep increases air resistance slightly.', effect: { inertiaAdd: 0.7, aeroDragMul: 1.03, spinPointMul: 1.06 } },
      { name: 'Swept-Back Tip Fairing', desc: 'Angles outer arm shoulders for whisper-quiet air parting.', effect: { aeroDragMul: 0.87, acousticClarity: 0.09 } },
      { name: 'Micro-Vortex Dimple Band', desc: 'Golf-ball style dimpling trips laminar stall into cleaner flow.', effect: { aeroDragMul: 0.85, maxRpmBonus: 600 } },
      { name: 'Knife-Edge Trailing Splitter', desc: 'Cuts rear pressure drag during rapid deceleration.', effect: { aeroDragMul: 0.83, vibrationMul: 0.9 } },
      { name: 'Counter-Twist Stiffness Profile', desc: 'Prevents high-speed centrifugal twist across long arms.', effect: { stabilityAdd: 2.5, aeroDragMul: 0.88 } },
      { name: 'Biomimetic Silent Scallops', desc: 'Owl-wing edge serrations silence wind whoosh above 4,000 RPM.', effect: { acousticClarity: 0.16, aeroDragMul: 0.82 } },
      { name: 'Slipstream Boundary Blade', desc: 'Ideal aero profile slicing through air with near-zero wake.', effect: { aeroDragMul: 0.74, maxRpmBonus: 1800, spinPointMul: 1.18 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'outer_wt',
    costBase: 28,
    currency: 'spinPoints',
    nodes: [
      { name: 'Pressed Steel Slug Weights', desc: 'Replaces hollow starter cutouts with basic metal inserts.', effect: { massAdd: 10, inertiaAdd: 0.32, spinPointMul: 1.05 } },
      { name: 'Chamfered Brass Cylinders', desc: 'Boosts rim density with machined copper-zinc weights.', effect: { massAdd: 14, inertiaAdd: 0.58, acousticClarity: 0.04 } },
      { name: 'Threaded Copper End-Caps', desc: 'Locks dense peripheral caps cleanly into arm bores.', effect: { massAdd: 16, inertiaAdd: 0.78, stabilityAdd: 1.2 } },
      { name: 'Matched-Mass Weight Trio', desc: 'Pairs each outer weight within 0.02 grams for true balance.', effect: { imbalanceMul: 0.86, stabilityAdd: 1.6 } },
      { name: 'Recessed Flush Ballast Rings', desc: 'Keeps heavy metal enclosed inside aerodynamic pocket walls.', effect: { inertiaAdd: 0.95, aeroDragMul: 0.93 } },
      { name: 'High-Density Tungsten Plugs', desc: 'Packs extreme inertia into compact tip volume.', tradeoff: 'Requires stronger flicks to reach top RPM.', effect: { massAdd: 24, inertiaAdd: 1.55, spinTorqueMul: 0.96 } },
      { name: 'Stepped Concentric Mass Bands', desc: 'Shifts center of mass millimeter-closer to the outer arc.', effect: { inertiaAdd: 1.35, stabilityAdd: 2.0 } },
      { name: 'Depleted-Alloy Core Inserts', desc: 'Ultra-dense sintered capsules maximizing moment per cubic millimeter.', effect: { inertiaAdd: 2.1, massAdd: 26, spinPointMul: 1.16 } },
      { name: 'Fluted Inertia Fly-Rings', desc: 'External precision rings storing massive gyroscopic angular momentum.', effect: { inertiaAdd: 2.6, stabilityAdd: 3.2, aeroDragMul: 0.94 } },
      { name: 'Singularity-Core Rim Weights', desc: 'Experimental ultra-density ballast cylinders delivering immense coast times.', effect: { inertiaAdd: 4.5, stabilityAdd: 4.2, spinPointMul: 1.28 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'center_hub',
    costBase: 18,
    currency: 'spinPoints',
    nodes: [
      { name: 'Flat Thumb-Grip Buttons', desc: 'Replaces wobbly loose plastic caps with snug metal buttons.', effect: { stabilityAdd: 1.4, vibrationMul: 0.94 } },
      { name: 'Concave Finger Dishes', desc: 'Centers fingertip naturally over the exact spin axis.', effect: { spinTorqueMul: 1.07, stabilityAdd: 1.5 } },
      { name: 'Micro-Knurled Perimeter Ring', desc: 'Improves grip control without adding slipping chatter.', effect: { spinTorqueMul: 1.08, imbalanceMul: 0.94 } },
      { name: 'Deep-Thread Brass Spindle', desc: 'Prevents button threads from backing out under vibration.', effect: { durabilityMul: 1.18, vibrationMul: 0.92 } },
      { name: 'Inner-Race Step Contact', desc: 'Clears outer seal completely so cap never rubs rotating shell.', effect: { frictionMul: 0.9, viscousDragMul: 0.92 } },
      { name: 'Radial Mass-Balanced Caps', desc: 'Balances cap faces dynamically to eliminate thumb buzz.', effect: { imbalanceMul: 0.88, acousticClarity: 0.06 } },
      { name: 'Low-Profile Slip Cap Profile', desc: 'Cuts hand interference and center turbulence.', effect: { aeroDragMul: 0.93, spinTorqueMul: 1.06 } },
      { name: 'Acoustic Resonance Dome', desc: 'Shapes interior cavity beneath cap for warm tonal sustain.', effect: { acousticClarity: 0.14, vibrationMul: 0.9 } },
      { name: 'Titanium Floating Micro-Button', desc: 'Whisper-light rigid hub transferring pure crisp feedback.', effect: { stabilityAdd: 2.8, frictionMul: 0.91, thermalDissipationMul: 1.15 } },
      { name: 'Zero-Pinch Precision Clutch Hub', desc: 'Locks axial geometry ideally regardless of finger squeeze force.', effect: { frictionMul: 0.84, stabilityAdd: 4.0, spinTorqueMul: 1.15 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'housing',
    costBase: 26,
    currency: 'spinPoints',
    nodes: [
      { name: 'Square Bore Facing', desc: 'Stops the cheap starter bearing from sitting crooked.', effect: { imbalanceMul: 0.92, frictionMul: 0.94 } },
      { name: 'Precision Retaining Circlip', desc: 'Holds outer race evenly with zero glue seepage.', effect: { stabilityAdd: 1.5, durabilityMul: 1.14 } },
      { name: 'Threaded Lock-Ring Collar', desc: 'Replaces friction glue with removable zero-warp clamping.', effect: { stabilityAdd: 2.0, clearanceStability: 0.08 } },
      { name: 'Stress-Relieved Press Seat', desc: 'Prevents tight housing walls from crushing outer race roundness.', effect: { frictionMul: 0.9, vibrationMul: 0.9 } },
      { name: 'Self-Centering Taper Sleeve', desc: 'Automatically aligns bore axis during bearing swaps.', effect: { imbalanceMul: 0.86, stabilityAdd: 1.8 } },
      { name: 'Thermal-Matched Adapter Ring', desc: 'Equalizes expansion rate between aluminum body and steel bearing.', effect: { clearanceStability: 0.12, thermalDissipationMul: 1.16 } },
      { name: 'Harmonic Isolation Liner', desc: 'Thin metallic mesh decouples body buzz from rolling race.', effect: { vibrationMul: 0.84, acousticClarity: 0.1 } },
      { name: 'Titanium Retention Cage', desc: 'Feather-stiff bore reinforcement resisting high-G launch shock.', effect: { durabilityMul: 1.32, stabilityAdd: 2.6 } },
      { name: 'Micro-Adjustable Zero-Runout Mount', desc: 'Three-point set calibration dials coaxiality under 1 micron.', effect: { imbalanceMul: 0.78, frictionMul: 0.88 } },
      { name: 'Monoblock Optical Seat', desc: 'Direct laser-lapped bore interface with zero parasitic stress.', effect: { frictionMul: 0.84, clearanceStability: 0.2, spinPointMul: 1.2 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'weight_dist',
    costBase: 32,
    currency: 'spinPoints',
    nodes: [
      { name: 'Outer-Bias Mass Shift', desc: 'Moves metal outward from inner walls without adding weight.', effect: { inertiaMul: 1.04, spinTorqueMul: 1.02 } },
      { name: 'Core Material Relief', desc: 'Carves unproductive central mass away from the hub.', effect: { inertiaMul: 1.04, aeroDragMul: 0.96 } },
      { name: 'Optimal Gyration Radius', desc: 'Aligns bulk mass ratio to maximize momentum per gram.', effect: { inertiaMul: 1.06, stabilityAdd: 1.5 } },
      { name: 'Symmetrical Moment Arm Tuning', desc: 'Equalizes rotational energy across all spinner lobes.', effect: { imbalanceMul: 0.88, vibrationMul: 0.9 } },
      { name: 'Low-CG Vertical Centering', desc: 'Aligns mass plane directly through bearing ball centerline.', effect: { stabilityAdd: 2.6, imbalanceMul: 0.86 } },
      { name: 'Dual-Ring Inertia Distribution', desc: 'Balances mid-radius stiffness with outer-radius flywheel bite.', effect: { inertiaAdd: 0.8, stabilityAdd: 2.0 } },
      { name: 'Dynamic Precession Canceler', desc: 'Ratios axial and transverse inertia to resist hand wobble.', effect: { stabilityAdd: 3.0, vibrationMul: 0.84 } },
      { name: 'Rim-Concentration Architecture', desc: 'Concentrates over 82% of total mass at outer arc.', effect: { inertiaMul: 1.1, spinTorqueMul: 0.96 } },
      { name: 'Harmonic Inertial Coupling', desc: 'Tames whip-oscillation during ultra-high-RPM starts.', effect: { maxRpmBonus: 1100, stabilityAdd: 2.8 } },
      { name: 'Ideal Flywheel Distribution', desc: 'Approaches the theoretical thin-ring moment of inertia limit.', effect: { inertiaMul: 1.16, spinPointMul: 1.22 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'alloy_treat',
    costBase: 38,
    currency: 'spinPoints',
    nodes: [
      { name: 'Stress-Relief Oven Soak', desc: 'Settles residual casting warps across cheap alloys.', effect: { stabilityAdd: 1.2, durabilityMul: 1.12 } },
      { name: 'Uniform Density Billet Grade', desc: 'Eliminates hidden air pockets that cause phantom wobble.', effect: { imbalanceMul: 0.87, durabilityMul: 1.15 } },
      { name: 'Precipitation Age Hardening', desc: 'Increases structural modulus for crisper spin response.', effect: { vibrationMul: 0.9, acousticClarity: 0.06 } },
      { name: 'Vacuum Degassed Melt', desc: 'Produces ultra-clean homogeneous grain boundaries.', effect: { durabilityMul: 1.26, acousticClarity: 0.08 } },
      { name: 'Cryogenic Soak Stabilization', desc: 'Transforms retained stresses into ultra-stable crystalline alignment.', effect: { clearanceStability: 0.1, stabilityAdd: 2.0 } },
      { name: 'Fine-Grain Ultrasonic Casting', desc: 'Boosts alloy damping purity and edge finish precision.', effect: { acousticClarity: 0.12, aeroDragMul: 0.93 } },
      { name: 'High-Modulus Composite Infusion', desc: 'Strengthens arm spine without penalty mass.', effect: { inertiaMul: 1.05, vibrationMul: 0.86 } },
      { name: 'Directional Grain Alignment', desc: 'Orients metallic lattice radially along centrifugal load lines.', effect: { maxRpmBonus: 1300, durabilityMul: 1.35 } },
      { name: 'Nanotwinned Strengthening', desc: 'Achieves extreme stiffness and pristine sustained ring.', effect: { stabilityAdd: 3.4, acousticClarity: 0.18, spinPointMul: 1.15 } },
      { name: 'Atomically Ordered Alloy Matrix', desc: 'Zero micro-porosity, uniform density, supreme inertia yield.', effect: { inertiaMul: 1.14, durabilityMul: 1.6, researchMul: 1.15 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'finishing',
    costBase: 22,
    currency: 'spinPoints',
    nodes: [
      { name: 'Fine Grit Wet Sanding', desc: 'Knocks down tactile ridges causing wind whistle.', effect: { aeroDragMul: 0.95, acousticClarity: 0.03 } },
      { name: 'Ceramic Bead-Blast Satin', desc: 'Creates subtle matte texture for clean handling.', effect: { durabilityMul: 1.1, spinTorqueMul: 1.04 } },
      { name: 'Hard-Coat Type III Anodize', desc: 'Toughens aluminum skins against surface scratches.', effect: { durabilityMul: 1.22, thermalDissipationMul: 1.08 } },
      { name: 'Electropolished Gloss Skin', desc: 'Reduces boundary-layer skin drag along fast arm tips.', effect: { aeroDragMul: 0.9, acousticClarity: 0.06 } },
      { name: 'PVD Titanium Nitride Shield', desc: 'Thin metallic ceramic armor yielding razor crisp sheen.', effect: { durabilityMul: 1.3, aeroDragMul: 0.93 } },
      { name: 'DLC Diamond-Like Carbon', desc: 'Ultra-low surface energy finish shedding dust and air.', effect: { aeroDragMul: 0.87, durabilityMul: 1.4, frictionMul: 0.95 } },
      { name: 'Hydrophobic Fluorine Micro-Coat', desc: 'Eliminates humidity weight creep and fingerprint film.', effect: { aeroDragMul: 0.89, stabilityAdd: 1.5 } },
      { name: 'Radiative Thermal Black Coat', desc: 'Emits accumulated friction heat rapidly into surrounding air.', effect: { thermalDissipationMul: 1.35 } },
      { name: 'Super-Slippery Aero Nano-Skin', desc: 'Cuts viscous air shear around outer rim contours.', effect: { aeroDragMul: 0.82, maxRpmBonus: 900 } },
      { name: 'Mirror-Vacuum Optical Finish', desc: 'Sub-wavelength surface finish sliding silently through air.', effect: { aeroDragMul: 0.78, spinPointMul: 1.2, acousticClarity: 0.14 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'structural',
    costBase: 42,
    currency: 'spinPoints',
    nodes: [
      { name: 'Triangulated Arm Root', desc: 'Reinforces stress risers where centrifugal force concentrates.', effect: { durabilityMul: 1.15, vibrationMul: 0.93 } },
      { name: 'Balanced Fillet Radii', desc: 'Smooths sharp inner corners that trap resonant hum.', effect: { acousticClarity: 0.06, stabilityAdd: 1.2 } },
      { name: 'Modal Frequency Shift', desc: 'Pushes arm flex modes safely above typical RPM bands.', effect: { vibrationMul: 0.87, stabilityAdd: 1.8 } },
      { name: 'Torsional Box Section', desc: 'Resists twist during aggressive side-flick launches.', effect: { spinTorqueMul: 1.09, imbalanceMul: 0.9 } },
      { name: 'Zero-Creep Rim Bonding', desc: 'Eliminates micro-shift of heavy inserts after thousands of spins.', effect: { durabilityMul: 1.28, imbalanceMul: 0.86 } },
      { name: 'Internal Harmonic Truss', desc: 'Cross-bracing micro-architecture cuts flutter above 5,000 RPM.', effect: { maxRpmBonus: 1000, vibrationMul: 0.83 } },
      { name: 'Gyro-Stiff Center Plate', desc: 'Anchors bearing axis cleanly under violent flips.', effect: { stabilityAdd: 3.0, durabilityMul: 1.22 } },
      { name: 'Centrifugal Load Relief Arch', desc: 'Distributes extreme RPM tension evenly toward the rim.', effect: { maxRpmBonus: 1500, inertiaMul: 1.04 } },
      { name: 'Composite Damping Core', desc: 'Embeds silent visco-elastic layer inside metallic shell.', effect: { vibrationMul: 0.74, acousticClarity: 0.15 } },
      { name: 'Absolute Rigid Monostructure', desc: 'Structural integrity unaffected across every reachable spin speed.', effect: { stabilityAdd: 4.5, maxRpmBonus: 2600, spinPointMul: 1.22 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'balancing',
    costBase: 30,
    currency: 'spinPoints',
    nodes: [
      { name: 'Gravity Knife-Edge Check', desc: 'Spots heavy arm bias by resting spinner on parallel rails.', effect: { imbalanceMul: 0.9, stabilityAdd: 1.2 } },
      { name: 'Static Micro-Drill Trim', desc: 'Shaves tenths of a gram from the heavy lobe.', effect: { imbalanceMul: 0.87, vibrationMul: 0.92 } },
      { name: 'Radial Center-of-Mass Laser', desc: 'Aligns geometric centroid onto bearing center.', effect: { imbalanceMul: 0.85, frictionMul: 0.95 } },
      { name: 'Weighted Grub-Screw Matrix', desc: 'Threaded tungsten trim screws enable fine balance tuning.', effect: { imbalanceMul: 0.82, stabilityAdd: 2.0 } },
      { name: 'Single-Plane Strobe Balance', desc: 'Uses spinning strobe phase to pinpoint dynamic wobble.', effect: { imbalanceMul: 0.8, vibrationMul: 0.86 } },
      { name: 'Two-Plane Dynamic Trim', desc: 'Eliminates couple-unbalance causing figure-eight tilt.', effect: { imbalanceMul: 0.75, stabilityAdd: 2.8 } },
      { name: 'Harmonic Counter-Weight Tuning', desc: 'Offsets subtle hub asymmetry during high-speed sweeps.', effect: { vibrationMul: 0.82, acousticClarity: 0.1 } },
      { name: 'ISO G0.4 Instrument Balance', desc: 'Brings residual unbalance into precision gyroscope range.', effect: { imbalanceMul: 0.7, stabilityAdd: 3.4, frictionMul: 0.92 } },
      { name: 'Self-Trimming Mercury-Free Ring', desc: 'Passive micro-mass ring glides to neutralize slight drift.', effect: { imbalanceMul: 0.65, vibrationMul: 0.78 } },
      { name: 'Zero-Eccentricity Calibration', desc: 'Spin axis locks dead-center like an optical flywheel.', effect: { imbalanceMul: 0.55, stabilityAdd: 5.0, spinPointMul: 1.25 }, maxLevel: 6 },
    ],
  },
  {
    familyId: 'interchange',
    costBase: 45,
    currency: 'materials',
    nodes: [
      { name: 'Quick-Swap Arm Plugs', desc: 'Standardizes insert sockets for effortless tuning.', effect: { materialMul: 1.15, spinTorqueMul: 1.05 } },
      { name: 'Threaded Trim Ring Bus', desc: 'Enables modular perimeter mass rings.', effect: { inertiaAdd: 0.65, materialMul: 1.12 } },
      { name: 'Tool-Less Cap Couplers', desc: 'Fast button swaps for acoustic or tactile tuning.', effect: { acousticClarity: 0.08, durabilityMul: 1.15 } },
      { name: 'Dual-Density Insert Kit', desc: 'Pairs brass inner collars with tungsten outer plugs.', effect: { inertiaAdd: 0.95, stabilityAdd: 1.8 } },
      { name: 'Snap-In Aero Shrouds', desc: 'Optional curved shells tame turbulent cross-winds.', effect: { aeroDragMul: 0.88, maxRpmBonus: 650 } },
      { name: 'Tuned Damper Cartridge', desc: 'Swappable internal cartridges filter specific RPM buzz.', effect: { vibrationMul: 0.82, acousticClarity: 0.12 } },
      { name: 'Modular Thermal Sleeve', desc: 'Slips copper or ceramic heat sinks around bearing hub.', effect: { thermalDissipationMul: 1.38 } },
      { name: 'Counter-Rotating Micro-Ring', desc: 'Balances sudden launch torque kick seamlessly.', effect: { stabilityAdd: 3.4, spinTorqueMul: 1.14 } },
      { name: 'Precision Magnetic Latch Grid', desc: 'Locks modular weights with zero thread-play asymmetry.', effect: { imbalanceMul: 0.78, inertiaAdd: 1.4 } },
      { name: 'Universal Hyper-Build Platform', desc: 'Maximum mechanical synergy across every equipped slot.', effect: { spinPointMul: 1.35, researchMul: 1.25, materialMul: 1.3 }, maxLevel: 6, minPrestige: 1 },
    ],
  },
];

export const BODY_UPGRADES: UpgradeNodeDef[] = [];

for (const bp of BODY_BLUEPRINTS) {
  let prevId: string | null = null;
  bp.nodes.forEach((n, idx) => {
    const id = `bd_${bp.familyId}_${idx + 1}`;
    const tierScale = Math.pow(idx + 1, 2.08);
    const baseCost = Math.round(bp.costBase * tierScale);
    BODY_UPGRADES.push({
      id,
      familyId: bp.familyId,
      tier: idx + 1,
      generation: BODY_GENS[idx],
      name: n.name,
      description: n.desc,
      tradeoff: n.tradeoff,
      baseCost,
      costCurrency: bp.currency,
      costGrowth: bp.currency === 'spinPoints' ? 1.5 : 1.62,
      maxLevel: n.maxLevel ?? 5,
      prerequisites: prevId ? [prevId] : [],
      minPrestige: n.minPrestige,
      effectPerLevel: n.effect,
    });
    prevId = id;
  });
}

export const BODY_UPGRADE_MAP: Record<string, UpgradeNodeDef> = Object.fromEntries(
  BODY_UPGRADES.map((u) => [u.id, u]),
);
