/** Whether this browser supports picking a whole folder (`webkitdirectory`). */
export function supportsFolderSelection(): boolean {
  return (
    typeof HTMLInputElement !== 'undefined' &&
    'webkitdirectory' in HTMLInputElement.prototype
  );
}

/** Shared file-input styling (the dashboard's existing file-picker look). */
export const FILE_INPUT_CLASSES =
  'min-h-11 text-sm text-text file:mr-3 file:min-h-9 file:rounded-md file:border file:border-border file:bg-background file:px-4 file:py-2 file:text-sm file:font-medium file:text-text hover:file:bg-surface-muted';
