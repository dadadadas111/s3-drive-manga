/**
 * @file App.tsx
 * @description Root React component. Sets up client-side routing.
 *
 * Routes:
 *   /drive           — Virtual file system browser (DriveView)
 *   /manga/:id       — Paginated manga reader (MangaReader)
 *
 * Auth state is intentionally omitted here for scaffold clarity — a real
 * implementation would wrap routes in a ProtectedRoute component that checks
 * a stored JWT and redirects unauthenticated users to /login.
 */

import { BrowserRouter, Route, Routes, Navigate } from 'react-router-dom';
import DriveView from './drive/DriveView';
import MangaReader from './manga/MangaReader';

/**
 * App — root routing shell.
 * Redirects the index path to /drive so the drive is the default landing page.
 */
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Default landing page: the file browser */}
        <Route path="/" element={<Navigate to="/drive" replace />} />

        {/* Virtual file system browser */}
        <Route path="/drive" element={<DriveView />} />

        {/* Folder-specific: /drive/:folderId opens a folder directly */}
        <Route path="/drive/:folderId" element={<DriveView />} />

        {/* Manga reader: :id is the VFS folder ObjectId */}
        <Route path="/manga/:id" element={<MangaReader />} />
      </Routes>
    </BrowserRouter>
  );
}
