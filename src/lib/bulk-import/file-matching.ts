import { normalizeManifestFilename } from './manifest-hash';

/**
 * Matches browser-selected files to episode rows by METADATA ONLY — name,
 * size and (for folder picks) relative path. File contents are never read;
 * a `File` here is only a handle to upload later.
 *
 * Identity follows the backend manifest: the episode's `sourceFilename` is a
 * case-sensitive basename, and the same basename may legitimately belong to
 * different series (`A/EP01.mp4`, `B/EP01.mp4`). A global `name → File` map
 * would pick the wrong file in that case, so matching is per episode:
 *
 * 1. Files named `sourceFilename` whose folder path contains a folder named
 *    exactly like the row's series ID (recommended layout:
 *    `<any>/<SERIES_ID>/EP01.mp4`). One → matched; several → ambiguous.
 * 2. Otherwise, files with that name in NO series folder ("neutral" files,
 *    e.g. picked with the plain multi-file picker). Matched only when exactly
 *    one such file exists AND exactly one series still needs that name
 *    without a folder match — anything else is reported as ambiguous so the
 *    operator disambiguates instead of the importer guessing.
 *
 * Image files are posters, never episode videos, and dot-files (`.DS_Store`)
 * are ignored. Every lookup is a map access, so matching is linear in
 * rows + files.
 */

/** The `File` surface matching reads. A real `File` satisfies it. */
export interface LocalFileLike {
  readonly name: string;
  readonly size: number;
  readonly lastModified?: number;
  /** Set by folder selection (`webkitdirectory`): `Folder/Sub/EP01.mp4`. */
  readonly webkitRelativePath?: string;
}

export interface EpisodeFileRequest {
  /** Caller's key for the row (e.g. its CSV line). */
  key: number;
  seriesId: string;
  sourceFilename: string;
}

export type AmbiguityReason =
  | 'several-in-series-folder'
  | 'several-with-name'
  | 'name-used-by-several-series';

export type FileMatch<TFile extends LocalFileLike> =
  | { status: 'matched'; file: TFile; via: 'series-folder' | 'name' }
  | { status: 'missing'; inOtherSeriesFolders: boolean }
  | { status: 'ambiguous'; reason: AmbiguityReason; candidates: string[] };

export interface FileMatchStats {
  /** Distinct files after de-duplicating repeated picks. */
  selectedFiles: number;
  /** Image files (poster candidates) — never matched to episodes here. */
  imageFiles: number;
  /** Hidden/system files skipped (names starting with "."). */
  ignoredFiles: number;
  /** Distinct files matched to at least one episode row. */
  matchedFiles: number;
  /** Non-image files no row asked for (or only ambiguously). */
  unreferencedFiles: number;
}

export interface FileMatchResult<TFile extends LocalFileLike> {
  matches: Map<number, FileMatch<TFile>>;
  stats: FileMatchStats;
}

const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.heic',
]);

export function isImageFilename(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return dot > 0 && IMAGE_EXTENSIONS.has(name.slice(dot).toLowerCase());
}

/** The path a file shows the operator: its relative path, else its name. */
export function displayPath(file: LocalFileLike): string {
  return file.webkitRelativePath || file.name;
}

/** Folder names above the file in a folder pick (empty for a plain pick). */
function folderSegments(file: LocalFileLike): string[] {
  const path = file.webkitRelativePath ?? '';
  if (path === '') return [];
  return path
    .split('/')
    .slice(0, -1)
    .map((segment) => segment.normalize('NFC'));
}

/** Drops repeated picks of the same file (same path, name, size, mtime). */
export function dedupeFiles<TFile extends LocalFileLike>(
  files: readonly TFile[],
): TFile[] {
  const seen = new Set<string>();
  return files.filter((file) => {
    const key = JSON.stringify([
      file.webkitRelativePath ?? '',
      file.name,
      file.size,
      file.lastModified ?? null,
    ]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

interface IndexedFiles<TFile> {
  /** `[seriesId, name]` → files of that name inside that series' folder. */
  inSeriesFolder: Map<string, TFile[]>;
  /** name → files of that name in no series folder. */
  neutral: Map<string, TFile[]>;
  /** Names that exist inside SOME series folder. */
  namesInSeriesFolders: Set<string>;
  imageFiles: number;
  ignoredFiles: number;
  videoCandidates: TFile[];
}

function pairKey(seriesId: string, name: string): string {
  return JSON.stringify([seriesId, name]);
}

function pushTo<V>(map: Map<string, V[]>, key: string, value: V): void {
  const list = map.get(key);
  if (list) {
    list.push(value);
  } else {
    map.set(key, [value]);
  }
}

function indexFiles<TFile extends LocalFileLike>(
  files: readonly TFile[],
  seriesIds: ReadonlySet<string>,
): IndexedFiles<TFile> {
  const inSeriesFolder = new Map<string, TFile[]>();
  const neutral = new Map<string, TFile[]>();
  const namesInSeriesFolders = new Set<string>();
  const videoCandidates: TFile[] = [];
  let imageFiles = 0;
  let ignoredFiles = 0;

  for (const file of files) {
    if (file.name.startsWith('.')) {
      ignoredFiles += 1;
      continue;
    }
    if (isImageFilename(file.name)) {
      imageFiles += 1;
      continue;
    }
    videoCandidates.push(file);
    const name = normalizeManifestFilename(file.name);
    const seriesFolders = new Set(
      folderSegments(file).filter((segment) => seriesIds.has(segment)),
    );
    if (seriesFolders.size === 0) {
      pushTo(neutral, name, file);
      continue;
    }
    namesInSeriesFolders.add(name);
    for (const seriesId of seriesFolders) {
      pushTo(inSeriesFolder, pairKey(seriesId, name), file);
    }
  }

  return {
    inSeriesFolder,
    neutral,
    namesInSeriesFolders,
    imageFiles,
    ignoredFiles,
    videoCandidates,
  };
}

export interface MatchOptions {
  /**
   * Every series ID of the batch, when `requests` is only a subset of its
   * rows (UI-2 re-selection matches only rows that still need a file). A
   * folder named after ANY batch series is a series folder — so a file in
   * series A's folder can never be handed to series B just because A no
   * longer needs files.
   */
  knownSeriesIds?: Iterable<string>;
}

export function matchEpisodeFiles<TFile extends LocalFileLike>(
  requests: readonly EpisodeFileRequest[],
  selectedFiles: readonly TFile[],
  options: MatchOptions = {},
): FileMatchResult<TFile> {
  const files = dedupeFiles(selectedFiles);
  const seriesIds = new Set(
    [
      ...requests.map((request) => request.seriesId),
      ...(options.knownSeriesIds ?? []),
    ].map((seriesId) => seriesId.normalize('NFC')),
  );
  const index = indexFiles(files, seriesIds);

  // For each name: the series that need it but have no file of that name in
  // their own folder — the only series competing for a neutral file.
  const seriesNeedingNeutral = new Map<string, Set<string>>();
  for (const request of requests) {
    const seriesId = request.seriesId.normalize('NFC');
    const name = request.sourceFilename;
    if (!index.inSeriesFolder.has(pairKey(seriesId, name))) {
      const needing = seriesNeedingNeutral.get(name) ?? new Set<string>();
      needing.add(seriesId);
      seriesNeedingNeutral.set(name, needing);
    }
  }

  const matches = new Map<number, FileMatch<TFile>>();
  const matchedFiles = new Set<TFile>();
  for (const request of requests) {
    const match = matchOne(request, index, seriesNeedingNeutral);
    matches.set(request.key, match);
    if (match.status === 'matched') {
      matchedFiles.add(match.file);
    }
  }

  return {
    matches,
    stats: {
      selectedFiles: files.length,
      imageFiles: index.imageFiles,
      ignoredFiles: index.ignoredFiles,
      matchedFiles: matchedFiles.size,
      unreferencedFiles: index.videoCandidates.filter(
        (file) => !matchedFiles.has(file),
      ).length,
    },
  };
}

function matchOne<TFile extends LocalFileLike>(
  request: EpisodeFileRequest,
  index: IndexedFiles<TFile>,
  seriesNeedingNeutral: ReadonlyMap<string, ReadonlySet<string>>,
): FileMatch<TFile> {
  const name = request.sourceFilename;
  const seriesId = request.seriesId.normalize('NFC');

  const inFolder = index.inSeriesFolder.get(pairKey(seriesId, name)) ?? [];
  const [onlyInFolder] = inFolder;
  if (inFolder.length === 1 && onlyInFolder) {
    return { status: 'matched', file: onlyInFolder, via: 'series-folder' };
  }
  if (inFolder.length > 1) {
    return {
      status: 'ambiguous',
      reason: 'several-in-series-folder',
      candidates: inFolder.map(displayPath),
    };
  }

  const neutral = index.neutral.get(name) ?? [];
  const [onlyNeutral] = neutral;
  if (!onlyNeutral) {
    return {
      status: 'missing',
      inOtherSeriesFolders: index.namesInSeriesFolders.has(name),
    };
  }
  if (neutral.length > 1) {
    return {
      status: 'ambiguous',
      reason: 'several-with-name',
      candidates: neutral.map(displayPath),
    };
  }
  if ((seriesNeedingNeutral.get(name)?.size ?? 0) > 1) {
    return {
      status: 'ambiguous',
      reason: 'name-used-by-several-series',
      candidates: [displayPath(onlyNeutral)],
    };
  }
  return { status: 'matched', file: onlyNeutral, via: 'name' };
}
