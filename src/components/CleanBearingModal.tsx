import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Brush, CheckCircle2, Droplets, Wind, Wrench, X } from 'lucide-react';
import {
  advanceHoldStepProgress,
  createBearingDroplets,
  createBearingGrimeSpots,
  DropletSpot,
  GrimeSpot,
  scrubGrimeAtPoint,
} from '../game/maintenance';
import { formatNum } from '../game/physics';

export type CleanStep = 'soak' | 'scrub' | 'dry' | 'done';

interface CleanBearingModalProps {
  bearingCondition: number;
  temperatureC: number;
  maintenanceCost: number;
  spinPoints: number;
  onComplete: () => void;
  onQuickService: () => void;
  onClose: () => void;
  onPlaySplash?: () => void;
  onPlayScrub?: () => void;
  onSetDryAir?: (active: boolean, intensity?: number) => void;
}

const BALL_ANGLES = Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2);

export function CleanBearingModal({
  bearingCondition,
  temperatureC,
  maintenanceCost,
  spinPoints,
  onComplete,
  onQuickService,
  onClose,
  onPlaySplash,
  onPlayScrub,
  onSetDryAir,
}: CleanBearingModalProps) {
  const [step, setStep] = useState<CleanStep>('soak');
  const [soakPct, setSoakPct] = useState(0);
  const [scrubPct, setScrubPct] = useState(0);
  const [dryPct, setDryPct] = useState(0);

  const [soakHeld, setSoakHeld] = useState(false);
  const [dryHeld, setDryHeld] = useState(false);
  const [grimeSpots, setGrimeSpots] = useState<GrimeSpot[]>(() =>
    createBearingGrimeSpots(10, bearingCondition),
  );
  const [droplets] = useState<DropletSpot[]>(() => createBearingDroplets(12));
  const [brushPos, setBrushPos] = useState<{ x: number; y: number } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastScrubTickRef = useRef(0);
  const completedFiredRef = useRef(false);
  const rafRef = useRef(0);
  const lastFrameRef = useRef(0);

  // Stop dry-air audio when closing or leaving dry step
  useEffect(() => {
    if (step !== 'dry' || !dryHeld) {
      onSetDryAir?.(false, 0);
    } else {
      onSetDryAir?.(true, 0.35 + (dryPct / 100) * 0.45);
    }
  }, [step, dryHeld, dryPct, onSetDryAir]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      onSetDryAir?.(false, 0);
    };
  }, [onSetDryAir]);

  // Smooth hold loop for Soak & Dry
  useEffect(() => {
    const active = (step === 'soak' && soakHeld) || (step === 'dry' && dryHeld);
    if (!active) return;
    lastFrameRef.current = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;
      if (step === 'soak') {
        setSoakPct((prev) => {
          const next = advanceHoldStepProgress(prev, dt, 58);
          if (next >= 100) {
            setSoakHeld(false);
            setStep('scrub');
          }
          return next;
        });
      } else if (step === 'dry') {
        setDryPct((prev) => {
          const next = advanceHoldStepProgress(prev, dt, 64);
          if (next >= 100) {
            setDryHeld(false);
            setStep('done');
          }
          return next;
        });
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [step, soakHeld, dryHeld]);

  // Fire completion callback once
  useEffect(() => {
    if (step === 'done' && !completedFiredRef.current) {
      completedFiredRef.current = true;
      onSetDryAir?.(false, 0);
      onComplete();
    }
  }, [step, onComplete, onSetDryAir]);

  const applyBrushAtClientPos = useCallback(
    (clientX: number, clientY: number) => {
      if (step !== 'scrub' || !svgRef.current) return;
      const rect = svgRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const radius = Math.min(rect.width, rect.height) * 0.48;
      const normX = (clientX - cx) / Math.max(1, radius);
      const normY = (clientY - cy) / Math.max(1, radius);

      setBrushPos({
        x: Math.max(-1.05, Math.min(1.05, normX)),
        y: Math.max(-1.05, Math.min(1.05, normY)),
      });

      setGrimeSpots((prev) => {
        const res = scrubGrimeAtPoint(prev, normX, normY, 0.42, 0.44);
        setScrubPct(res.progress);
        if (res.removed > 0.01) {
          const now = performance.now();
          if (now - lastScrubTickRef.current > 85) {
            lastScrubTickRef.current = now;
            onPlayScrub?.();
          }
        }
        if (res.progress >= 96) {
          setScrubPct(100);
          setScrubbing(false);
          setStep('dry');
        }
        return res.spots;
      });
    },
    [step, onPlayScrub],
  );

  const handleScrubPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (step !== 'scrub') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setScrubbing(true);
    applyBrushAtClientPos(e.clientX, e.clientY);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (step !== 'scrub' || !scrubbing) return;
    applyBrushAtClientPos(e.clientX, e.clientY);
  };

  const handleScrubPointerEnd = () => {
    setScrubbing(false);
    setBrushPos(null);
  };

  // Visual solvent fill ratio & grime clarity during Soak
  const fluidFillPct = step === 'soak' ? soakPct : step === 'scrub' ? 10 : 0;
  const dryFactor = step === 'dry' ? dryPct / 100 : step === 'done' ? 1 : 0;
  const soakClarity = soakPct / 100;
  const steelSheen = step === 'done' ? 1 : step === 'dry' ? 0.4 + dryFactor * 0.6 : step === 'scrub' ? scrubPct / 240 : 0;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Clean Bearing Maintenance"
      data-testid="clean-bearing-modal"
    >
      <div className="w-full max-w-md rounded-lg border border-white/15 bg-[#0d1016] text-slate-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-slate-100">Degrease &amp; Clean Bearing</h2>
            <p className="text-[11px] font-mono-num text-slate-400">
              Cond {Math.round(bearingCondition)}% · Temp {temperatureC.toFixed(1)}°C
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cleaning modal"
            className="p-1.5 rounded border border-white/10 text-slate-400 hover:text-slate-100 hover:border-white/25"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 gap-1 px-4 pt-3 text-[11px]">
          {[
            { id: 'soak' as const, label: '1 · Soak', pct: soakPct, icon: Droplets },
            { id: 'scrub' as const, label: '2 · Scrub', pct: scrubPct, icon: Brush },
            { id: 'dry' as const, label: '3 · Dry', pct: dryPct, icon: Wind },
          ].map((s) => {
            const Icon = s.icon;
            const isActive = step === s.id;
            const isDone = s.pct >= 100 || step === 'done';
            return (
              <div
                key={s.id}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded border ${
                  isDone
                    ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-200'
                    : isActive
                      ? 'border-sky-400/55 bg-sky-500/15 text-sky-100'
                      : 'border-white/10 bg-white/[0.02] text-slate-500'
                }`}
              >
                <span className="inline-flex items-center gap-1 font-medium">
                  <Icon className="w-3 h-3" />
                  {s.label}
                </span>
                <span className="font-mono-num text-[10px]">{Math.round(s.pct)}%</span>
              </div>
            );
          })}
        </div>

        {/* Interactive Bearing Bath / Raceway Stage */}
        <div className="px-4 py-4">
          <div className="relative mx-auto w-[236px] h-[236px] rounded-full border border-white/12 bg-[#080a0f] overflow-hidden flex items-center justify-center">
            {/* Solvent Bath Liquid Overlay (Soak) */}
            {fluidFillPct > 0 && (
              <div
                className="absolute inset-x-0 bottom-0 z-20 pointer-events-none transition-[height] duration-75 border-t border-sky-300/75"
                style={{
                  height: `${Math.min(100, fluidFillPct)}%`,
                  background:
                    step === 'soak'
                      ? `linear-gradient(180deg, rgba(${Math.round(56 + (1 - soakClarity) * 110)}, ${Math.round(189 - (1 - soakClarity) * 65)}, ${Math.round(248 - (1 - soakClarity) * 165)}, 0.34), rgba(14, 116, 144, 0.48))`
                      : 'rgba(56, 189, 248, 0.14)',
                }}
              />
            )}

            {/* Interactive SVG Bearing */}
            <svg
              ref={svgRef}
              viewBox="-120 -120 240 240"
              className={`relative z-10 w-[216px] h-[216px] touch-none ${
                step === 'scrub' ? 'cursor-crosshair' : 'cursor-default'
              }`}
              onPointerDown={handleScrubPointerDown}
              onPointerMove={handleScrubPointerMove}
              onPointerUp={handleScrubPointerEnd}
              onPointerCancel={handleScrubPointerEnd}
              onPointerLeave={handleScrubPointerEnd}
              data-testid="clean-bearing-svg"
            >
              <defs>
                <radialGradient id="cleanOuterRace" cx="45%" cy="35%" r="65%">
                  <stop offset="0%" stopColor={steelSheen > 0.5 ? '#c6d4e5' : '#7b8494'} />
                  <stop offset="70%" stopColor={steelSheen > 0.5 ? '#6d7a8e' : '#3d4552'} />
                  <stop offset="100%" stopColor="#1e242e" />
                </radialGradient>
                <radialGradient id="cleanBall" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#f1f5f9" />
                  <stop offset="55%" stopColor="#94a3b8" />
                  <stop offset="100%" stopColor="#334155" />
                </radialGradient>
              </defs>

              {/* Outer race */}
              <circle cx="0" cy="0" r="102" fill="url(#cleanOuterRace)" stroke="#1e293b" strokeWidth="3" />
              {/* Raceway channel */}
              <circle cx="0" cy="0" r="82" fill="#11161f" stroke="#475569" strokeWidth="2" />
              {/* Inner race */}
              <circle cx="0" cy="0" r="56" fill="url(#cleanOuterRace)" stroke="#334155" strokeWidth="2" />
              {/* Bore */}
              <circle cx="0" cy="0" r="32" fill="#07090e" stroke="#1e293b" strokeWidth="2" />

              {/* Ball retainer track */}
              <circle cx="0" cy="0" r="69" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="8 6" opacity="0.5" />

              {/* 8 Precision balls */}
              {BALL_ANGLES.map((ang, idx) => (
                <circle
                  key={idx}
                  cx={Math.cos(ang) * 69}
                  cy={Math.sin(ang) * 69}
                  r="11.5"
                  fill="url(#cleanBall)"
                  stroke="#1e293b"
                  strokeWidth="1"
                />
              ))}

              {/* Grime deposits (soften during Soak, erased individually during Scrub) */}
              {step !== 'dry' && step !== 'done' && grimeSpots.map((spot) => {
                if (spot.opacity <= 0.01) return null;
                const x = Math.cos(spot.angleRad) * (spot.radiusNorm * 96);
                const y = Math.sin(spot.angleRad) * (spot.radiusNorm * 96);
                const visualOpacity = step === 'soak' ? spot.opacity * (1 - soakClarity * 0.35) : spot.opacity;
                return (
                  <circle
                    key={spot.id}
                    cx={x}
                    cy={y}
                    r={spot.size}
                    fill="#3a2815"
                    opacity={visualOpacity * 0.9}
                  />
                );
              })}

              {/* Solvent bubbles while soaking */}
              {step === 'soak' && soakHeld && [0, 1, 2, 3, 4, 5].map((i) => (
                <circle
                  key={i}
                  cx={Math.sin(i * 1.7 + soakPct * 0.2) * 74}
                  cy={Math.cos(i * 2.1 + soakPct * 0.25) * 68}
                  r={3 + (i % 3) * 1.8}
                  fill="none"
                  stroke="#bae6fd"
                  strokeWidth="1.3"
                  opacity="0.72"
                />
              ))}

              {/* Wet droplets that shrink during Dry */}
              {(step === 'dry' || step === 'scrub') && droplets.map((drop) => {
                const remainScale = step === 'dry' ? Math.max(0, 1 - dryFactor) * drop.scale : 0.45 * drop.scale;
                if (remainScale <= 0.05) return null;
                const x = Math.cos(drop.angleRad) * (drop.radiusNorm * 102);
                const y = Math.sin(drop.angleRad) * (drop.radiusNorm * 102);
                return (
                  <circle
                    key={drop.id}
                    cx={x}
                    cy={y}
                    r={6.5 * remainScale}
                    fill="#7dd3fc"
                    opacity={step === 'dry' ? 0.78 * (1 - dryFactor * 0.8) : 0.3}
                  />
                );
              })}

              {/* Air-dry wind streaks */}
              {step === 'dry' && dryHeld && [-45, -18, 12, 42].map((yOff, idx) => (
                <line
                  key={idx}
                  x1={-105 + ((dryPct * 6 + idx * 35) % 85)}
                  y1={yOff}
                  x2={-52 + ((dryPct * 6 + idx * 35) % 85)}
                  y2={yOff}
                  stroke="#bae6fd"
                  strokeWidth="2"
                  strokeLinecap="round"
                  opacity="0.75"
                />
              ))}

              {/* Active brush cursor */}
              {step === 'scrub' && brushPos && (
                <circle
                  cx={brushPos.x * 112}
                  cy={brushPos.y * 112}
                  r="18"
                  fill="rgba(56, 189, 248, 0.2)"
                  stroke="#7dd3fc"
                  strokeWidth="1.8"
                />
              )}

              {/* Mirror sparkle on completion */}
              {step === 'done' && (
                <g stroke="#a7f3d0" strokeWidth="2.5" strokeLinecap="round" opacity="0.9">
                  <line x1="56" y1="-64" x2="56" y2="-46" />
                  <line x1="47" y1="-55" x2="65" y2="-55" />
                  <line x1="-60" y1="42" x2="-60" y2="54" />
                  <line x1="-66" y1="48" x2="-54" y2="48" />
                </g>
              )}
            </svg>
          </div>

          {/* Step-Specific Prompt & Primary Control */}
          <div className="mt-4 text-center">
            {step === 'soak' && (
              <>
                <p className="text-xs text-slate-300 mb-3">
                  Hold to immerse the bearing in degreaser solvent and loosen buildup.
                </p>
                <button
                  type="button"
                  data-testid="clean-soak-btn"
                  onPointerDown={() => {
                    setSoakHeld(true);
                    onPlaySplash?.();
                  }}
                  onPointerUp={() => setSoakHeld(false)}
                  onPointerLeave={() => setSoakHeld(false)}
                  onPointerCancel={() => setSoakHeld(false)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setSoakHeld(true);
                    }
                  }}
                  onKeyUp={() => setSoakHeld(false)}
                  className={`w-full py-2.5 rounded text-xs font-semibold transition-colors ${
                    soakHeld
                      ? 'bg-sky-400 text-[#081018]'
                      : 'bg-sky-500/25 border border-sky-400/50 text-sky-100 hover:bg-sky-500/35'
                  }`}
                >
                  {soakHeld ? `Soaking... ${Math.round(soakPct)}%` : 'Hold to Soak Bearing'}
                </button>
              </>
            )}

            {step === 'scrub' && (
              <>
                <p className="text-xs text-slate-300 mb-2">
                  Drag across the bearing raceway above to scrub off dissolved grime ({Math.round(scrubPct)}%).
                </p>
                <div className="h-2 w-full rounded bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-[width] duration-75"
                    style={{ width: `${scrubPct}%` }}
                  />
                </div>
              </>
            )}

            {step === 'dry' && (
              <>
                <p className="text-xs text-slate-300 mb-3">
                  Hold to blast compressed air across the raceway and dry out droplets.
                </p>
                <button
                  type="button"
                  data-testid="clean-dry-btn"
                  onPointerDown={() => setDryHeld(true)}
                  onPointerUp={() => setDryHeld(false)}
                  onPointerLeave={() => setDryHeld(false)}
                  onPointerCancel={() => setDryHeld(false)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setDryHeld(true);
                    }
                  }}
                  onKeyUp={() => setDryHeld(false)}
                  className={`w-full py-2.5 rounded text-xs font-semibold transition-colors ${
                    dryHeld
                      ? 'bg-cyan-300 text-[#081018]'
                      : 'bg-cyan-500/25 border border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/35'
                  }`}
                >
                  {dryHeld ? `Drying... ${Math.round(dryPct)}%` : 'Hold to Air-Dry Bearing'}
                </button>
              </>
            )}

            {step === 'done' && (
              <div className="space-y-3" data-testid="clean-complete-state">
                <div className="inline-flex items-center gap-1.5 text-emerald-300 text-sm font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  Bearing restored to 100% &amp; cooled to ambient
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 rounded text-xs font-semibold bg-emerald-500 text-[#07110d] hover:bg-emerald-400"
                >
                  Return to Lab
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer quick instant service fallback */}
        {step !== 'done' && (
          <div className="flex items-center justify-between px-4 py-2.5 border-t border-white/10 bg-[#090c11] text-[11px]">
            <span className="text-slate-400">Free full clean &amp; cooldown via mini-game</span>
            <button
              type="button"
              disabled={spinPoints < maintenanceCost}
              onClick={() => {
                onQuickService();
                onClose();
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded border ${
                spinPoints >= maintenanceCost
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-white/8 text-slate-600 cursor-not-allowed'
              }`}
            >
              <Wrench className="w-3 h-3" />
              Instant {formatNum(maintenanceCost)} SP
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
