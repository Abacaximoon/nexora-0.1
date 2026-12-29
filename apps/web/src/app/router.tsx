import { lazy } from 'react';
import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom';
import { AdminLayout } from '@/components/layout/AdminLayout';
import { AppShell } from '@/components/layout/AppShell';
import { ADMIN_PAGES, ADMIN_PERMISSIONS } from '@/components/layout/navigation';
import { FavoritesPage, WatchlistPage } from '@/pages/FlaggedPage';
import { ExplorePage } from '@/pages/ExplorePage';
import { HistoryPage } from '@/pages/HistoryPage';
import { HomeRoute } from '@/pages/HomeRoute';
import { UploadProvider } from '@/features/uploads/UploadProvider';
import { LibraryPage } from '@/pages/LibraryPage';
import { LoginPage } from '@/pages/LoginPage';
import { MediaPage } from '@/pages/MediaPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { RouteErrorPage } from '@/pages/RouteErrorPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { AuthGate, GuestGate, RequirePermission, RootGate, SetupGate } from './guards';

const SetupPage = lazy(() => import('@/pages/SetupPage'));
const WatchPage = lazy(() => import('@/pages/WatchPage'));
const OverviewPage = lazy(() => import('@/pages/admin/OverviewPage'));
const LibrariesPage = lazy(() => import('@/pages/admin/LibrariesPage'));
const StoragePage = lazy(() => import('@/pages/admin/StoragePage'));
const UsersPage = lazy(() => import('@/pages/admin/UsersPage'));
const SessionsPage = lazy(() => import('@/pages/admin/SessionsPage'));
const LogsPage = lazy(() => import('@/pages/admin/LogsPage'));
const JobsPage = lazy(() => import('@/pages/admin/JobsPage'));
const AppearancePage = lazy(() => import('@/pages/admin/AppearancePage'));
const MetadataPage = lazy(() => import('@/pages/admin/MetadataPage'));
const InboxPage = lazy(() => import('@/pages/InboxPage'));

const adminElements = {
  overview: <OverviewPage />,
  libraries: <LibrariesPage />,
  storage: <StoragePage />,
  users: <UsersPage />,
  sessions: <SessionsPage />,
  logs: <LogsPage />,
  jobs: <JobsPage />,
  appearance: <AppearancePage />,
  metadata: <MetadataPage />,
};

export const router = createBrowserRouter([
  {
    element: <RootGate />,
    errorElement: <RouteErrorPage />,
    children: [
      { element: <SetupGate />, children: [{ path: '/setup', element: <SetupPage /> }] },
      { element: <GuestGate />, children: [{ path: '/login', element: <LoginPage /> }] },
      {
        element: <AuthGate />,
        children: [
          {
            // Acima do player e do AppShell: os envios continuam durante a navegação.
            element: (
              <UploadProvider>
                <Outlet />
              </UploadProvider>
            ),
            children: [
              // O player fica fora do AppShell: tela imersiva, sem sidebar.
              {
                element: <RequirePermission anyOf={['library.view']} />,
                children: [
                  {
                    element: <RequirePermission anyOf={['playback.watch']} />,
                    children: [
                      { path: '/watch/media/:id', element: <WatchPage type="MEDIA_ITEM" /> },
                      { path: '/watch/episode/:id', element: <WatchPage type="EPISODE" /> },
                    ],
                  },
                ],
              },
              {
                path: '/',
                element: <AppShell />,
                children: [
                  {
                    errorElement: <RouteErrorPage />,
                    children: [
                      { index: true, element: <HomeRoute /> },
                      { path: 'settings', element: <SettingsPage /> },
                      {
                        element: <RequirePermission anyOf={['library.view']} />,
                        children: [
                          { path: 'libraries/:id', element: <LibraryPage /> },
                          { path: 'media/:id', element: <MediaPage /> },
                          { path: 'explore', element: <ExplorePage /> },
                          { path: 'favorites', element: <FavoritesPage /> },
                          { path: 'list', element: <WatchlistPage /> },
                          { path: 'history', element: <HistoryPage /> },
                          { path: 'inbox', element: <InboxPage /> },
                        ],
                      },
                      // Endereço da 0.2.6.
                      { path: 'admin/tmdb', element: <Navigate to="/admin/metadata" replace /> },
                      {
                        path: 'admin',
                        element: <RequirePermission anyOf={ADMIN_PERMISSIONS} />,
                        children: [
                          {
                            element: <AdminLayout />,
                            children: ADMIN_PAGES.map((page) => ({
                              element: <RequirePermission anyOf={page.permissions} />,
                              children: [
                                page.path === ''
                                  ? { index: true, element: adminElements[page.key] }
                                  : { path: page.path, element: adminElements[page.key] },
                              ],
                            })),
                          },
                        ],
                      },
                      { path: '*', element: <NotFoundPage /> },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);
