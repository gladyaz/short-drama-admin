import { WIZARD_STEPS, type WizardStep } from './wizard-steps';

interface ImportStepperProps {
  current: WizardStep;
  /** Steps the operator may jump to right now. */
  reachable: ReadonlySet<WizardStep>;
  onSelect: (step: WizardStep) => void;
}

/**
 * The bulk-import wizard's step list. Each step is a real button (keyboard
 * reachable); the current one carries `aria-current="step"`, and steps whose
 * prerequisites are not met yet are disabled rather than hidden.
 */
export function ImportStepper({
  current,
  reachable,
  onSelect,
}: ImportStepperProps) {
  const currentIndex = WIZARD_STEPS.findIndex((step) => step.id === current);

  return (
    <nav aria-label="Bulk import steps">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {WIZARD_STEPS.map((step, index) => {
          const isCurrent = step.id === current;
          const isPast = index < currentIndex;
          const tone = isCurrent
            ? 'border-primary bg-primary/10 text-text'
            : isPast
              ? 'border-border bg-surface text-text'
              : 'border-border bg-surface text-text-secondary';
          return (
            <li key={step.id}>
              <button
                type="button"
                onClick={() => onSelect(step.id)}
                disabled={!reachable.has(step.id) && !isCurrent}
                aria-current={isCurrent ? 'step' : undefined}
                className={`flex min-h-11 w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-sm font-medium transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60 ${tone}`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    isCurrent || isPast
                      ? 'bg-primary text-white'
                      : 'bg-surface-muted text-text-secondary'
                  }`}
                >
                  {index + 1}
                </span>
                {step.label}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
