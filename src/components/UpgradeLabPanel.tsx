import { useMemo, useState } from 'react';
import {
  canUnlockUpgrade,
  formatEffectSummary,
  formatNum,
  getCurrencyLabel,
  getUpgradeCost,
} from '../game/physics';
import { getMaterialManufacturingReqs } from '../game/data/engineering';
import { MATERIALS } from '../game/data/materials';
import { RESEARCH_NODES } from '../game/data/researchAndPrestige';
import { getTranslations } from '../game/i18n';
import { BearingFamilyDef, LanguageCode, SaveDataV1, UpgradeNodeDef } from '../game/types';

interface UpgradeLabPanelProps {
  mode: 'bearings' | 'body';
  families: BearingFamilyDef[];
  nodes: UpgradeNodeDef[];
  save: SaveDataV1;
  language?: LanguageCode;
  onBuyUpgrade: (nodeId: string) => void;
  onUnlockTier?: (nodeId: string) => void;
  onUnlockMaterial?: (matId: string) => void;
  onSelectMaterial?: (matId: string) => void;
}

export function UpgradeLabPanel({
  mode,
  families,
  nodes,
  save,
  language,
  onBuyUpgrade,
  onUnlockTier,
  onUnlockMaterial,
  onSelectMaterial,
}: UpgradeLabPanelProps) {
  const t = getTranslations(language ?? save.language);
  const [selectedFamily, setSelectedFamily] = useState<string>(mode === 'body' ? 'materials' : families[0].id);
  const [search, setSearch] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const levelsMap = mode === 'bearings' ? save.bearingUpgrades : save.bodyUpgrades;

  const totalLevels = useMemo(
    () => Object.values(levelsMap).reduce((sum, v) => sum + v, 0),
    [levelsMap],
  );

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return nodes.filter((n) => {
      if (selectedFamily !== 'all' && selectedFamily !== 'materials' && n.familyId !== selectedFamily) return false;
      if (q && !n.name.toLowerCase().includes(q) && !n.description.toLowerCase().includes(q) && !n.generation.toLowerCase().includes(q)) {
        return false;
      }
      if (onlyAvailable) {
        const lvl = levelsMap[n.id] ?? 0;
        if (n.maxLevel > 0 && lvl >= n.maxLevel) return false;
        const lock = canUnlockUpgrade(n, levelsMap, save);
        if (!lock.unlocked) return false;
      }
      return true;
    });
  }, [nodes, selectedFamily, search, onlyAvailable, levelsMap, save]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/10">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#f0f2f5]">
            {mode === 'bearings' ? t.bearingLabTitle : t.bodyLabTitle}
          </h2>
          <p className="text-xs text-slate-400">
            {families.length} {t.families} · {nodes.length} {t.upgradeNodes} · {totalLevels} {t.levelsInstalled}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.filterUpgrades}
            aria-label={t.filterUpgrades}
            className="w-40 sm:w-48 px-2.5 py-1.5 text-xs bg-[#141821] border border-white/12 rounded text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={() => setOnlyAvailable((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 transition-colors ${
              onlyAvailable
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                : 'bg-[#141821] border-white/12 text-slate-300 hover:border-white/25'
            }`}
          >
            {t.availableOnly}
          </button>
        </div>
      </div>

      {/* Main split */}
      <div className="flex flex-col md:flex-row flex-1 min-h-0">
        {/* Family rail */}
        <div className="md:w-56 border-b md:border-b-0 md:border-r border-white/10 flex md:flex-col overflow-x-auto md:overflow-y-auto lab-scroll p-2 gap-1 shrink-0">
          {mode === 'body' && (
            <button
              type="button"
              onClick={() => setSelectedFamily('materials')}
              className={`text-left px-3 py-2 rounded text-xs transition-colors shrink-0 md:shrink ${
                selectedFamily === 'materials'
                  ? 'bg-amber-500/18 text-amber-200 border border-amber-500/40'
                  : 'text-slate-300 hover:bg-white/5 border border-transparent'
              }`}
            >
              <div className="font-semibold whitespace-nowrap">{t.materialsTab} ({MATERIALS.length})</div>
              <div className="text-[11px] text-slate-400 hidden md:block">{t.materialsSub}</div>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSelectedFamily('all')}
            className={`text-left px-3 py-2 rounded text-xs transition-colors shrink-0 md:shrink ${
              selectedFamily === 'all'
                ? 'bg-amber-500/18 text-amber-200 border border-amber-500/40'
                : 'text-slate-300 hover:bg-white/5 border border-transparent'
            }`}
          >
            <div className="font-semibold whitespace-nowrap">{t.allFamilies} ({nodes.length})</div>
          </button>
          {families.map((fam) => {
            const famLvl = nodes
              .filter((n) => n.familyId === fam.id)
              .reduce((s, n) => s + (levelsMap[n.id] ?? 0), 0);
            const active = selectedFamily === fam.id;
            return (
              <button
                key={fam.id}
                type="button"
                onClick={() => setSelectedFamily(fam.id)}
                className={`text-left px-3 py-2 rounded text-xs transition-colors shrink-0 md:shrink ${
                  active
                    ? 'bg-amber-500/18 text-amber-200 border border-amber-500/40'
                    : 'text-slate-300 hover:bg-white/5 border border-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium whitespace-nowrap truncate">{fam.index}. {fam.name}</span>
                  <span className="font-mono-num text-[11px] text-slate-400">{famLvl}</span>
                </div>
                <div className="text-[11px] text-slate-500 hidden md:block truncate">{fam.subtitle}</div>
              </button>
            );
          })}
        </div>

        {/* Content grid */}
        <div className="flex-1 overflow-y-auto lab-scroll p-4">
          {mode === 'body' && selectedFamily === 'materials' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {MATERIALS.filter((mat) => {
                const q = search.trim().toLowerCase();
                if (q && !mat.name.toLowerCase().includes(q) && !mat.description.toLowerCase().includes(q)) return false;
                if (onlyAvailable) {
                  const unlocked = save.unlockedMaterials.includes(mat.id);
                  if (unlocked) return false;
                  const reqs = getMaterialManufacturingReqs(mat);
                  const researchOk = !reqs.researchId || save.research.includes(reqs.researchId);
                  if (!researchOk || save.currencies[mat.costCurrency] < mat.unlockCost || save.currencies.revolutions < reqs.revCost) return false;
                }
                return true;
              }).map((mat) => {
                const unlocked = save.unlockedMaterials.includes(mat.id);
                const selected = save.selectedMaterialId === mat.id;
                const reqs = getMaterialManufacturingReqs(mat);
                const researchOk = !reqs.researchId || save.research.includes(reqs.researchId);
                const researchName = reqs.researchId ? RESEARCH_NODES.find((r) => r.id === reqs.researchId)?.name ?? reqs.researchId : undefined;
                const canAfford = researchOk && save.currencies[mat.costCurrency] >= mat.unlockCost && save.currencies.revolutions >= reqs.revCost;
                const effects = formatEffectSummary(mat.stats);
                return (
                  <div
                    key={mat.id}
                    className={`p-3.5 rounded border transition-colors ${
                      selected
                        ? 'bg-[#1a1f29] border-amber-500/60'
                        : 'bg-[#131720] border-white/10 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-4 h-4 rounded-sm border border-white/25 shrink-0"
                          style={{ backgroundColor: `#${mat.colorHex.toString(16).padStart(6, '0')}` }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-100 truncate">{mat.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono-num">
                            Tier {mat.tier} · {mat.density.toFixed(2)} g/cm³ · Stiffness {Math.round(mat.stiffness * 100)}%
                          </div>
                        </div>
                      </div>

                      {selected ? (
                        <span className="text-xs font-medium text-amber-300 whitespace-nowrap shrink-0">{t.active}</span>
                      ) : unlocked ? (
                        <button
                          type="button"
                          onClick={() => onSelectMaterial?.(mat.id)}
                          className="px-3 py-1.5 text-xs font-medium rounded bg-white/10 hover:bg-white/18 text-slate-100 whitespace-nowrap shrink-0"
                        >
                          {t.equip}
                        </button>
                      ) : !researchOk ? (
                        <span className="text-[11px] text-slate-400 text-right max-w-[150px] leading-tight">
                          Req: {researchName}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onUnlockMaterial?.(mat.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                            canAfford
                              ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                              : 'bg-white/5 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {formatNum(mat.unlockCost)} {getCurrencyLabel(mat.costCurrency)}
                          {reqs.revCost > 0 ? ` + ${formatNum(reqs.revCost)} REV` : ''}
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-slate-300 leading-relaxed">{mat.description}</p>
                    <p className="mt-1 text-[11px] text-amber-300/80">Tradeoff: {mat.tradeoff}</p>
                    <div className="mt-2 text-[11px] font-mono-num text-slate-400">
                      {effects.join(' · ')}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filteredNodes.length === 0 ? (
                <div className="col-span-full py-10 text-center text-sm text-slate-400">
                  No upgrades match the current filter.
                </div>
              ) : (
                filteredNodes.map((node) => {
                  const lvl = levelsMap[node.id] ?? 0;
                  const maxed = node.maxLevel > 0 && lvl >= node.maxLevel;
                  const lock = canUnlockUpgrade(node, levelsMap, save);
                  const cost = getUpgradeCost(node, lvl);
                  const affordable = save.currencies[node.costCurrency] >= cost;
                  const effects = formatEffectSummary(node.effectPerLevel);
                  return (
                    <div
                      key={node.id}
                      className={`p-3.5 rounded border transition-colors ${
                        maxed
                          ? 'bg-[#151b1a] border-emerald-500/35'
                          : lock.unlocked
                            ? 'bg-[#131720] border-white/10 hover:border-white/20'
                            : 'bg-[#10131a] border-white/6 opacity-75'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400">
                            Tier {node.tier} · {node.generation}
                          </div>
                          <h3 className="text-sm font-semibold text-slate-100 leading-snug">{node.name}</h3>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-num text-xs text-slate-300">
                            Lv {lvl}{node.maxLevel > 0 ? `/${node.maxLevel}` : ''}
                          </div>
                        </div>
                      </div>

                      <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{node.description}</p>
                      {node.tradeoff && (
                        <p className="mt-1 text-[11px] text-amber-300/80">Tradeoff: {node.tradeoff}</p>
                      )}
                      <div className="mt-2 text-[11px] font-mono-num text-sky-300/90">
                        Per level: {effects.join(' · ')}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-white/8">
                        {!lock.unlocked ? (
                          lock.requiresTierUnlock && lock.revUnlockCost ? (
                            <>
                              <span className="font-mono-num text-xs text-violet-200">
                                {formatNum(lock.revUnlockCost)} REV
                              </span>
                              <button
                                type="button"
                                data-testid={`tier-unlock-${node.id}`}
                                disabled={save.currencies.revolutions < lock.revUnlockCost}
                                onClick={() => onUnlockTier?.(node.id)}
                                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                                  save.currencies.revolutions >= lock.revUnlockCost
                                    ? 'bg-violet-500 text-white hover:bg-violet-400'
                                    : 'bg-white/6 text-slate-500 cursor-not-allowed'
                                }`}
                                >
                                  {t.unlock} {t.tier} {node.tier}
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">{lock.reason}</span>
                            )
                          ) : maxed ? (
                            <span className="text-xs font-medium text-emerald-300">{t.maxed}</span>
                          ) : (
                            <>
                              <span className="font-mono-num text-xs text-slate-300">
                                {formatNum(cost)} {getCurrencyLabel(node.costCurrency)}
                              </span>
                              <button
                                type="button"
                                disabled={!affordable}
                                onClick={() => onBuyUpgrade(node.id)}
                                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                                  affordable
                                    ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                                    : 'bg-white/6 text-slate-500 cursor-not-allowed'
                                }`}
                              >
                                {lvl === 0 ? t.unlock : t.upgrade}
                              </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
