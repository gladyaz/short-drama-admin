import { issueLabel, type ImportIssue } from '../../lib/bulk-import/issues';

interface IssueListProps {
  issues: readonly ImportIssue[];
  /** Show only the first N, with a "+M more" note. */
  limit?: number;
}

/**
 * Issues as readable text: a short label, the operator-facing detail, and
 * the original code (for diagnostics / support), plus whether the server or
 * the browser found it.
 */
export function IssueList({ issues, limit }: IssueListProps) {
  if (issues.length === 0) return null;
  const shown = limit === undefined ? issues : issues.slice(0, limit);
  const hidden = issues.length - shown.length;

  return (
    <ul className="flex flex-col gap-1.5">
      {shown.map((issue, index) => (
        <li
          key={`${issue.code}-${index}`}
          className="text-xs leading-snug text-text-secondary"
        >
          <span
            className={`font-semibold ${
              issue.severity === 'error' ? 'text-error' : 'text-warning'
            }`}
          >
            {issueLabel(issue.code)}.
          </span>{' '}
          <span>{issue.message}</span>{' '}
          {issue.blocksRegistration ? (
            <span className="font-semibold text-error">(must fix) </span>
          ) : null}
          <code className="whitespace-nowrap text-[11px] text-text-muted">
            {issue.code}
            {issue.source === 'server' ? ' · server' : ' · local check'}
          </code>
        </li>
      ))}
      {hidden > 0 ? (
        <li className="text-xs text-text-muted">+{hidden} more</li>
      ) : null}
    </ul>
  );
}
