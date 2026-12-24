import { useState } from 'react';
import { BookOpen, Globe } from 'lucide-react';
import { GRAPHICS_PRESET_SPECS, MODEL_QUALITY_SPECS, resolveGraphicsConfig } from '../game/graphicsConfig';
import { getTranslations, LANGUAGE_OPTIONS } from '../game/i18n';
import {
  formatDuration,
  formatNum,
  getBearingUpgradeTotalLevels,
  getBodyUpgradeTotalLevels,
  getEvolutionTotalStages,
} from '../game/physics';
import { exportSaveBase64 } from '../game/save';
import {
  AudioSettings,
  CameraPreset,
  EffectiveStats,
  GraphicsPreset,
  GraphicsSettings,
  LanguageCode,
  ModelQuality,
  PhysicsState,
  RendererTelemetry,
  SaveDataV1,
} from '../game/types';

export function StatsPanel({
  save,
  physics,
  stats,
}: {
  save: SaveDataV1;
  physics: PhysicsState;
  stats: EffectiveStats;
}) {
  const t = getTranslations(save.language);
  const history = save.stats.spinHistory;
  const maxDur = Math.max(5, ...history.map((h) => h.durationSec));
  const chartW = 540;
  const chartH = 120;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-3.5 border-b border-white/10">
        <h2 className="font-display text-lg font-semibold tracking-wide text-[#f0f2f5]">
          {t.statsTitle}
        </h2>
        <p className="text-xs text-slate-400">
          {t.statsSubtitle}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto lab-scroll p-4 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: t.totalSpins, value: save.stats.totalSpins.toLocaleString() },
            { label: t.lifetimeRevs, value: formatNum(save.stats.totalRevolutions) },
            { label: t.spendableRev, value: formatNum(Math.floor(save.currencies.revolutions)) },
            {
              label: t.nextRevProgress,
              value: `${Math.min(99, Math.round(Math.abs(save.stats.fractionalRevolutions ?? 0) * 100))}%`,
            },
            { label: t.longestSpin, value: formatDuration(save.stats.longestSpinSec) },
            { label: t.peakRpmEver, value: Math.round(save.stats.peakRpmEver).toLocaleString() },
            { label: t.bearingLevels, value: String(getBearingUpgradeTotalLevels(save)) },
            { label: t.bodyLevels, value: String(getBodyUpgradeTotalLevels(save)) },
            { label: t.evolutionStages, value: String(getEvolutionTotalStages(save)) },
            { label: t.lifetimeSp, value: formatNum(save.stats.lifetimeSpinPoints) },
          ].map((kpi) => (
            <div key={kpi.label} className="p-3 rounded border border-white/10 bg-[#131720]">
              <div className="text-[11px] text-slate-400">{kpi.label}</div>
              <div className="mt-1 font-mono-num text-base font-semibold text-slate-100">{kpi.value}</div>
            </div>
          ))}
        </div>

        {/* Mechanical Breakdown */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded border border-white/10 bg-[#131720] space-y-2 text-xs">
            <h3 className="text-sm font-semibold text-slate-100 mb-2">{t.activeMechModel}</h3>
            {[
              ['Body Material', stats.bodyMaterial.name],
              ['Total Mass', `${stats.massGrams.toFixed(1)} g`],
              ['Moment of Inertia', `${stats.inertia.toFixed(2)} units`],
              ['Bearing Efficiency', `${(stats.bearingEfficiency * 100).toFixed(2)}%`],
              ['Coulomb Friction', stats.coulombFriction.toFixed(4)],
              ['Viscous Drag', stats.viscousFriction.toFixed(4)],
              ['Aerodynamic Drag', stats.aeroDrag.toFixed(5)],
              ['Residual Imbalance', `${(stats.imbalance * 100).toFixed(1)}%`],
              ['Safe RPM Ceiling', stats.maxRpm.toLocaleString()],
              ['Bearing Temperature', `${physics.temperatureC.toFixed(1)} °C`],
              ['Est. Remaining Coast', formatDuration(physics.estimatedRemainingSec)],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between border-b border-white/6 pb-1">
                <span className="text-slate-400">{k}</span>
                <span className="font-mono-num text-slate-100">{v}</span>
              </div>
            ))}
          </div>

          <div className="p-4 rounded border border-white/10 bg-[#131720]">
            <h3 className="text-sm font-semibold text-slate-100 mb-2">{t.recentSpinDurations}</h3>
            {history.length === 0 ? (
              <div className="h-32 flex items-center justify-center text-xs text-slate-400">
                {t.noSpinHistory}
              </div>
            ) : (
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-32" aria-label="Spin duration bar chart">
                {history.slice(0, 20).reverse().map((h, i, arr) => {
                  const bw = (chartW - 16) / Math.max(1, arr.length);
                  const bh = Math.max(4, (h.durationSec / maxDur) * (chartH - 22));
                  const x = 8 + i * bw;
                  const y = chartH - 18 - bh;
                  return (
                    <g key={h.timestamp + i}>
                      <rect
                        x={x + 2}
                        y={y}
                        width={Math.max(4, bw - 4)}
                        height={bh}
                        fill="#d99b43"
                        opacity={0.85}
                        rx={2}
                      />
                    </g>
                  );
                })}
                <line x1={6} y1={chartH - 18} x2={chartW - 6} y2={chartH - 18} stroke="rgba(255,255,255,0.2)" />
                <text x={8} y={chartH - 4} fontSize={10} fill="#94a3b8" fontFamily="monospace">
                  Oldest → Latest · Max {formatDuration(maxDur)}
                </text>
              </svg>
            )}

            <div className="mt-3 max-h-36 overflow-y-auto lab-scroll divide-y divide-white/6 text-[11px]">
              {history.slice(0, 8).map((h, idx) => (
                <div key={`${h.timestamp}-${idx}`} className="py-1.5 flex items-center justify-between font-mono-num">
                  <span className="text-slate-300">{h.quality} · {h.technique}</span>
                  <span className="text-slate-400">{formatDuration(h.durationSec)} · {Math.round(h.peakRpm)} RPM</span>
                  <span className="text-amber-300">+{formatNum(h.earnedPoints)} SP</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

interface SettingsPanelProps {
  save: SaveDataV1;
  telemetry: RendererTelemetry;
  saveStatusNote: string | null;
  onUpdateGraphics: (next: GraphicsSettings) => void;
  onUpdateAudio: (next: AudioSettings) => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  onOpenTutorial: () => void;
  onManualSave: () => void;
  onImportSave: (text: string) => { ok: boolean; message: string };
  onResetSave: () => void;
}

export function SettingsPanel({
  save,
  telemetry,
  saveStatusNote,
  onUpdateGraphics,
  onUpdateAudio,
  onChangeLanguage,
  onOpenTutorial,
  onManualSave,
  onImportSave,
  onResetSave,
}: SettingsPanelProps) {
  const [importText, setImportText] = useState('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [confirmHardReset, setConfirmHardReset] = useState(false);

  const t = getTranslations(save.language);
  const g = save.graphics;
  const a = save.audio;
  const resolved = resolveGraphicsConfig(g, typeof window !== 'undefined' ? window.devicePixelRatio : 1, telemetry.isSoftwareGl);

  const handleCopyExport = () => {
    const code = exportSaveBase64(save);
    setImportText(code);
    navigator.clipboard?.writeText(code).catch(() => {});
    setExportMsg('Save exported to text box and copied if clipboard permitted.');
  };

  const handleDownloadSave = () => {
    const code = exportSaveBase64(save);
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `infinite-spin-save-${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    setExportMsg('Save backup file downloaded.');
  };

  const handleDownloadStandaloneHtml = () => {
    const html = `<!doctype html>\n${document.documentElement.outerHTML}`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'INFINITE-SPIN-standalone.html';
    link.click();
    URL.revokeObjectURL(url);
    setExportMsg('Standalone HTML snapshot downloaded.');
  };

  const presetList: GraphicsPreset[] = ['CINEMATIC', 'HIGH', 'BALANCED', 'LOW'];
  const camList: Array<{ id: CameraPreset; label: string }> = [
    { id: 'studio', label: t.camStudio },
    { id: 'top', label: t.camTop },
    { id: 'macro', label: t.camMacro },
    { id: 'side', label: t.camSide },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-3.5 border-b border-white/10">
        <h2 className="font-display text-lg font-semibold tracking-wide text-[#f0f2f5]">
          {t.settingsTitle}
        </h2>
        <p className="text-xs text-slate-400">
          {t.settingsSubtitle}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto lab-scroll p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 content-start">
        {/* Language & Tutorial (Full Width) */}
        <section className="lg:col-span-2 p-4 rounded border border-white/10 bg-[#131720] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Globe className="w-4 h-4 text-amber-300" />
              <span>{t.languageAndTutorialTitle}</span>
            </div>
            <p className="text-[11px] text-slate-400">{t.languageHelp}</p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5" role="group" aria-label={t.languageLabel}>
              {LANGUAGE_OPTIONS.map((opt) => {
                const active = (save.language ?? 'en') === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    data-testid={`settings-lang-${opt.code}`}
                    aria-pressed={active}
                    onClick={() => onChangeLanguage(opt.code)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded border transition-colors ${
                      active
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                        : 'bg-[#0f131a] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col sm:items-end gap-1.5 shrink-0 sm:border-l sm:border-white/10 sm:pl-5">
            <button
              type="button"
              data-testid="replay-tutorial-btn"
              onClick={onOpenTutorial}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded bg-sky-500/20 border border-sky-400/45 text-sky-100 hover:bg-sky-500/30 transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              <span>{t.replayTutorial}</span>
            </button>
            <p className="text-[11px] text-slate-400 max-w-[240px] sm:text-right">
              {t.replayTutorialHint}
            </p>
          </div>
        </section>

        {/* Graphics & Power Saving */}
        <section className="p-4 rounded border border-white/10 bg-[#131720] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">{t.graphicsPresetTitle}</h3>
            <span className="font-mono-num text-xs text-amber-300">
              {telemetry.idleSuspended ? t.idle : `${telemetry.fps} FPS`}
              {resolved.fpsCap > 0 ? ` · Cap ${resolved.fpsCap}` : ''}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {presetList.map((p) => {
              const active = g.preset === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => onUpdateGraphics({ ...g, preset: p })}
                  className={`px-2.5 py-2 text-xs font-semibold rounded border transition-colors ${
                    active
                      ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                      : 'bg-[#0f131a] border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  {GRAPHICS_PRESET_SPECS[p].label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400">{GRAPHICS_PRESET_SPECS[g.preset].summary}</p>

          {/* Model Geometry Quality: Realistic <-> Low Poly */}
          <div className="p-3 rounded border border-white/12 bg-[#0f131a] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-100">{t.modelQualityTitle}</div>
              <span className="text-[11px] text-slate-400">
                {MODEL_QUALITY_SPECS[g.modelQuality ?? 'realistic'].label}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Model quality">
              {(['realistic', 'standard', 'lowpoly'] as ModelQuality[]).map((mq) => {
                const active = (g.modelQuality ?? 'realistic') === mq;
                return (
                  <button
                    key={mq}
                    type="button"
                    data-testid={`model-quality-${mq}`}
                    aria-pressed={active}
                    onClick={() => onUpdateGraphics({ ...g, modelQuality: mq })}
                    className={`px-2 py-1.5 text-xs font-semibold rounded border transition-colors ${
                      active
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                        : 'bg-[#131720] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {MODEL_QUALITY_SPECS[mq].label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400">
              {MODEL_QUALITY_SPECS[g.modelQuality ?? 'realistic'].summary}
            </p>
          </div>

          {/* Independent Power Saving Mode Toggle */}
          <div className={`p-3 rounded border flex items-start justify-between gap-3 ${
            g.powerSavingMode
              ? 'bg-emerald-500/12 border-emerald-500/50'
              : 'bg-[#0f131a] border-white/12'
          }`}>
            <div>
              <div className="text-xs font-semibold text-slate-100">
                {t.powerSavingTitle} {g.powerSavingMode ? t.powerSavingOn : t.powerSavingOff}
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t.powerSavingDesc}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={g.powerSavingMode}
              onClick={() => onUpdateGraphics({ ...g, powerSavingMode: !g.powerSavingMode })}
              className={`px-3 py-1.5 text-xs font-semibold rounded shrink-0 border ${
                g.powerSavingMode
                  ? 'bg-emerald-500 text-[#0b0d11] border-emerald-400'
                  : 'bg-white/10 text-slate-200 border-white/15 hover:bg-white/16'
              }`}
            >
              {g.powerSavingMode ? t.on : t.off}
            </button>
          </div>

          {/* Dedicated Bloom Toggle (Eye Comfort) */}
          <div className={`p-3 rounded border flex items-start justify-between gap-3 ${
            !g.bloomEnabled
              ? 'bg-sky-500/12 border-sky-400/45'
              : 'bg-[#0f131a] border-white/12'
          }`}>
            <div>
              <div className="text-xs font-semibold text-slate-100">
                {t.bloomTitle} {!g.bloomEnabled ? t.bloomDisabled : resolved.bloomEnabled ? t.bloomOn : t.bloomOffByPreset}
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t.bloomDesc}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              data-testid="toggle-bloom"
              aria-checked={g.bloomEnabled}
              onClick={() => onUpdateGraphics({ ...g, bloomEnabled: !g.bloomEnabled })}
              className={`px-3 py-1.5 text-xs font-semibold rounded shrink-0 border ${
                g.bloomEnabled
                  ? 'bg-amber-500/20 text-amber-200 border-amber-500/50 hover:bg-amber-500/30'
                  : 'bg-sky-500/20 text-sky-200 border-sky-400/50 hover:bg-sky-500/30'
              }`}
            >
              {g.bloomEnabled ? t.on : t.off}
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="block">
              <div className="flex justify-between mb-1">
                <span className="text-slate-300">{t.resolutionScale}</span>
                <span className="font-mono-num text-slate-400">{Math.round(g.resolutionScale * 100)}% (Active DPR {telemetry.activePixelRatio.toFixed(2)})</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={g.resolutionScale}
                onChange={(e) => onUpdateGraphics({ ...g, resolutionScale: Number(e.target.value) })}
                className="w-full lab-slider"
              />
            </label>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onUpdateGraphics({ ...g, shadowsEnabled: !g.shadowsEnabled })}
                className={`px-2 py-1.5 text-[11px] rounded border ${
                  g.shadowsEnabled && !g.powerSavingMode ? 'bg-white/12 border-white/30 text-slate-100' : 'bg-[#0f131a] border-white/10 text-slate-500'
                }`}
              >
                {t.shadowsLabel}: {resolved.shadowsEnabled ? t.on : t.off}
              </button>
              <button
                type="button"
                onClick={() => onUpdateGraphics({ ...g, postProcessingEnabled: !g.postProcessingEnabled })}
                className={`px-2 py-1.5 text-[11px] rounded border ${
                  g.postProcessingEnabled && !g.powerSavingMode ? 'bg-white/12 border-white/30 text-slate-100' : 'bg-[#0f131a] border-white/10 text-slate-500'
                }`}
              >
                {t.postFxLabel}: {resolved.postProcessingEnabled ? t.on : t.off}
              </button>
              <button
                type="button"
                data-testid="toggle-motion-blur"
                onClick={() => onUpdateGraphics({ ...g, motionBlurEnabled: !g.motionBlurEnabled })}
                className={`px-2 py-1.5 text-[11px] rounded border ${
                  g.motionBlurEnabled ? 'bg-amber-500/20 border-amber-500/50 text-amber-200' : 'bg-[#0f131a] border-white/10 text-slate-500'
                }`}
              >
                {t.motionBlurLabel}: {g.motionBlurEnabled ? t.on : t.off}
              </button>
              <button
                type="button"
                onClick={() => onUpdateGraphics({ ...g, adaptiveQuality: !g.adaptiveQuality })}
                className={`px-2 py-1.5 text-[11px] rounded border ${
                  g.adaptiveQuality ? 'bg-white/12 border-white/30 text-slate-100' : 'bg-[#0f131a] border-white/10 text-slate-500'
                }`}
              >
                {t.adaptiveLabel}: {g.adaptiveQuality ? t.on : t.off}
              </button>
            </div>

            <div className="pt-2">
              <div className="text-slate-400 mb-1.5">{t.cameraViewpoint}</div>
              <div className="flex flex-wrap gap-1.5">
                {camList.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onUpdateGraphics({ ...g, cameraPreset: c.id })}
                    className={`px-2.5 py-1 text-xs rounded border ${
                      g.cameraPreset === c.id
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                        : 'bg-[#0f131a] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-white/8 text-[11px] font-mono-num text-slate-400 space-y-0.5">
              <div>Renderer: {telemetry.rendererName}</div>
              <div>Active Tier: {resolved.materialTier} · {MODEL_QUALITY_SPECS[resolved.modelQuality].label} · {resolved.geometrySegments} segs · {resolved.ballCount} balls · {telemetry.drawCalls} calls · {telemetry.triangles.toLocaleString()} tris</div>
            </div>
          </div>
        </section>

        {/* Audio & Save Management */}
        <div className="space-y-4">
          <section className="p-4 rounded border border-white/10 bg-[#131720] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">{t.audioTitle}</h3>
              <button
                type="button"
                onClick={() => onUpdateAudio({ ...a, muted: !a.muted })}
                className={`px-2.5 py-1 text-xs font-medium rounded border ${
                  a.muted ? 'bg-rose-500/20 border-rose-500/50 text-rose-200' : 'bg-white/10 border-white/15 text-slate-200'
                }`}
              >
                {a.muted ? t.muted : t.soundOn}
              </button>
            </div>

            {[
              { key: 'masterVolume' as const, label: t.masterVolume },
              { key: 'bearingVolume' as const, label: t.bearingVolume },
              { key: 'ambienceVolume' as const, label: t.ambienceVolume },
            ].map((row) => (
              <label key={row.key} className="block text-xs">
                <div className="flex justify-between mb-1">
                  <span className="text-slate-300">{row.label}</span>
                  <span className="font-mono-num text-slate-400">{Math.round(a[row.key] * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={a[row.key]}
                  onChange={(e) => onUpdateAudio({ ...a, [row.key]: Number(e.target.value) })}
                  className="w-full lab-slider"
                />
              </label>
            ))}

            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400">{t.synthQuality}</span>
              {(['low', 'medium', 'high'] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onUpdateAudio({ ...a, quality: q })}
                  className={`px-2.5 py-1 rounded border capitalize ${
                    a.quality === q
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                      : 'bg-[#0f131a] border-white/10 text-slate-400'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </section>

          <section className="p-4 rounded border border-white/10 bg-[#131720] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">{t.saveSystemTitle}</h3>
              <span className="font-mono-num text-[11px] text-slate-500">v{save.version}</span>
            </div>

            {saveStatusNote && (
              <div className="p-2 rounded bg-amber-500/15 border border-amber-500/40 text-[11px] text-amber-200">
                {saveStatusNote}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onManualSave}
                className="px-3 py-1.5 text-xs font-medium rounded bg-amber-500 text-[#0b0d11] hover:bg-amber-400"
              >
                {t.saveNow}
              </button>
              <button
                type="button"
                onClick={handleCopyExport}
                className="px-3 py-1.5 text-xs font-medium rounded bg-white/10 text-slate-200 hover:bg-white/18"
              >
                {t.exportCode}
              </button>
              <button
                type="button"
                onClick={handleDownloadSave}
                className="px-3 py-1.5 text-xs font-medium rounded bg-white/10 text-slate-200 hover:bg-white/18"
              >
                {t.downloadBackup}
              </button>
              <button
                type="button"
                onClick={handleDownloadStandaloneHtml}
                className="px-3 py-1.5 text-xs font-medium rounded border border-sky-400/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
              >
                {t.saveStandaloneHtml}
              </button>
            </div>

            <div className="space-y-2">
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={2}
                placeholder={t.importPlaceholder}
                aria-label="Import save data"
                className="w-full p-2 text-[11px] font-mono bg-[#0d1016] border border-white/12 rounded text-slate-200 placeholder:text-slate-500"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const res = onImportSave(importText);
                    setExportMsg(res.message);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded bg-white/10 text-slate-200 hover:bg-white/18"
                >
                  {t.importSave}
                </button>

                {confirmHardReset ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmHardReset(false);
                        onResetSave();
                        setExportMsg('Save reset to starter spinner.');
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded bg-rose-600 text-white hover:bg-rose-500"
                    >
                      {t.confirmReset}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmHardReset(false)}
                      className="px-2.5 py-1.5 text-xs rounded bg-white/10 text-slate-200"
                    >
                      {t.cancel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmHardReset(true)}
                    className="px-3 py-1.5 text-xs font-medium rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/15"
                  >
                    {t.resetSave}
                  </button>
                )}
              </div>
              {exportMsg && <div className="text-[11px] text-emerald-300">{exportMsg}</div>}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
