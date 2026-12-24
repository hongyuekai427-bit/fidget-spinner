import { useState } from 'react';
import { EVOLUTIONS, EVOLUTION_MAP } from '../game/data/evolutions';
import {
  canUnlockEvolution,
  formatEffectSummary,
  formatNum,
  getEvolutionCost,
  getEvolutionTotalStages,
} from '../game/physics';
import { getTranslations } from '../game/i18n';
import { EvolutionPathDef, LanguageCode, SaveDataV1 } from '../game/types';

const CATEGORIES: Array<{ id: 'all' | 'history' | EvolutionPathDef['category']; label: string }> = [
  { id: 'all', label: 'All Paths (44)' },
  { id: 'bearing', label: 'Bearing' },
  { id: 'weight', label: 'Weight' },
  { id: 'body', label: 'Body' },
  { id: 'material', label: 'Material' },
  { id: 'lubrication', label: 'Lubrication' },
  { id: 'stability', label: 'Stability' },
  { id: 'experimental', label: 'Experimental' },
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'history', label: 'History' },
];

interface EvolutionPanelProps {
  save: SaveDataV1;
  language?: LanguageCode;
  onEvolve: (evoId: string) => void;
}

export function EvolutionPanel({ save, language, onEvolve }: EvolutionPanelProps) {
  const t = getTranslations(language ?? save.language);
  const [cat, setCat] = useState<'all' | 'history' | EvolutionPathDef['category']>('all');
  const totalStages = getEvolutionTotalStages(save);

  const visible = EVOLUTIONS.filter((e) => cat === 'all' || e.category === cat);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#f0f2f5]">
            {t.evolutionTitle}
          </h2>
          <p className="text-xs text-slate-400">
            {EVOLUTIONS.length} {t.allPaths} · {t.stage}: {totalStages} · {t.evolutionSubtitle}
          </p>
        </div>
      </div>

      {/* Category tabs */}
      <div className="flex items-center gap-1 overflow-x-auto lab-scroll px-4 py-2 border-b border-white/10 shrink-0">
        {CATEGORIES.map((c) => {
          const label =
            c.id === 'all'
              ? `${t.allPaths} (${EVOLUTIONS.length})`
              : c.id === 'history'
                ? t.history
                : c.label;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setCat(c.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                cat === c.id
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-500/45'
                  : 'text-slate-300 hover:bg-white/5 border border-transparent'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto lab-scroll p-4">
        {cat === 'history' ? (
          save.evolutionHistory.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              {t.noEvolutionsYet}
            </div>
          ) : (
            <div className="divide-y divide-white/8 border border-white/10 rounded bg-[#131720]">
              {save.evolutionHistory.map((rec, i) => {
                const evo = EVOLUTION_MAP[rec.id];
                return (
                  <div key={`${rec.id}-${i}`} className="px-4 py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-slate-100">{evo?.name ?? rec.id}</span>
                      <span className="text-slate-400"> · Stage {rec.stage} · {evo?.branch}</span>
                    </div>
                    <span className="font-mono-num text-slate-500">
                      {new Date(rec.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {visible.map((evo) => {
              const stage = save.evolutions[evo.id] ?? 0;
              const maxed = stage >= evo.stages;
              const lock = canUnlockEvolution(evo, save);
              const cost = getEvolutionCost(evo, stage);
              const canAfford =
                save.currencies.spinPoints >= cost.spinPoints &&
                save.currencies.researchData >= cost.researchData &&
                save.currencies.materials >= cost.materials &&
                save.currencies.revolutions >= cost.revolutions &&
                save.currencies.prestigeTokens >= cost.prestigeTokens;
              const effects = formatEffectSummary(evo.effectPerStage);

              return (
                <div
                  key={evo.id}
                  className={`p-3.5 rounded border transition-colors ${
                    maxed
                      ? 'bg-[#151b1a] border-emerald-500/35'
                      : lock.unlocked
                        ? 'bg-[#131720] border-white/10 hover:border-white/20'
                        : 'bg-[#10131a] border-white/6 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-slate-400 capitalize">
                        {evo.category} · {evo.branch}
                        {evo.visualTrait !== 'none' ? ` · 3D Visual: ${evo.visualTrait}` : ''}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-100 mt-0.5">{evo.name}</h3>
                    </div>
                    <span className="font-mono-num text-xs text-slate-300 shrink-0">
                      {t.stage} {stage}/{evo.stages}
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{evo.description}</p>
                  <p className="mt-1 text-[11px] text-amber-300/80">Tradeoff: {evo.tradeoff}</p>
                  <div className="mt-2 text-[11px] font-mono-num text-sky-300/90">
                    Per stage: {effects.join(' · ')}
                  </div>

                  <div className="mt-3 pt-2 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                    {!lock.unlocked ? (
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="text-[11px] text-slate-400">{lock.reason}</span>
                        <span className="font-mono-num text-[11px] text-violet-300/75 whitespace-nowrap">
                          {formatNum(cost.revolutions)} REV
                        </span>
                      </div>
                    ) : maxed ? (
                      <span className="text-xs font-medium text-emerald-300">{t.maxed}</span>
                    ) : (
                      <>
                        <span className="font-mono-num text-[11px] text-slate-300">
                          {formatNum(cost.spinPoints)} SP · {formatNum(cost.researchData)} RD · {formatNum(cost.materials)} MAT
                          {' '}· <span className="text-violet-200">{formatNum(cost.revolutions)} REV</span>
                          {cost.prestigeTokens > 0 ? ` · ${cost.prestigeTokens} PT` : ''}
                        </span>
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onEvolve(evo.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                            canAfford
                              ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                              : 'bg-white/6 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {t.evolve}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
