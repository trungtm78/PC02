/**
 * AC-107, BH-14: the session ended while a record was open; the sign-in has to know which page to come back to.
 * The gate is the one place every protected page passes, so it remembers the page it turns away.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../ProtectedRoute';
import { forgetReturnPath, takeReturnPath } from '@/lib/returnPath';

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<div>SIGN-IN</div>} />
        <Route
          path="/so-tam-dinh-chi/:id/edit"
          element={
            <ProtectedRoute>
              <div>RECORD</div>
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute: the page it turns away is where the sign-in comes back to', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    takeReturnPath();
  });

  it('no session on a record: to the sign-in, remembering the record with its query', () => {
    at('/so-tam-dinh-chi/e1/edit?tab=history');
    expect(screen.getByText('SIGN-IN')).toBeInTheDocument();
    expect(takeReturnPath()).toBe('/so-tam-dinh-chi/e1/edit?tab=history');
  });

  it('a signed-in person is let in and nothing is remembered', () => {
    sessionStorage.setItem('accessToken', 'a.b.c');
    at('/so-tam-dinh-chi/e1/edit');
    expect(screen.getByText('RECORD')).toBeInTheDocument();
    expect(takeReturnPath()).toBeNull();
  });

  it('after a sign-out the page is not remembered: the next person to sign in goes to the home page', () => {
    forgetReturnPath();
    at('/so-tam-dinh-chi/e1/edit');
    expect(screen.getByText('SIGN-IN')).toBeInTheDocument();
    expect(takeReturnPath()).toBeNull();
  });
});
