import { useState } from 'react';
import { getEquipmentManufacturingReqs } from '../game/data/engineering';
import { EQUIPMENT_ITEMS, EQUIPMENT_MAP, EQUIPMENT_SLOTS } from '../game/data/equipment';
import { RESEARCH_NODES } from '../game/data/researchAndPrestige';
import {
  formatEffectSummary,
  formatNum,
  getCurrencyLabel,
  getEquipmentUpgradeCost,
} from '../game/physics';
import { getTranslations } from '../game/i18n';
import { EquipmentSlotId, LanguageCode, Rarity, SaveDataV1 } from '../game/types';

interface EquipmentPanelProps {
  save: SaveDataV1;
  language?: LanguageCode;
  onUnlockEquipment: (id: string) => void;
  onEquipItem: (id: string) => void;
  onUpgradeEquipment: (id: string) => void;
}

const RARITY_COLOR: Record<Rarity, string> = {
  salvage: 'text-slate-400',
  standard: 'text-sky-300',
  precision: 'text-emerald-300',
  masterwork: 'text-amber-300',
  experimental: 'text-cyan-300',
  singular: 'text-amber-200',
};

export function EquipmentPanel({
  save,
  language,
  onUnlockEquipment,
  onEquipItem,
  onUpgradeEquipment,
}: EquipmentPanelProps) {
  const t = getTranslations(language ?? save.language);
  const [slot, setSlot] = useState<EquipmentSlotId>('bearing');
  const [search, setSearch] = useState('');
  const allSlotItems = EQUIPMENT_ITEMS.filter((i) => i.slot === slot);
  const q = search.trim().toLowerCase();
  const items = q
    ? allSlotItems.filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.description.toLowerCase().includes(q) ||
          i.specialization.toLowerCase().includes(q),
      )
    : allSlotItems;
  const currentId = save.equipped[slot];
  const currentItem = currentId ? EQUIPMENT_MAP[currentId] : null;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-3.5 border-b border-white/10">
        <h2 className="font-display text-lg font-semibold tracking-wide text-[#f0f2f5]">
          {t.equipmentTitle}
        </h2>
        <p className="text-xs text-slate-400">
          {t.activeSlots} · {save.unlockedEquipment.length}/{EQUIPMENT_ITEMS.length} {t.unlocked} · {t.equipmentSubtitle}
        </p>
      </div>

      <div className="flex flex-col md:flex-row flex-1 min-h-0">
        {/* Slot sidebar */}
        <div className="md:w-52 border-b md:border-b-0 md:border-r border-white/10 flex md:flex-col overflow-x-auto md:overflow-y-auto lab-scroll p-2 gap-1 shrink-0">
          {EQUIPMENT_SLOTS.map((s) => {
            const eqId = save.equipped[s.id];
            const eqItem = eqId ? EQUIPMENT_MAP[eqId] : null;
            const active = slot === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSlot(s.id);
                  setSearch('');
                }}
                className={`text-left px-3 py-2 rounded text-xs transition-colors shrink-0 md:shrink ${
                  active
                    ? 'bg-amber-500/18 text-amber-200 border border-amber-500/40'
                    : 'text-slate-300 hover:bg-white/5 border border-transparent'
                }`}
              >
                <div className="font-semibold whitespace-nowrap">{s.label}</div>
                <div className="text-[11px] text-slate-400 truncate hidden md:block">
                  {eqItem?.name ?? t.empty}
                </div>
              </button>
            );
          })}
        </div>

        {/* Items list */}
        <div className="flex-1 overflow-y-auto lab-scroll p-4 space-y-3">
          {currentItem && (
            <div className="p-3 rounded border border-amber-500/35 bg-[#191d26] text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-slate-400">{t.equippedInSlot} </span>
                <span className="font-semibold text-amber-200">{currentItem.name}</span>
                <span className="text-slate-400">
                  {' '}· {t.quality} {currentItem.quality} · Lv {save.equipmentLevels[currentItem.id] ?? 0}/{currentItem.maxUpgradeLevel}
                </span>
              </div>
              <div className="font-mono-num text-[11px] text-sky-300">
                {formatEffectSummary(currentItem.baseEffect).join(' · ') || 'Baseline'}
              </div>
            </div>
          )}

          {allSlotItems.length > 8 && (
            <div className="flex items-center justify-between gap-3">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.filterBearingsPlaceholder}
                aria-label={t.filterBearingsPlaceholder}
                className="w-full max-w-xs px-3 py-1.5 text-xs rounded bg-[#101319] border border-white/12 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/50"
              />
              <span className="text-[11px] font-mono-num text-slate-400 whitespace-nowrap">
                {items.length}/{allSlotItems.length} {t.shown}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {items.map((item) => {
              const unlocked = save.unlockedEquipment.includes(item.id);
              const equipped = save.equipped[item.slot] === item.id;
              const lvl = save.equipmentLevels[item.id] ?? 0;
              const prestigeOk = !item.minPrestige || save.prestigeTier >= item.minPrestige;
              const reqs = getEquipmentManufacturingReqs(item);
              const researchOk = !reqs.researchId || save.research.includes(reqs.researchId);
              const researchName = reqs.researchId ? RESEARCH_NODES.find((r) => r.id === reqs.researchId)?.name ?? reqs.researchId : undefined;
              const canUnlock = prestigeOk && researchOk && save.currencies[item.costCurrency] >= item.unlockCost && save.currencies.revolutions >= reqs.revCost;
              const upgCost = getEquipmentUpgradeCost(item.upgradeBaseCost, lvl);
              const canUpgrade = unlocked && lvl < item.maxUpgradeLevel && save.currencies.spinPoints >= upgCost;
              const baseEff = formatEffectSummary(item.baseEffect);
              const lvlEff = formatEffectSummary(item.effectPerLevel);

              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded border transition-colors ${
                    equipped
                      ? 'bg-[#1a1f29] border-amber-500/55'
                      : 'bg-[#131720] border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px]">
                        <span className={`font-medium capitalize ${RARITY_COLOR[item.rarity]}`}>{item.rarity}</span>
                        <span className="text-slate-500"> · {item.specialization} · Q{item.quality}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-100 mt-0.5">{item.name}</h3>
                    </div>
                    {equipped && <span className="text-xs font-medium text-amber-300 shrink-0">{t.equipped}</span>}
                  </div>

                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{item.description}</p>
                  {item.tradeoff && <p className="mt-1 text-[11px] text-amber-300/80">Tradeoff: {item.tradeoff}</p>}

                  <div className="mt-2 text-[11px] font-mono-num text-sky-300/90">
                    {baseEff.length > 0 ? baseEff.join(' · ') : 'Baseline component'}
                  </div>
                  {lvlEff.length > 0 && (
                    <div className="mt-0.5 text-[11px] font-mono-num text-slate-400">
                      Per upgrade: {lvlEff.join(' · ')}
                    </div>
                  )}

                  {currentItem && !equipped && (
                    <div className="mt-1.5 text-[11px] text-slate-400">
                      Quality delta vs equipped:{' '}
                      <span className={item.quality >= currentItem.quality ? 'text-emerald-300' : 'text-rose-300'}>
                        {item.quality >= currentItem.quality ? '+' : ''}
                        {item.quality - currentItem.quality}
                      </span>
                    </div>
                  )}

                  <div className="mt-3 pt-2 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                    {!unlocked ? (
                      <>
                        <span className="text-[11px] font-mono-num text-slate-300">
                          {!prestigeOk
                            ? `Requires Prestige Tier ${item.minPrestige}`
                            : !researchOk
                              ? `Requires Research: ${researchName}`
                              : `${formatNum(item.unlockCost)} ${getCurrencyLabel(item.costCurrency)}${reqs.revCost > 0 ? ` · ${formatNum(reqs.revCost)} REV` : ''}`}
                        </span>
                        <button
                          type="button"
                          disabled={!canUnlock}
                          onClick={() => onUnlockEquipment(item.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                            canUnlock
                              ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                              : 'bg-white/6 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {t.manufacture}
                        </button>
                      </>
                    ) : (
                      <div className="flex items-center justify-between w-full gap-2">
                        <button
                          type="button"
                          disabled={equipped}
                          onClick={() => onEquipItem(item.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                            equipped
                              ? 'bg-white/5 text-slate-500 cursor-default'
                              : 'bg-white/12 text-slate-100 hover:bg-white/20'
                          }`}
                        >
                          {equipped ? t.active : t.equip}
                        </button>

                        {lvl < item.maxUpgradeLevel ? (
                          <button
                            type="button"
                            disabled={!canUpgrade}
                            onClick={() => onUpgradeEquipment(item.id)}
                            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                              canUpgrade
                                ? 'bg-amber-500/20 border border-amber-500/50 text-amber-200 hover:bg-amber-500/30'
                                : 'bg-white/5 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            {t.upgrade} {lvl}→{lvl + 1} ({formatNum(upgCost)} SP)
                          </button>
                        ) : (
                          <span className="text-xs text-emerald-300 font-medium">{t.maxLevel}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
