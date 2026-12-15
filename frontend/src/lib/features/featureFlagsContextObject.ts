import { createContext, useContext } from 'react';
import type { FeatureFlag } from './types';

export interface FeatureFlagsContextValue {
  flags: Map<string, FeatureFlag>;
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

/**
 * Đối tượng context tách khỏi `FeatureFlagsContext.tsx`: hook đọc cờ đặt ở tệp `.ts` được, không
 * làm tệp component xuất thêm thứ không phải component (phá fast refresh).
 */
export const FeatureFlagsContext = createContext<FeatureFlagsContextValue | null>(null);

// Backoff schedule for transient network errors. 401 is handled separately.
// Exported so tests can override with short delays.
export const RETRY_DELAYS_MS: number[] = [500, 1500, 3000];

export function useFeatureFlagsContext(): FeatureFlagsContextValue {
  const ctx = useContext(FeatureFlagsContext);
  if (!ctx) {
    throw new Error(
      'useFeatureFlagsContext must be used inside <FeatureFlagsProvider>',
    );
  }
  return ctx;
}
