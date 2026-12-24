import { useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  RotateCw,
  Settings,
  Thermometer,
  Wind,
  Wrench,
  Layers,
  X,
} from 'lucide-react';
import {
  getTranslations,
  getTutorialSteps,
  LANGUAGE_OPTIONS,
} from '../game/i18n';
import { LanguageCode } from '../game/types';

interface TutorialOverlayProps {
  language: LanguageCode;
  stepIndex: number;
  onChangeStep: (nextIndex: number) => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  onFinish: () => void;
}

const STEP_ICONS = [RotateCw, Wind, Thermometer, Wrench, Layers, Settings];

export function TutorialOverlay({
  language,
  stepIndex,
  onChangeStep,
  onChangeLanguage,
  onFinish,
}: TutorialOverlayProps) {
  const t = getTranslations(language);
  const steps = getTutorialSteps(language);
  const clamped = Math.max(0, Math.min(steps.length - 1, stepIndex));
  const step = steps[clamped];
  const Icon = STEP_ICONS[clamped] ?? RotateCw;
  const isFirst = clamped === 0;
  const isLast = clamped === steps.length - 1;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onFinish();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (isLast) onFinish();
        else onChangeStep(clamped + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!isFirst) onChangeStep(clamped - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clamped, isFirst, isLast, onChangeStep, onFinish]);

  // Anchor card cleanly near the relevant HUD region without hiding the 3D spinner
  const anchorClass = (() => {
    switch (step.anchor) {
      case 'top-left':
        return 'top-[146px] left-3 sm:left-6';
      case 'air-jet':
      case 'nav-upgrades':
      case 'nav-settings':
        return 'bottom-[128px] left-1/2 -translate-x-1/2';
      case 'center':
      default:
        return 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';
    }
  })();

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none"
      role="dialog"
      aria-modal="true"
      aria-label={t.tutorialBadge}
      data-testid="tutorial-overlay"
    >
      {/* Light scrim keeps the live 3D spinner and HUD readable */}
      <div
        className="pointer-events-auto absolute inset-0 bg-[#06090f]/45 backdrop-blur-[1px]"
        onClick={onFinish}
      />

      {/* Focused anchored step card */}
      <div
        className={`pointer-events-auto absolute ${anchorClass} w-[calc(100%-24px)] max-w-md rounded-lg border border-amber-400/45 bg-[#0c1017]/95 shadow-[0_20px_60px_rgba(0,0,0,0.65)] text-slate-100 overflow-hidden`}
      >
        {/* Top bar: badge + quick language switch + close */}
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-white/10 bg-[#080b10]">
          <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-amber-300">
            <Icon className="w-3.5 h-3.5" />
            <span>{t.tutorialBadge}</span>
            <span className="font-mono-num text-slate-400">
              {t.tutorialStepOf} {clamped + 1}/{steps.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center rounded border border-white/12 bg-[#111620] p-0.5" role="group" aria-label={t.languageLabel}>
              <Globe className="w-3 h-3 text-slate-400 mx-1 hidden sm:block" />
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  data-testid={`tutorial-lang-${opt.code}`}
                  onClick={() => onChangeLanguage(opt.code)}
                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded transition-colors ${
                    language === opt.code
                      ? 'bg-amber-500 text-[#0b0d11]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onFinish}
              aria-label={t.tutorialSkip}
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="px-4 py-4 space-y-3">
          <h3 className="font-display text-lg font-semibold text-[#f3f5f8] leading-snug">
            {step.title}
          </h3>
          <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
            {step.body}
          </p>
          <div className="inline-flex items-center px-2.5 py-1 rounded border border-sky-400/30 bg-sky-500/10 text-[11px] font-mono-num text-sky-200">
            {step.hint}
          </div>
        </div>

        {/* Progress dots + navigation footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-white/10 bg-[#090d14]">
          <button
            type="button"
            data-testid="tutorial-skip-btn"
            onClick={onFinish}
            className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-100 transition-colors"
          >
            {t.tutorialSkip}
          </button>

          <div className="flex items-center gap-1.5" aria-hidden="true">
            {steps.map((s, i) => (
              <span
                key={s.id}
                className={`h-1.5 rounded-full transition-all ${
                  i === clamped ? 'w-5 bg-amber-400' : i < clamped ? 'w-1.5 bg-amber-500/50' : 'w-1.5 bg-white/15'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                data-testid="tutorial-prev-btn"
                onClick={() => onChangeStep(clamped - 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/12"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                {t.tutorialPrev}
              </button>
            )}
            <button
              type="button"
              data-testid={isLast ? 'tutorial-finish-btn' : 'tutorial-next-btn'}
              onClick={() => (isLast ? onFinish() : onChangeStep(clamped + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-amber-500 text-[#0b0d11] text-xs font-semibold hover:bg-amber-400 transition-colors"
            >
              {isLast ? t.tutorialFinish : t.tutorialNext}
              {!isLast && <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
