import { createBrowserRouter, type RouteObject } from 'react-router';

import { HomePage } from '../pages/HomePage';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { RequireAdmin } from './RequireAdmin';
import { RequireAuth } from './RequireAuth';
import { RootLayout } from './RootLayout';

/** Exported for tests, which mount the same tree in a memory router. */
export const routes: RouteObject[] = [
  {
    Component: RootLayout,
    children: [
      { path: 'login', Component: LoginPage },
      {
        // Everything inside needs a signed-in, allowed user.
        Component: RequireAuth,
        children: [
          { index: true, Component: HomePage },
          { path: 'admin', Component: RequireAdmin },
        ],
      },
      { path: '*', Component: NotFoundPage },
    ],
  },
];

export const router = createBrowserRouter(routes);
