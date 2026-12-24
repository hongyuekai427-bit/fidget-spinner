import { useState } from 'react';
import {
  CHALLENGES,
  MILESTONES,
  PRESTIGE_TIERS,
  PRESTIGE_UPGRADES,
  RESEARCH_NODES,
} from '../game/data/researchAndPrestige';
import {
  computePrestigeReward,
  formatEffectSummary,
  formatNum,
  getCurrencyLabel,
  getNextPrestigeTier,
} from '../game/physics';
import { getTranslations } from '../game/i18n';
import { LanguageCode, ResearchNodeDef, SaveDataV1 } from '../game/types';

const BRANCHES: Array<{ id: 'all' | ResearchNodeDef['branch']; label: string }> = [
  { id: 'all', label: 'All (30)' },
  { id: 'tribology', label: 'Tribology' },
  { id: 'metallurgy', label: 'Metallurgy' },
  { id: 'aerodynamics', label: 'Aerodynamics' },
  { id: 'acoustics', label: 'Acoustics' },
  { id: 'quantum', label: 'Quantum' },
];

export function ResearchPanel({
  save,
  language,
  onUnlockResearch,
}: {
  save: SaveDataV1;
  language?: LanguageCode;
  onUnlockResearch: (id: string) => void;
}) {
  const t = getTranslations(language ?? save.language);
  const [branch, setBranch] = useState<'all' | ResearchNodeDef['branch']>('all');
  const visible = RESEARCH_NODES.filter((n) => branch === 'all' || n.branch === branch);

  const getBranchLabel = (id: 'all' | ResearchNodeDef['branch']) => {
    switch (id) {
      case 'all': return `${t.allBranches} (${RESEARCH_NODES.length})`;
      case 'tribology': return t.branchTribology;
      case 'metallurgy': return t.branchMetallurgy;
      case 'aerodynamics': return t.branchAerodynamics;
      case 'acoustics': return t.branchAcoustics;
      case 'quantum': return t.branchQuantum;
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-3.5 border-b border-white/10">
        <h2 className="font-display text-lg font-semibold tracking-wide text-[#f0f2f5]">
          {t.researchTitle}
        </h2>
        <p className="text-xs text-slate-400">
          {save.research.length}/{RESEARCH_NODES.length} {t.completed} · {t.persistsAcrossPrestige} · {t.spendRd} ({formatNum(save.currencies.researchData)} RD)
        </p>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto lab-scroll px-4 py-2 border-b border-white/10 shrink-0">
        {BRANCHES.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setBranch(b.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
              branch === b.id
                ? 'bg-amber-500/20 text-amber-200 border border-amber-500/45'
                : 'text-slate-300 hover:bg-white/5 border border-transparent'
            }`}
          >
            {getBranchLabel(b.id)}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto lab-scroll p-4 grid grid-cols-1 lg:grid-cols-2 gap-3 content-start">
        {visible.map((node) => {
          const done = save.research.includes(node.id);
          const preOk =
            (!node.minPrestige || save.prestigeTier >= node.minPrestige) &&
            node.prerequisites.every((p) => save.research.includes(p));
          const affordable = save.currencies.researchData >= node.cost;
          const effects = formatEffectSummary(node.effect);

          return (
            <div
              key={node.id}
              className={`p-3.5 rounded border ${
                done
                  ? 'bg-[#151b1a] border-emerald-500/35'
                  : preOk
                    ? 'bg-[#131720] border-white/10'
                    : 'bg-[#10131a] border-white/6 opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] text-slate-400 capitalize">{node.branch}</div>
                  <h3 className="text-sm font-semibold text-slate-100">{node.name}</h3>
                </div>
                {done && <span className="text-xs font-medium text-emerald-300 shrink-0">{t.researched}</span>}
              </div>
              <p className="mt-1.5 text-xs text-slate-300">{node.description}</p>
              <div className="mt-2 text-[11px] font-mono-num text-sky-300/90">{effects.join(' · ')}</div>

              {!done && (
                <div className="mt-3 pt-2 border-t border-white/8 flex items-center justify-between gap-2">
                  {!preOk ? (
                    <span className="text-[11px] text-slate-400">
                      {node.minPrestige && save.prestigeTier < node.minPrestige
                        ? `${t.requiresPrestige} ${node.minPrestige}`
                        : t.requiresPriorResearch}
                    </span>
                  ) : (
                    <>
                      <span className="font-mono-num text-xs text-slate-300">{formatNum(node.cost)} RD</span>
                      <button
                        type="button"
                        disabled={!affordable}
                        onClick={() => onUnlockResearch(node.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded ${
                          affordable
                            ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                            : 'bg-white/6 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {t.researchAction}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PrestigePanel({
  save,
  language,
  onPrestige,
  onBuyPrestigeUpgrade,
}: {
  save: SaveDataV1;
  language?: LanguageCode;
  onPrestige: () => void;
  onBuyPrestigeUpgrade: (id: string) => void;
}) {
  const t = getTranslations(language ?? save.language);
  const [confirmReset, setConfirmReset] = useState(false);
  const nextTier = getNextPrestigeTier(save);
  const reward = computePrestigeReward(save);
  const threshold = nextTier ? nextTier.minLifetimeSpinPoints : Math.round(50000000 * Math.pow(3, Math.max(0, save.prestigeCount - 4)));
  const canAscend = save.stats.lifetimeSpinPoints >= threshold;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-3.5 border-b border-white/10">
        <h2 className="font-display text-lg font-semibold tracking-wide text-[#f0f2f5]">
          {t.prestigeTitle}
        </h2>
        <p className="text-xs text-slate-400">
          {t.tier} {save.prestigeTier}/{PRESTIGE_TIERS.length} · {t.ascensions} {save.prestigeCount} · {t.tokens} {formatNum(save.currencies.prestigeTokens)} PT
        </p>
      </div>

      <div className="flex-1 overflow-y-auto lab-scroll p-4 space-y-5">
        {/* Ascension CTA */}
        <div className="p-4 rounded border border-amber-500/35 bg-[#171b24] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-amber-200">
              {nextTier ? `${t.nextLabel} ${nextTier.name}` : t.repeatSingularity}
            </div>
            <p className="text-xs text-slate-300 max-w-xl">
              {nextTier ? nextTier.description : t.repeatSingularityDesc}
            </p>
            {nextTier && <p className="text-[11px] text-sky-300/90">{nextTier.unlocks}</p>}
            <p className="text-[11px] font-mono-num text-slate-400">
              {t.progress} {formatNum(save.stats.lifetimeSpinPoints)} / {formatNum(threshold)} SP · {t.reward} +{reward} PT · {t.retainsNote}
            </p>
          </div>
          <div className="shrink-0">
            {confirmReset ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    onPrestige();
                  }}
                  className="px-3.5 py-2 text-xs font-semibold rounded bg-amber-500 text-[#0b0d11] hover:bg-amber-400"
                >
                  {t.confirmAscend}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-3 py-2 text-xs rounded bg-white/10 text-slate-200 hover:bg-white/18"
                >
                  {t.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canAscend}
                onClick={() => setConfirmReset(true)}
                className={`px-4 py-2 text-xs font-semibold rounded whitespace-nowrap ${
                  canAscend
                    ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                    : 'bg-white/6 text-slate-500 cursor-not-allowed'
                }`}
              >
                {t.ascendNow} (+{reward} PT)
              </button>
            )}
          </div>
        </div>

        {/* Permanent prestige upgrades */}
        <section>
          <h3 className="text-sm font-semibold text-slate-200 mb-2.5">Permanent Laboratory Upgrades</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {PRESTIGE_UPGRADES.map((pu) => {
              const lvl = save.prestigeUpgrades[pu.id] ?? 0;
              const maxed = lvl >= pu.maxLevel;
              const unlocked = save.prestigeTier >= pu.minPrestigeTier;
              const cost = Math.round(pu.baseCost * Math.pow(pu.costGrowth, lvl));
              const affordable = unlocked && save.currencies.prestigeTokens >= cost;
              return (
                <div key={pu.id} className="p-3.5 rounded border border-white/10 bg-[#131720]">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-100">{pu.name}</div>
                      <div className="text-[11px] text-slate-400">Requires Tier {pu.minPrestigeTier}</div>
                    </div>
                    <span className="font-mono-num text-xs text-slate-300">Lv {lvl}/{pu.maxLevel}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-300">{pu.description}</p>
                  <div className="mt-1.5 text-[11px] font-mono-num text-sky-300/90">
                    {formatEffectSummary(pu.effectPerLevel).join(' · ')}
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-white/8 flex items-center justify-between">
                    {maxed ? (
                      <span className="text-xs text-emerald-300 font-medium">{t.maxed}</span>
                    ) : !unlocked ? (
                      <span className="text-[11px] text-slate-500">{t.requiresPrestige} {pu.minPrestigeTier}</span>
                    ) : (
                      <>
                        <span className="font-mono-num text-xs text-amber-200">{cost} PT</span>
                        <button
                          type="button"
                          disabled={!affordable}
                          onClick={() => onBuyPrestigeUpgrade(pu.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded ${
                            affordable
                              ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                              : 'bg-white/6 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {t.upgrade}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Challenges & Milestones */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-200 mb-2">Endgame Challenges ({save.completedChallenges.length}/{CHALLENGES.length})</h3>
            <div className="divide-y divide-white/8 border border-white/10 rounded bg-[#131720]">
              {CHALLENGES.map((ch) => {
                const done = save.completedChallenges.includes(ch.id);
                return (
                  <div key={ch.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className={done ? 'text-emerald-300 font-medium' : 'text-slate-200 font-medium'}>{ch.name}</div>
                      <div className="text-[11px] text-slate-400">{ch.description}</div>
                    </div>
                    <div className="font-mono-num text-[11px] text-right shrink-0 text-slate-300">
                      {done ? 'Done' : `+${ch.rewardTokens} PT · +${ch.rewardMaterials} MAT`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-200 mb-2">Milestones ({save.claimedMilestones.length}/{MILESTONES.length})</h3>
            <div className="divide-y divide-white/8 border border-white/10 rounded bg-[#131720] max-h-64 overflow-y-auto lab-scroll">
              {MILESTONES.map((ms) => {
                const done = save.claimedMilestones.includes(ms.id);
                return (
                  <div key={ms.id} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className={done ? 'text-emerald-300 font-medium' : 'text-slate-200'}>{ms.name}</div>
                      <div className="text-[11px] text-slate-400">{ms.description}</div>
                    </div>
                    <div className="font-mono-num text-[11px] shrink-0 text-slate-400">
                      {done ? 'Claimed' : `+${formatNum(ms.rewardAmount)} ${getCurrencyLabel(ms.rewardCurrency)}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
