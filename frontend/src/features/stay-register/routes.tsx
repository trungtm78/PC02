import { lazy, type ReactElement } from 'react';
import { Route } from 'react-router-dom';
import { wrapRoute } from '@/lib/features/wrapRoute';
import { DungLaiTheoId } from '@/lib/features/dungLaiTheoId';
import { StayRegisterKind } from '@/shared/enums/generated';
import { StayRegisterGate } from './components/StayRegisterGate';
import { STAY_PATHS } from './menu';

const StayRegisterTitlePage = lazy(() => import('@/pages/stay-register/StayRegisterTitlePage'));
const SuspensionRegisterListPage = lazy(() => import('@/pages/stay-register/SuspensionRegisterListPage'));
const StayEntryFormPage = lazy(() => import('@/pages/stay-register/StayEntryFormPage'));

/**
 * The same four addresses for each register: the list, a new entry, an entry to read and the same entry to edit. The
 * three form addresses are rebuilt when the address changes, so no state of one entry reaches another.
 */
function routesOf(register: StayRegisterKind): ReactElement[] {
  const { list, create } = STAY_PATHS[register];
  return [
    <Route
      key={`${register}-list`}
      path={list}
      element={wrapRoute(
        <StayRegisterGate>
          {register === StayRegisterKind.SUSPENSION ? (
            <SuspensionRegisterListPage />
          ) : (
            <StayRegisterTitlePage register={register} screen="list" />
          )}
        </StayRegisterGate>,
      )}
    />,
    <Route
      key={`${register}-new`}
      path={create}
      element={wrapRoute(
        <StayRegisterGate>
          <DungLaiTheoId>
            <StayEntryFormPage key="new" register={register} mode="create" />
          </DungLaiTheoId>
        </StayRegisterGate>,
      )}
    />,
    <Route
      key={`${register}-view`}
      path={`${list}/:id`}
      element={wrapRoute(
        <StayRegisterGate>
          <DungLaiTheoId>
            <StayEntryFormPage key="view" register={register} mode="view" />
          </DungLaiTheoId>
        </StayRegisterGate>,
      )}
    />,
    <Route
      key={`${register}-edit`}
      path={`${list}/:id/edit`}
      element={wrapRoute(
        <StayRegisterGate>
          <DungLaiTheoId>
            <StayEntryFormPage key="edit" register={register} mode="edit" />
          </DungLaiTheoId>
        </StayRegisterGate>,
      )}
    />,
  ];
}

export function renderStayRegisterRoutes(): ReactElement[] {
  return [...routesOf(StayRegisterKind.SUSPENSION), ...routesOf(StayRegisterKind.DISCONTINUATION)];
}
