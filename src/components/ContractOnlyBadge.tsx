interface ContractOnlyBadgeProps {
  label?: string;
  /** Explanatory tooltip text (rendered as the native `title` attribute). */
  detail: string;
}

/**
 * Visual marker for a UI surface that depends on a backend endpoint that
 * does not exist yet. Per the Phase 11 admin-dashboard rules ("never invent
 * a backend endpoint... any UI for those must be clearly badged"), every
 * contract-only surface (e.g. the Series create/edit form, 11C-A4) renders
 * this badge so an operator can never mistake it for a working feature.
 */
export function ContractOnlyBadge({
  label = 'Pending backend endpoint',
  detail,
}: ContractOnlyBadgeProps) {
  return (
    <span
      title={detail}
      className="inline-flex items-center gap-1.5 rounded-full border border-warning/50 bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning"
    >
      {label}
    </span>
  );
}
