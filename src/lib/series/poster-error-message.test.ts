import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import {
  UploadFailedError,
  UploadNetworkError,
  UploadTimeoutError,
} from '../upload/xhr-upload-adapter';
import { posterErrorMessage } from './poster-error-message';

/**
 * Two invariants matter more than the exact wording, and both are asserted for
 * every branch below:
 *
 *  1. A failure must never imply the saved poster changed. Every backend
 *     failure in this flow leaves `Series.coverImageKey` untouched by
 *     contract, so the copy has to say so — an admin who is unsure what state
 *     the series is in will go looking for a problem that does not exist.
 *  2. No raw storage detail leaks. Presigned URLs are credential-bearing and
 *     object keys are meaningless to an operator.
 */

function apiError(status: number, code: string, message = 'raw backend text') {
  return new ApiError(status, code, message);
}

/** Failures where the saved poster demonstrably survives. */
const PRESERVING_CASES: ReadonlyArray<[string, unknown]> = [
  ['superseded', apiError(409, 'SERIES_COVER_KEY_SUPERSEDED')],
  ['invalid key', apiError(400, 'SERIES_COVER_KEY_INVALID')],
  ['content type', apiError(409, 'SERIES_COVER_CONTENT_TYPE_NOT_ALLOWED')],
  ['size', apiError(409, 'SERIES_COVER_SIZE_OUT_OF_BOUND')],
  ['object missing', apiError(400, 'MEDIA_FILE_NOT_FOUND')],
  ['server error', apiError(500, 'INTERNAL_ERROR')],
  ['network', new UploadNetworkError()],
  ['timeout', new UploadTimeoutError()],
  ['storage rejected', new UploadFailedError(403)],
];

describe('posterErrorMessage', () => {
  it.each(PRESERVING_CASES)(
    'states the saved poster is unchanged for a %s failure',
    (_label, error) => {
      expect(posterErrorMessage(error, 'complete')).toMatch(
        /saved poster is unchanged/i,
      );
    },
  );

  it('tells the admin a newer selection won, rather than suggesting a retry of the same file', () => {
    const message = posterErrorMessage(
      apiError(409, 'SERIES_COVER_KEY_SUPERSEDED'),
      'complete',
    );

    expect(message).toMatch(/newer poster selection replaced this upload/i);
    expect(message).toMatch(/re-select/i);
  });

  it('names the real size limit when the uploaded object was out of bounds', () => {
    expect(
      posterErrorMessage(
        apiError(409, 'SERIES_COVER_SIZE_OUT_OF_BOUND'),
        'complete',
      ),
    ).toMatch(/10 MB/);
  });

  it('directs the admin to refresh when the series is gone', () => {
    expect(
      posterErrorMessage(apiError(404, 'SERIES_NOT_FOUND'), 'presign'),
    ).toMatch(/no longer exists/i);
  });

  it('maps auth, permission and rate-limit statuses to distinct guidance', () => {
    expect(posterErrorMessage(apiError(401, 'HTTP_ERROR'), 'presign')).toMatch(
      /session expired/i,
    );
    expect(posterErrorMessage(apiError(403, 'HTTP_ERROR'), 'presign')).toMatch(
      /do not have permission/i,
    );
    expect(posterErrorMessage(apiError(429, 'HTTP_ERROR'), 'presign')).toMatch(
      /too many upload attempts/i,
    );
  });

  it('explains a pre-upload rejection at the presign stage in terms the admin can act on', () => {
    const message = posterErrorMessage(apiError(400, 'HTTP_ERROR'), 'presign');

    expect(message).toMatch(/JPG, PNG, or WebP/i);
    expect(message).toMatch(/10 MB/);
  });

  it('says the CURRENT poster is unchanged when removal fails', () => {
    // Distinct wording from the upload stages: nothing was being replaced, so
    // "saved poster" would read as if an upload had been attempted.
    expect(
      posterErrorMessage(apiError(500, 'INTERNAL_ERROR'), 'remove'),
    ).toMatch(/current poster is unchanged/i);
    expect(posterErrorMessage(new Error('boom'), 'remove')).toMatch(
      /current poster is unchanged/i,
    );
  });

  it('never leaks a presigned URL, object key, or raw storage text', () => {
    const leaky = new ApiError(
      500,
      'INTERNAL_ERROR',
      'PUT https://storage.example/put?X-Amz-Signature=deadbeef failed for admin-series/series-alpha/cover/k1',
    );

    const message = posterErrorMessage(leaky, 'transfer');

    expect(message).not.toMatch(/https?:/);
    expect(message).not.toMatch(/admin-series\//);
    expect(message).not.toMatch(/X-Amz/i);
  });

  it('falls back to a retry message for an unrecognized failure rather than swallowing it', () => {
    expect(posterErrorMessage(new Error('weird'), 'presign')).toMatch(
      /could not prepare the upload/i,
    );
    expect(posterErrorMessage({ nope: true }, 'complete')).toMatch(
      /did not finish/i,
    );
  });
});
