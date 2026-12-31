import { CheckCircle, X } from 'lucide-react';
import { dismissFlash, useFlashMessage } from '@/hooks/useFlashMessage';

/** The one place of the app that says what `flashSuccess` was given; it stays through a change of screen. */
export function FlashMessageBar() {
  const message = useFlashMessage();
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 top-20 z-[70] max-w-md">
      {message && (
        <div
          key={message.id}
          data-testid="flash-message"
          className="pointer-events-auto flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 shadow-lg"
        >
          <CheckCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <p className="flex-1 break-words font-medium">{message.text}</p>
          <button type="button" onClick={dismissFlash} aria-label="Đóng thông báo" className="rounded p-0.5 hover:bg-green-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
