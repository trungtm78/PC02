import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { authStore } from '@/stores/auth.store';
import App from '../App';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(() => new Promise(() => {})) } }));
vi.mock('@/lib/features', () => ({
  FEATURE_MODULES: [],
  FeatureFlagsProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/features/_shared/modals/CompositeModalProvider', () => ({
  CompositeModalProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/layouts/MainLayout', async () => {
  const { Outlet } = await import('react-router-dom');
  return { MainLayout: () => <Outlet /> };
});
vi.mock('@/pages/auth/LoginPage', () => ({ default: () => <div>SIGN IN</div> }));

/** BH-16: a link to a screen that does not exist led to the sign-in page, as if the session had ended. */
describe('an address no screen answers to', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/settings/deadline');
  });

  it('says so to somebody signed in, and leaves the session alone', async () => {
    vi.spyOn(authStore, 'isAuthenticated').mockReturnValue(true);
    render(<App />);
    expect(await screen.findByTestId('not-found-page')).toHaveTextContent('Không có trang này');
    expect(window.location.pathname).toBe('/settings/deadline');
  });

  it('leads somebody signed out to the sign-in page', async () => {
    vi.spyOn(authStore, 'isAuthenticated').mockReturnValue(false);
    render(<App />);
    expect(await screen.findByText('SIGN IN')).toBeInTheDocument();
  });
});
