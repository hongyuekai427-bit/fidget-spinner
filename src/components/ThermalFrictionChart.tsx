import { getTranslations } from '../game/i18n';
import { AMBIENT_TEMP_C, THERMAL_EXPANSION_ONSET_C, ThermalFrictionStats } from '../game/physics';
import { LanguageCode } from '../game/types';

export interface ThermalSamplePoint {
  tempC: number;
  frictionPct: number;
}

interface ThermalFrictionChartProps {
  samples: ThermalSamplePoint[];
  current: ThermalFrictionStats;
  temperatureC: number;
  language?: LanguageCode;
}

const CHART_W = 204;
const CHART_H = 58;
const PAD_L = 26;
const PAD_R = 26;
const PAD_T = 6;
const PAD_B = 6;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

export function ThermalFrictionChart({
  samples,
  current,
  temperatureC,
  language = 'en',
}: ThermalFrictionChartProps) {
  const t = getTranslations(language);
  const maxSampleTemp = samples.reduce((m, s) => Math.max(m, s.tempC), temperatureC);
  const maxSampleDrag = samples.reduce((m, s) => Math.max(m, s.frictionPct), current.thermalFrictionPct);

  const yMinTemp = AMBIENT_TEMP_C;
  const yMaxTemp = Math.max(120, Math.ceil((maxSampleTemp * 1.12) / 20) * 20);
  const yMinDrag = 0;
  const yMaxDrag = Math.max(60, Math.ceil((maxSampleDrag * 1.15) / 20) * 20);

  const count = Math.max(1, samples.length - 1);
  const toX = (idx: number) => PAD_L + (samples.length <= 1 ? PLOT_W : (idx / count) * PLOT_W);
  const toYTemp = (t: number) =>
    PAD_T + PLOT_H - Math.max(0, Math.min(1, (t - yMinTemp) / Math.max(1, yMaxTemp - yMinTemp))) * PLOT_H;
  const toYDrag = (d: number) =>
    PAD_T + PLOT_H - Math.max(0, Math.min(1, (d - yMinDrag) / Math.max(1, yMaxDrag - yMinDrag))) * PLOT_H;

  const tempPoints = samples.length
    ? samples.map((s, i) => `${toX(i).toFixed(1)},${toYTemp(s.tempC).toFixed(1)}`).join(' ')
    : `${PAD_L},${toYTemp(temperatureC).toFixed(1)} ${PAD_L + PLOT_W},${toYTemp(temperatureC).toFixed(1)}`;

  const dragPoints = samples.length
    ? samples.map((s, i) => `${toX(i).toFixed(1)},${toYDrag(s.frictionPct).toFixed(1)}`).join(' ')
    : `${PAD_L},${toYDrag(current.thermalFrictionPct).toFixed(1)} ${PAD_L + PLOT_W},${toYDrag(current.thermalFrictionPct).toFixed(1)}`;

  const tempAreaPath = samples.length > 1
    ? `M ${toX(0).toFixed(1)},${(PAD_T + PLOT_H).toFixed(1)} L ${samples
        .map((s, i) => `${toX(i).toFixed(1)},${toYTemp(s.tempC).toFixed(1)}`)
        .join(' L ')} L ${toX(samples.length - 1).toFixed(1)},${(PAD_T + PLOT_H).toFixed(1)} Z`
    : '';

  const onsetY = toYTemp(THERMAL_EXPANSION_ONSET_C);
  const lastTempY = toYTemp(temperatureC);
  const lastDragY = toYDrag(current.thermalFrictionPct);
  const lastX = samples.length > 1 ? toX(samples.length - 1) : PAD_L + PLOT_W;

  return (
    <div
      className="pointer-events-auto px-2.5 py-2 rounded border border-white/10 bg-[#0d1016]/90 w-[224px] hidden sm:flex flex-col justify-between"
      data-testid="thermal-friction-chart"
      title={t.thermalChartTitle}
    >
      {/* Header Legend */}
      <div className="flex items-center justify-between text-[10px] font-mono-num leading-none mb-1">
        <span className="text-orange-300 font-semibold">
          {temperatureC.toFixed(1)}°C
        </span>
        <span className="text-[9px] text-slate-500 uppercase tracking-wider font-sans">
          {t.tempDrag}
        </span>
        <span className="text-sky-300 font-semibold">
          +{current.thermalFrictionPct.toFixed(1)}%
        </span>
      </div>

      {/* Dual-Axis SVG Plot */}
      <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} className="w-full h-[58px] overflow-visible">
        <defs>
          <linearGradient id="tempFillGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fb923c" stopOpacity="0.30" />
            <stop offset="100%" stopColor="#fb923c" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Plot frame gridlines */}
        <line x1={PAD_L} y1={PAD_T} x2={PAD_L + PLOT_W} y2={PAD_T} stroke="rgba(255,255,255,0.06)" strokeWidth="0.7" />
        <line x1={PAD_L} y1={PAD_T + PLOT_H / 2} x2={PAD_L + PLOT_W} y2={PAD_T + PLOT_H / 2} stroke="rgba(255,255,255,0.06)" strokeWidth="0.7" />
        <line x1={PAD_L} y1={PAD_T + PLOT_H} x2={PAD_L + PLOT_W} y2={PAD_T + PLOT_H} stroke="rgba(255,255,255,0.14)" strokeWidth="0.8" />

        {/* Left Y-axis ticks (°C) */}
        <text x={PAD_L - 3} y={PAD_T + 3} textAnchor="end" fill="#fdba74" fontSize="6.5" fontFamily="monospace">
          {yMaxTemp}°
        </text>
        <text x={PAD_L - 3} y={PAD_T + PLOT_H} textAnchor="end" fill="#94a3b8" fontSize="6.5" fontFamily="monospace">
          {yMinTemp}°
        </text>

        {/* Right Y-axis ticks (+%) */}
        <text x={PAD_L + PLOT_W + 3} y={PAD_T + 3} textAnchor="start" fill="#7dd3fc" fontSize="6.5" fontFamily="monospace">
          +{yMaxDrag}%
        </text>
        <text x={PAD_L + PLOT_W + 3} y={PAD_T + PLOT_H} textAnchor="start" fill="#94a3b8" fontSize="6.5" fontFamily="monospace">
          0%
        </text>

        {/* 50°C thermal expansion onset threshold */}
        {onsetY > PAD_T + 2 && onsetY < PAD_T + PLOT_H - 2 && (
          <line
            x1={PAD_L}
            y1={onsetY}
            x2={PAD_L + PLOT_W}
            y2={onsetY}
            stroke="rgba(251,146,60,0.42)"
            strokeWidth="0.7"
            strokeDasharray="2.5 2.5"
          />
        )}

        {/* Temperature filled area + curve */}
        {tempAreaPath && <path d={tempAreaPath} fill="url(#tempFillGrad)" />}
        <polyline
          fill="none"
          stroke="#fb923c"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={tempPoints}
        />

        {/* Rolling Friction (+%) curve */}
        <polyline
          fill="none"
          stroke="#38bdf8"
          strokeWidth="1.4"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={dragPoints}
        />

        {/* Live tip markers */}
        <circle cx={lastX} cy={lastTempY} r="2.2" fill="#fb923c" />
        <circle cx={lastX} cy={lastDragY} r="2.0" fill="#38bdf8" />
      </svg>

      {/* Footer physical expansion readout */}
      <div className="flex items-center justify-between text-[9.5px] font-mono-num text-slate-400 leading-none mt-1">
        <span>{current.bearingSpec} · {current.bearingDiameterMm}mm</span>
        <span>α {(current.alphaPerC * 1e6).toFixed(1)}ppm</span>
        <span className="text-amber-200/90">ΔD {current.expansionMicrons.toFixed(1)}µm</span>
      </div>
    </div>
  );
}
