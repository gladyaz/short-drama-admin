/** The bulk-import wizard's steps, in order. */
export type WizardStep = 'metadata' | 'media' | 'validation' | 'upload';

export const WIZARD_STEPS: readonly { id: WizardStep; label: string }[] = [
  { id: 'metadata', label: 'Metadata' },
  { id: 'media', label: 'Media' },
  { id: 'validation', label: 'Validation' },
  { id: 'upload', label: 'Upload' },
];
