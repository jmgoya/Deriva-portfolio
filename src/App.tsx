import { BrowserRouter, Routes, Route, useParams } from 'react-router-dom'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Canvas } from './components/Canvas'
import { BoardList } from './components/BoardList'
import { RequireAuth } from './components/RequireAuth'
import { AdminUsers } from './components/AdminUsers'
import { AdminBoards } from './components/AdminBoards'
import { getStoredGuestBoardId } from './lib/guestBoard'

// A guest's own ephemeral board (see supabase/migrations/016 and
// src/lib/guestBoard.ts) is reachable without logging in; every other board
// id still goes through the normal auth gate.
function BoardRoute() {
  const { boardId } = useParams<{ boardId: string }>()
  if (boardId === getStoredGuestBoardId()) return <Canvas />
  return <RequireAuth><Canvas /></RequireAuth>
}

export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <Routes>
          <Route path="/board/:boardId" element={<BoardRoute />} />
          <Route path="/*" element={
            <RequireAuth>
              <Routes>
                <Route path="/"      element={<BoardList />} />
                <Route path="/admin" element={<AdminUsers />} />
                <Route path="/admin/boards" element={<AdminBoards />} />
              </Routes>
            </RequireAuth>
          } />
        </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  )
}
