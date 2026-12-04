import { FaIcon } from './FaIcon';

/** Error banner announced to screen readers. */
export function ErrorBanner({ message, onRetry, retryLabel = 'Retry' }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="ui-error" role="alert">
      <FaIcon name="exclamation-triangle" />
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="ui-error-retry" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}
