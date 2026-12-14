import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { useFeatureFlagsContext } from '@/lib/features/featureFlagsContextObject';
import { RouteLoading } from '@/lib/features/RouteBoundary';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { stayRegisterManifest } from '../feature.manifest';

/**
 * The screens of the registers exist only while the switch is on (AC-81): off, their addresses are "not found". An
 * enabled switch keeps the screen mounted while the switches are read again, so nothing typed is lost. A read that
 * failed is said as such, with a retry: it is not the same as a switch that is off.
 */
export function StayRegisterGate({ children }: { children: ReactElement }) {
  const { flags, isLoading, error, refresh } = useFeatureFlagsContext();
  if (flags.get(stayRegisterManifest.key)?.enabled) return children;
  if (isLoading) return <RouteLoading />;
  if (error) {
    return (
      <div role="alert" className="m-4 rounded-lg border border-red-300 bg-red-50 p-6 text-center">
        <p className="text-sm text-red-800">{L.flagsUnread.message}</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-3 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100"
        >
          {L.flagsUnread.retry}
        </button>
      </div>
    );
  }
  return (
    <div className="m-4 rounded-lg border border-slate-200 bg-white p-8 text-center">
      <h1 className="text-lg font-semibold text-slate-800">{L.notFound.title}</h1>
      <p className="mt-1 text-sm text-slate-600">{L.notFound.body}</p>
      <Link to="/dashboard" className="mt-4 inline-block text-sm font-medium text-blue-700 hover:underline">
        {L.notFound.home}
      </Link>
    </div>
  );
}
