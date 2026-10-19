import type {
  ImportIngestionState,
  ImportRetryRowResultDto,
  ImportUploadInstructionDto,
  PrepareUploadRowDto,
} from '../api/import-batches';
import { UploadCancelledError } from '../upload/upload-adapter';
import { UploadNetworkError } from '../upload/xhr-upload-adapter';
import { MAX_PREPARE_ROWS_PER_REQUEST } from './contract';
import type { LocalFileLike } from './file-matching';
import {
  createTokenBucket,
  isAbortError,
  withRetry,
  type RateLimiter,
} from './request-pacing';
import {
  issueFromApiError,
  issueFromTransferError,
  uploadIssue,
  type UploadIssue,
} from './upload-errors';
import { confirmUpload } from './upload-complete';
import { checkFileForRow, needsUpload } from './upload-plan';
import { freshestState } from './upload-rows';
import {
  ABORTS_TRANSFERS,
  IN_HAND,
  isSessionWide,
  isUsableInstruction,
  PREPARE_GROUP_SIZE,
  PRESIGN_BURST,
  PRESIGN_REFILL_PER_SECOND,
  SNAPSHOT_THROTTLE_MS,
  uniqueSorted,
  UPLOAD_CONCURRENCY,
  URL_SAFETY_MARGIN_MS,
} from './upload-session-rules';
import {
  DEFAULT_UPLOAD_SESSION_API,
  type ActiveUpload,
  type LearnedState,
  type LocalRowState,
  type SessionPhase,
  type SessionSnapshot,
  type UploadSessionApi,
  type UploadSessionOptions,
} from './upload-session-types';

/**
 * UI-2's upload executor: a framework-free state machine that turns the
 * rows of a validated batch into uploaded, server-confirmed sources.
 *
 *   pending rowRefs ──prepare (≤ PREPARE_GROUP_SIZE)──▶ upload jobs
 *   upload job ──PUT File → R2 (≤ UPLOAD_CONCURRENCY at once)──▶ complete-upload
 *   complete-upload OK ──▶ "processing" (the backend worker owns it now)
 *
 * - ROLLING PREPARE: URLs are minted just in time, a few at a time, and only
 *   when the job buffer runs low — never for the whole batch. Recovery rows
 *   go through `retry` the same way, a small group at a time. A URL close to
 *   `expiresAt` is replaced through `retry` before its PUT starts.
 * - ONE VIDEO PER ROW: a row that already has a draft (mediaId) is only ever
 *   sent to `retry` (fresh URL, same draft); only rows without one are
 *   prepared.
 * - FILE INTEGRITY: a row that needs an upload is checked (name + size of
 *   the File mapped to its canonical rowRef) BEFORE any prepare/retry side
 *   effect, and again against the signed size before its PUT.
 * - COMPLETE-UPLOAD AMBIGUITY: if the PUT succeeded but complete-upload's
 *   answer is lost or refused as a repeat, the row is looked up (read-only)
 *   before anything else; it is completed again only if it is still a draft,
 *   and it is NEVER re-prepared into a new Video.
 * - Nothing here publishes, touches posters, or stores anything durable.
 *   Local state is executor state only; the backend stays authoritative.
 */

type UploadJob = {
  kind: 'upload';
  rowRef: number;
  mediaId: string;
  instruction: ImportUploadInstructionDto;
};
type CompleteJob = { kind: 'complete'; rowRef: number; mediaId: string };
type Job = UploadJob | CompleteJob;

const NEW_ROW: LocalRowState = {
  status: 'queued',
  mediaId: null,
  issue: null,
  uploaded: false,
};

export class UploadSession {
  private readonly api: UploadSessionApi;
  private readonly limiter: RateLimiter;
  private readonly concurrency: number;
  private readonly groupSize: number;
  private readonly now: () => number;
  private readonly rows = new Map<number, LocalRowState>();
  private readonly serverStates = new Map<number, LearnedState>();
  private readonly progress = new Map<number, ActiveUpload>();
  private readonly controllers = new Map<number, AbortController>();
  private readonly counted = new Set<number>();
  private readonly active = new Set<number>();
  /** Paused rows that must go back through `retry` (not prepare) on resume. */
  private readonly retryOnResume = new Set<number>();
  private readonly listeners = new Set<() => void>();
  private readonly lifetime = new AbortController();
  /** Rows to prepare (no draft yet). */
  private pending: number[] = [];
  /** Rows to send through `retry` (a draft exists, or operator recovery). */
  private pendingRetry: number[] = [];
  private jobs: Job[] = [];
  /** A prepare or retry request is in flight (one at a time). */
  private presigning = false;
  private phase: SessionPhase = 'idle';
  private pauseReason: UploadIssue | null = null;
  private sessionBytes = 0;
  private transferredBytes = 0;
  private version = 0;
  private emitTimer: ReturnType<typeof setTimeout> | null = null;
  private snapshot: SessionSnapshot;

  constructor(private readonly options: UploadSessionOptions) {
    this.api = options.api ?? DEFAULT_UPLOAD_SESSION_API;
    this.limiter =
      options.limiter ??
      createTokenBucket({
        capacity: PRESIGN_BURST,
        refillPerSecond: PRESIGN_REFILL_PER_SECOND,
      });
    this.concurrency = options.concurrency ?? UPLOAD_CONCURRENCY;
    this.groupSize = Math.min(
      options.prepareGroupSize ?? PREPARE_GROUP_SIZE,
      MAX_PREPARE_ROWS_PER_REQUEST,
    );
    this.now = options.now ?? (() => Date.now());
    this.snapshot = this.buildSnapshot();
  }

  /* ----------------------------- public API ----------------------------- */

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SessionSnapshot => this.snapshot;

  /** Live per-file progress of the (≤ concurrency) active PUTs. */
  getActiveUploads(): ActiveUpload[] {
    return [...this.progress.values()];
  }

  /** Completed PUT bytes plus the in-flight bytes of active PUTs. */
  getTransferredBytes(): number {
    let inFlight = 0;
    for (const upload of this.progress.values()) {
      inFlight += upload.loadedBytes;
    }
    return this.transferredBytes + inFlight;
  }

  /** Queues rows for prepare → PUT → complete. Rows already in hand are ignored. */
  start(rowRefs: readonly number[]): void {
    if (this.isDisposed()) return;
    for (const rowRef of uniqueSorted(rowRefs)) {
      const local = this.rows.get(rowRef);
      if (local && local.status !== 'error' && local.status !== 'paused') {
        continue;
      }
      this.countBytes(rowRef);
      this.route(rowRef, false);
    }
    this.goRunning();
  }

  /**
   * Operator recovery for failed/actionable rows. Rows whose PUT already
   * succeeded are confirmed with complete-upload first (no re-upload);
   * every other row goes through the backend `retry` route, which picks the
   * action (prepare, fresh URL, transcode retry, or none).
   */
  retry(rowRefs: readonly number[]): void {
    if (this.isDisposed()) return;
    for (const rowRef of uniqueSorted(rowRefs)) {
      const local = this.rows.get(rowRef);
      if (this.active.has(rowRef) || (local && IN_HAND.has(local.status))) {
        continue;
      }
      this.route(rowRef, true);
    }
    this.goRunning();
  }

  /**
   * Stops scheduling; drafts stay; resumable. An operator pause or a lost
   * connection also aborts active PUTs; an API refusal (401, 429, …) lets
   * them finish and be confirmed, since their bytes go straight to storage.
   */
  pause(reason: UploadIssue | null = null): void {
    if (this.isDisposed() || this.phase !== 'running') return;
    this.phase = 'paused';
    this.pauseReason = reason;
    for (const job of this.jobs) {
      this.setRow(job.rowRef, { status: 'paused' });
    }
    this.jobs = [];
    for (const rowRef of this.pending) {
      this.setRow(rowRef, { status: 'paused' });
    }
    this.pending = [];
    for (const rowRef of this.pendingRetry) {
      this.retryOnResume.add(rowRef);
      this.setRow(rowRef, { status: 'paused' });
    }
    this.pendingRetry = [];
    if (reason === null || ABORTS_TRANSFERS.has(reason.code)) {
      for (const controller of this.controllers.values()) controller.abort();
    }
    this.emit();
  }

  /** Re-queues every paused row; prepare (or retry) mints fresh URLs. */
  resume(): void {
    if (this.isDisposed()) return;
    this.requeuePausedAndRun();
  }

  /** Aborts everything and goes silent (unmount). Nothing server-side changes. */
  dispose(): void {
    this.lifetime.abort();
    for (const controller of this.controllers.values()) controller.abort();
    if (this.emitTimer) clearTimeout(this.emitTimer);
    this.listeners.clear();
  }

  /* ------------------------------ scheduler ----------------------------- */

  /**
   * Any operator action resumes a paused session as a whole: paused rows
   * are re-queued too, so none is left behind in `paused`.
   */
  private goRunning(): void {
    if (this.phase === 'paused') {
      this.requeuePausedAndRun();
      return;
    }
    this.phase = 'running';
    this.pauseReason = null;
    this.pump();
    this.emit();
  }

  private requeuePausedAndRun(): void {
    const paused = [...this.rows.entries()]
      .filter(([, row]) => row.status === 'paused')
      .map(([rowRef]) => rowRef)
      .sort((a, b) => a - b);
    for (const rowRef of paused) {
      this.route(rowRef, this.retryOnResume.has(rowRef));
    }
    this.pending.sort((a, b) => a - b);
    this.pendingRetry.sort((a, b) => a - b);
    this.phase = 'running';
    this.pauseReason = null;
    this.pump();
    this.emit();
  }

  /**
   * Queues a row for its cheapest safe next step: confirm bytes that already
   * reached storage; send a row that already has a draft (or an operator
   * retry) through `retry` — a fresh URL for the SAME Video; prepare only a
   * row that has no draft yet.
   */
  private route(rowRef: number, viaRetry: boolean): void {
    const local = this.rows.get(rowRef);
    this.retryOnResume.delete(rowRef);
    this.setRow(rowRef, { status: 'queued', issue: null });
    if (local?.uploaded && local.mediaId) {
      this.jobs.unshift({ kind: 'complete', rowRef, mediaId: local.mediaId });
    } else if (
      viaRetry ||
      local?.mediaId ||
      this.options.rowFor(rowRef)?.mediaId
    ) {
      this.pendingRetry.push(rowRef);
    } else {
      this.pending.push(rowRef);
    }
  }

  private pump(): void {
    if (this.isDisposed() || this.phase !== 'running') return;
    while (this.active.size < this.concurrency && this.jobs.length > 0) {
      const job = this.jobs.shift();
      if (!job) break;
      this.active.add(job.rowRef);
      void this.runJob(job).finally(() => {
        this.active.delete(job.rowRef);
        this.pump();
        this.emit();
      });
    }
    if (!this.presigning && this.jobs.length < this.concurrency) {
      if (this.pendingRetry.length > 0) void this.retryNext();
      else if (this.pending.length > 0) void this.prepareNext();
    }
    if (
      this.active.size === 0 &&
      this.jobs.length === 0 &&
      this.pending.length === 0 &&
      this.pendingRetry.length === 0 &&
      !this.presigning
    ) {
      this.phase = 'finished';
      this.emit();
    }
  }

  /**
   * Takes up to one group from a queue. Every row that needs an upload is
   * checked BEFORE the prepare/retry request, so a missing or wrong file
   * never mints a draft or URL it cannot use.
   */
  private takeGroup(queue: number[]): number[] {
    const group: number[] = [];
    while (group.length < this.groupSize && queue.length > 0) {
      const rowRef = queue.shift();
      if (rowRef === undefined) break;
      const problem = this.fileProblem(rowRef);
      if (problem) {
        this.setRow(rowRef, { status: 'error', issue: uploadIssue(problem) });
        continue;
      }
      group.push(rowRef);
    }
    return group;
  }

  /** Why the row's File cannot be uploaded (null when fine or not needed). */
  private fileProblem(rowRef: number): string | null {
    const row = this.options.rowFor(rowRef);
    if (!row) return 'FILE_REQUIRED';
    const state = freshestState(row, this.serverStates.get(rowRef));
    // A failed transcode is retried server-side; it needs no File.
    if (!needsUpload(state)) return null;
    const check = checkFileForRow(this.options.fileFor(rowRef), row);
    return check.ok ? null : check.code;
  }

  private async prepareNext(): Promise<void> {
    const group = this.takeGroup(this.pending);
    if (group.length === 0) {
      this.pump();
      return;
    }
    this.presigning = true;
    for (const rowRef of group) this.setRow(rowRef, { status: 'preparing' });
    try {
      const response = await this.presign(() =>
        this.api.prepare(this.options.batchId, group, this.signal()),
      );
      for (const instruction of response.instructions) {
        this.applyInstruction(instruction);
      }
      this.failUnanswered(group);
    } catch (error) {
      if (this.isDisposed() || isAbortError(error)) return;
      // A request-level refusal (stale batch, auth, network after retries)
      // would refuse every later group too: stop and let the operator act.
      this.pending = [...group, ...this.pending];
      for (const rowRef of group) this.setRow(rowRef, { status: 'queued' });
      this.pause(issueFromApiError(error));
    } finally {
      this.presigning = false;
      this.pump();
      this.emit();
    }
  }

  private applyInstruction(instruction: PrepareUploadRowDto): void {
    const { rowRef, mediaId } = instruction;
    switch (instruction.status) {
      case 'skipped_exists':
        this.learn(rowRef, 'skipped_exists');
        this.setRow(rowRef, { status: 'skipped', mediaId: null });
        return;
      case 'already_uploaded':
        this.learn(rowRef, 'processing');
        this.setRow(rowRef, { status: 'processing', mediaId });
        return;
      case 'upload_url_failed':
        this.learn(rowRef, 'awaiting_upload');
        this.setRow(rowRef, {
          status: 'error',
          mediaId,
          issue: uploadIssue('UPLOAD_URL_FAILED'),
        });
        return;
      case 'upload':
        this.learn(rowRef, 'awaiting_upload');
        this.enqueueUpload(rowRef, mediaId, instruction.upload);
        return;
    }
  }

  private enqueueUpload(
    rowRef: number,
    mediaId: string | null,
    instruction: ImportUploadInstructionDto | null,
  ): void {
    if (!mediaId || !instruction) {
      this.setRow(rowRef, {
        status: 'error',
        mediaId,
        issue: uploadIssue('UNSUPPORTED_UPLOAD_INSTRUCTION'),
      });
      return;
    }
    if (this.phase === 'paused') {
      this.setRow(rowRef, { status: 'paused', mediaId });
      return;
    }
    this.phase = 'running';
    this.countBytes(rowRef);
    this.setRow(rowRef, { status: 'queued', mediaId, issue: null });
    this.jobs.push({ kind: 'upload', rowRef, mediaId, instruction });
  }

  /* -------------------------------- jobs -------------------------------- */

  private async runJob(job: Job): Promise<void> {
    if (job.kind === 'complete') {
      await this.complete(job.rowRef, job.mediaId);
      return;
    }
    if (await this.upload(job)) {
      await this.complete(job.rowRef, job.mediaId);
    }
  }

  private verifyJob(job: UploadJob): LocalFileLike | null {
    const file = this.options.fileFor(job.rowRef);
    const row = this.options.rowFor(job.rowRef);
    const check = row
      ? checkFileForRow(file, row, job.instruction.sizeBytes)
      : null;
    if (!file || !check || !check.ok) {
      const code = check && !check.ok ? check.code : 'FILE_REQUIRED';
      this.setRow(job.rowRef, { status: 'error', issue: uploadIssue(code) });
      return null;
    }
    if (!isUsableInstruction(job.instruction)) {
      this.setRow(job.rowRef, {
        status: 'error',
        issue: uploadIssue('UNSUPPORTED_UPLOAD_INSTRUCTION'),
      });
      return null;
    }
    return file;
  }

  /** PUTs the row's own File; true when R2 accepted the bytes. */
  private async upload(job: UploadJob): Promise<boolean> {
    const file = this.verifyJob(job);
    if (!file) return false;
    const instruction = this.isFresh(job.instruction)
      ? job.instruction
      : await this.freshUrl(job.rowRef);
    if (!instruction || this.phase !== 'running') {
      if (instruction) this.setRow(job.rowRef, { status: 'paused' });
      return false;
    }
    if (instruction.sizeBytes !== file.size) {
      this.setRow(job.rowRef, {
        status: 'error',
        issue: uploadIssue('FILE_MISMATCH'),
      });
      return false;
    }

    const { rowRef } = job;
    const controller = new AbortController();
    this.controllers.set(rowRef, controller);
    this.progress.set(rowRef, {
      rowRef,
      loadedBytes: 0,
      totalBytes: file.size,
    });
    this.setRow(rowRef, { status: 'uploading', mediaId: job.mediaId });
    try {
      await this.options.adapter.upload({
        url: instruction.url,
        file: file as File,
        contentType: instruction.contentType,
        signal: controller.signal,
        onProgress: (event) => {
          this.progress.set(rowRef, {
            rowRef,
            loadedBytes: event.loadedBytes,
            totalBytes: event.totalBytes,
          });
        },
      });
    } catch (error) {
      // Paused when THIS attempt was aborted (pause/offline), not when the
      // session phase happens to differ by the time the catch runs.
      if (controller.signal.aborted || error instanceof UploadCancelledError) {
        this.setRow(rowRef, { status: 'paused' });
      } else if (error instanceof UploadNetworkError) {
        // A dropped connection would fail every queued row the same way.
        this.setRow(rowRef, { status: 'paused' });
        this.pause(uploadIssue('NETWORK_ERROR'));
      } else {
        this.setRow(rowRef, {
          status: 'error',
          issue: issueFromTransferError(error),
        });
      }
      return false;
    } finally {
      this.controllers.delete(rowRef);
      this.progress.delete(rowRef);
    }
    this.transferredBytes += file.size;
    this.setRow(rowRef, { status: 'completing', uploaded: true });
    return true;
  }

  private async complete(rowRef: number, mediaId: string): Promise<void> {
    this.setRow(rowRef, { status: 'completing', issue: null });
    const outcome = await confirmUpload({
      api: this.api,
      batchId: this.options.batchId,
      rowRef,
      mediaId,
      signal: this.lifetime.signal,
      wait: this.options.wait,
    });
    if (this.isDisposed()) return;
    switch (outcome.kind) {
      case 'handed_off':
        this.handedOff(rowRef, outcome.state);
        return;
      case 'reupload':
        // The object in storage is wrong or missing: a fresh PUT is needed.
        this.setRow(rowRef, {
          status: 'error',
          uploaded: false,
          issue: uploadIssue(outcome.code),
        });
        return;
      case 'pause':
        // Uploaded but unconfirmed: resume confirms it without re-uploading.
        this.setRow(rowRef, { status: 'paused', uploaded: true });
        this.pause(outcome.issue);
        return;
      case 'unconfirmed':
        this.setRow(rowRef, {
          status: 'error',
          uploaded: true,
          issue: uploadIssue('COMPLETE_UNCONFIRMED'),
        });
        return;
    }
  }

  private learn(rowRef: number, state: ImportIngestionState): void {
    this.serverStates.set(rowRef, { state, at: this.now() });
  }

  private handedOff(rowRef: number, state: ImportIngestionState): void {
    this.learn(rowRef, state);
    this.setRow(rowRef, { status: 'processing', uploaded: false, issue: null });
  }

  /* -------------------------------- retry ------------------------------- */

  /** One small `retry` group, rolled like prepare (never the whole set). */
  private async retryNext(): Promise<void> {
    const group = this.takeGroup(this.pendingRetry);
    if (group.length === 0) {
      this.pump();
      return;
    }
    this.presigning = true;
    for (const rowRef of group) this.setRow(rowRef, { status: 'preparing' });
    try {
      const response = await this.presign(() =>
        this.api.retry(this.options.batchId, group, this.signal()),
      );
      for (const result of response.results) this.applyRetryResult(result);
      this.failUnanswered(group);
    } catch (error) {
      if (this.isDisposed() || isAbortError(error)) return;
      if (isSessionWide(error)) {
        // Parked with the rest of the queue; Resume retries them again.
        this.pendingRetry = [...group, ...this.pendingRetry];
        this.pause(issueFromApiError(error));
      } else {
        const issue = issueFromApiError(error);
        for (const rowRef of group)
          this.setRow(rowRef, { status: 'error', issue });
      }
    } finally {
      this.presigning = false;
      this.pump();
      this.emit();
    }
  }

  /** Rows a response did not answer for (a contract breach) never hang. */
  private failUnanswered(rowRefs: readonly number[]): void {
    const issue = uploadIssue('RETRY_FAILED');
    for (const rowRef of rowRefs) {
      if (this.rows.get(rowRef)?.status !== 'preparing') continue;
      this.setRow(rowRef, { status: 'error', issue });
    }
  }

  private applyRetryResult(result: ImportRetryRowResultDto): void {
    const { rowRef, mediaId } = result;
    this.learn(rowRef, result.after);
    if (result.error) {
      this.setRow(rowRef, {
        status: 'error',
        mediaId,
        issue: uploadIssue(result.error.code),
      });
      return;
    }
    if (result.upload) {
      if (!this.options.fileFor(rowRef)) {
        this.setRow(rowRef, {
          status: 'error',
          mediaId,
          issue: uploadIssue('FILE_REQUIRED'),
        });
        return;
      }
      this.enqueueUpload(rowRef, mediaId, result.upload);
      return;
    }
    if (result.action === 'transcode_retried') {
      this.handedOff(rowRef, result.after);
      return;
    }
    // `none`: nothing to do — the server's state speaks for itself.
    this.rows.delete(rowRef);
    this.emit();
  }

  /** A fresh URL for one awaiting row (retry → upload_url_reissued). */
  private async freshUrl(
    rowRef: number,
  ): Promise<ImportUploadInstructionDto | null> {
    try {
      const response = await this.presign(() =>
        this.api.retry(this.options.batchId, [rowRef], this.signal()),
      );
      const result = response.results.find((r) => r.rowRef === rowRef);
      if (!result) {
        this.setRow(rowRef, {
          status: 'error',
          issue: uploadIssue('RETRY_FAILED'),
        });
      } else if (result.error || !result.upload) {
        this.applyRetryResult(result);
      } else {
        this.learn(rowRef, result.after);
        if (isUsableInstruction(result.upload)) return result.upload;
        this.setRow(rowRef, {
          status: 'error',
          issue: uploadIssue('UNSUPPORTED_UPLOAD_INSTRUCTION'),
        });
      }
    } catch (error) {
      if (this.isDisposed() || isAbortError(error)) return null;
      if (isSessionWide(error)) {
        // The row keeps its draft; Resume sends it through retry.
        this.setRow(rowRef, { status: 'paused' });
        this.pause(issueFromApiError(error));
      } else {
        this.setRow(rowRef, {
          status: 'error',
          issue: issueFromApiError(error),
        });
      }
    }
    return null;
  }

  /* ------------------------------- helpers ------------------------------ */

  private presign<T>(request: () => Promise<T>): Promise<T> {
    return withRetry(
      async () => {
        await this.limiter.acquire(this.lifetime.signal);
        return request();
      },
      { wait: this.options.wait, signal: this.lifetime.signal },
    );
  }

  private signal(): { signal: AbortSignal } {
    return { signal: this.lifetime.signal };
  }

  private isDisposed(): boolean {
    return this.lifetime.signal.aborted;
  }

  private isFresh(instruction: ImportUploadInstructionDto): boolean {
    const expiresAt = Date.parse(instruction.expiresAt);
    return (
      Number.isFinite(expiresAt) &&
      expiresAt - this.now() > URL_SAFETY_MARGIN_MS
    );
  }

  private countBytes(rowRef: number): void {
    if (this.counted.has(rowRef)) return;
    const file = this.options.fileFor(rowRef);
    if (!file) return;
    this.counted.add(rowRef);
    this.sessionBytes += file.size;
  }

  private setRow(rowRef: number, patch: Partial<LocalRowState>): void {
    this.rows.set(rowRef, { ...(this.rows.get(rowRef) ?? NEW_ROW), ...patch });
    this.emit();
  }

  /** Coalesces state changes into at most one snapshot per throttle window. */
  private emit(): void {
    if (this.emitTimer !== null || this.isDisposed()) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      if (this.isDisposed()) return;
      this.snapshot = this.buildSnapshot();
      for (const listener of this.listeners) listener();
    }, this.options.snapshotThrottleMs ?? SNAPSHOT_THROTTLE_MS);
  }

  private buildSnapshot(): SessionSnapshot {
    this.version += 1;
    return {
      phase: this.phase,
      pauseReason: this.pauseReason,
      rows: new Map(this.rows),
      serverStates: new Map(this.serverStates),
      activeRowRefs: [...this.active],
      sessionBytes: this.sessionBytes,
      version: this.version,
    };
  }
}
