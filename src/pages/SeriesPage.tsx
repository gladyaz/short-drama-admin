/**
 * Placeholder route (11C-A3). Series management — coming in 11C-A4. The
 * backend has no series-CRUD endpoint yet; the real page will sit behind a
 * typed, swap-ready mock adapter and be clearly badged as contract-only
 * until that endpoint exists.
 */
export default function SeriesPage() {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-bold text-text">Series</h1>
      <p className="max-w-2xl text-sm text-text-secondary">
        Series management — coming in 11C-A4. There is no series-CRUD backend
        endpoint yet.
      </p>
    </div>
  );
}
