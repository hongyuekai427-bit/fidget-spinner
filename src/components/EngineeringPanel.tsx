import {
  CALIBRATION_ITEMS,
  EXPERIMENTAL_TUNINGS,
  getCalibrationCostRev,
} from '../game/data/engineering';
import { RESEARCH_NODES } from '../game/data/researchAndPrestige';
import { formatEffectSummary, formatNum } from '../game/physics';
import { getTranslations } from '../game/i18n';
import { LanguageCode, SaveDataV1 } from '../game/types';

interface EngineeringPanelProps {
  save: SaveDataV1;
  language?: LanguageCode;
  onBuyCalibration: (calId: string) => void;
  onUnlockTuning: (tuningId: string) => void;
  onSelectTuning: (tuningId: string) => void;
}

export function EngineeringPanel({
  save,
  language,
  onBuyCalibration,
  onUnlockTuning,
  onSelectTuning,
}: EngineeringPanelProps) {
  const t = getTranslations(language ?? save.language);
  const revBalance = Math.floor(save.currencies.revolutions);
  const frac = save.stats.fractionalRevolutions ?? 0;
  const fracPct = Math.min(100, Math.round(Math.abs(frac) * 100));
  const fracDir = frac > 0.005 ? 'CCW' : frac < -0.005 ? 'CW' : 'Idle';

  const lookupResearch = (id?: string) =>
    id ? RESEARCH_NODES.find((r) => r.id === id)?.name ?? id : undefined;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header strip */}
      <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#f0f2f5]">
            {t.engineeringTitle}
          </h2>
          <p className="text-xs text-slate-400">
            {t.engineeringSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="px-3 py-1.5 rounded border border-violet-400/35 bg-violet-500/10">
            <span className="text-slate-400">{t.spendable} </span>
            <span className="font-mono-num font-semibold text-violet-200">{formatNum(revBalance)} REV</span>
          </div>
          <div className="px-3 py-1.5 rounded border border-white/12 bg-[#141821]">
            <span className="text-slate-400">{t.lifetime} </span>
            <span className="font-mono-num font-semibold text-slate-100">{formatNum(save.stats.totalRevolutions)}</span>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded border border-white/12 bg-[#141821]">
            <span className="text-slate-400">{t.nextRev}</span>
            <div className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-violet-400 transition-[width] duration-100"
                style={{ width: `${fracPct}%` }}
              />
            </div>
            <span className="font-mono-num text-[11px] text-slate-200 whitespace-nowrap">
              {fracPct}%{fracDir !== 'Idle' ? ` ${fracDir}` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Scroll body */}
      <div className="flex-1 overflow-y-auto lab-scroll p-4 space-y-6">
        {/* Precision Calibration */}
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
            <h3 className="text-sm font-semibold text-slate-100">{t.precisionCalibration}</h3>
            <span className="text-[11px] text-slate-400">
              {t.calibrationSub}
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {CALIBRATION_ITEMS.map((cal) => {
              const lvl = save.calibrationLevels?.[cal.id] ?? 0;
              const maxed = lvl >= cal.maxLevel;
              const cost = getCalibrationCostRev(cal, lvl);
              const affordable = save.currencies.revolutions >= cost;
              const effects = formatEffectSummary(cal.effectPerLevel);

              return (
                <div
                  key={cal.id}
                  data-testid={`cal-card-${cal.id}`}
                  className={`p-3.5 rounded border transition-colors ${
                    maxed
                      ? 'bg-[#151b1a] border-emerald-500/35'
                      : 'bg-[#131720] border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-violet-300/85">{cal.subsystem}</div>
                      <h4 className="text-sm font-semibold text-slate-100">{cal.name}</h4>
                    </div>
                    <span className="font-mono-num text-xs text-slate-300 shrink-0">
                      Lv {lvl}/{cal.maxLevel}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{cal.description}</p>
                  <div className="mt-2 text-[11px] font-mono-num text-sky-300/90">
                    {t.perLevel} {effects.join(' · ')}
                  </div>
                  <div className="mt-3 pt-2 border-t border-white/8 flex items-center justify-between gap-2">
                    {maxed ? (
                      <span className="text-xs font-medium text-emerald-300">{t.calibrated}</span>
                    ) : (
                      <>
                        <span className="font-mono-num text-xs text-violet-200">
                          {formatNum(cost)} REV
                        </span>
                        <button
                          type="button"
                          data-testid={`cal-buy-${cal.id}`}
                          disabled={!affordable}
                          onClick={() => onBuyCalibration(cal.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                            affordable
                              ? 'bg-violet-500 text-white hover:bg-violet-400'
                              : 'bg-white/6 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {t.calibrate}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Experimental Tuning */}
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
            <h3 className="text-sm font-semibold text-slate-100">{t.experimentalTunings}</h3>
            <span className="text-[11px] text-slate-400">
              Specialized setups for maximum duration, acceleration, or stability · Switch anytime
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {EXPERIMENTAL_TUNINGS.map((tune) => {
              const unlocked = tune.id === 'tune_balanced' || (save.unlockedTunings?.includes(tune.id) ?? false);
              const active = (save.activeTuningId || 'tune_balanced') === tune.id;
              const researchOk = !tune.requiresResearchId || save.research.includes(tune.requiresResearchId);
              const affordable = researchOk && save.currencies.revolutions >= tune.unlockCostRev;
              const effects = formatEffectSummary(tune.effect);

              return (
                <div
                  key={tune.id}
                  data-testid={`tuning-card-${tune.id}`}
                  className={`p-3.5 rounded border transition-colors ${
                    active
                      ? 'bg-[#1a1f29] border-violet-400/60'
                      : 'bg-[#131720] border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-slate-400">Focus: {tune.focus}</div>
                      <h4 className="text-sm font-semibold text-slate-100">{tune.name}</h4>
                    </div>
                    {active && <span className="text-xs font-medium text-violet-300 shrink-0">{t.active}</span>}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{tune.description}</p>
                  {tune.tradeoff && (
                    <p className="mt-1 text-[11px] text-amber-300/80">Tradeoff: {tune.tradeoff}</p>
                  )}
                  <div className="mt-2 text-[11px] font-mono-num text-sky-300/90">
                    {effects.length > 0 ? effects.join(' · ') : 'Neutral reference baseline'}
                  </div>
                  <div className="mt-3 pt-2 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                    {active ? (
                      <span className="text-xs text-violet-200 font-medium">{t.active}</span>
                    ) : unlocked ? (
                      <button
                        type="button"
                        data-testid={`tuning-select-${tune.id}`}
                        onClick={() => onSelectTuning(tune.id)}
                        className="px-3 py-1.5 text-xs font-medium rounded bg-white/12 hover:bg-white/20 text-slate-100 whitespace-nowrap"
                      >
                        {t.activate}
                      </button>
                    ) : !researchOk ? (
                      <span className="text-[11px] text-slate-400">
                        {t.requiresPriorResearch}: {lookupResearch(tune.requiresResearchId)}
                      </span>
                    ) : (
                      <>
                        <span className="font-mono-num text-xs text-violet-200">
                          {formatNum(tune.unlockCostRev)} REV
                        </span>
                        <button
                          type="button"
                          data-testid={`tuning-unlock-${tune.id}`}
                          disabled={!affordable}
                          onClick={() => onUnlockTuning(tune.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                            affordable
                              ? 'bg-violet-500 text-white hover:bg-violet-400'
                              : 'bg-white/6 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {t.unlock}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Currency role summary */}
        <section className="p-4 rounded border border-white/10 bg-[#11151d] text-xs space-y-1.5">
          <h3 className="font-semibold text-slate-200">Currency Roles</h3>
          <p className="text-slate-400">
            <span className="text-amber-200 font-medium">Spin Points (SP)</span> pay for ordinary Tier 1 upgrades, routine levels, and standard equipment.
            {' '}<span className="text-violet-200 font-medium">Revolutions (REV)</span> unlock Tier 2+ sub-component families, power calibration &amp; tuning, and gate evolution &amp; advanced manufacturing.
            {' '}<span className="text-sky-200 font-medium">Research Data (RD)</span> unlocks technology nodes, while <span className="text-emerald-200 font-medium">Prestige Tokens (PT)</span> drive permanent lab ascensions.
          </p>
        </section>
      </div>
    </div>
  );
}
