import { useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/useAccess'

/**
 * Task permissions for the signed-in user. The dealer app checks the Task Board page
 * (`task-board`: `create` / `update` / `delete` / `comment`); the agent app checks the vehicle tasks
 * section (`vehicle-tasks`: `create` / `update` / `delete`, and comments need `update`). Same rule as
 * the server's `/process-tasks` routes. Permissive while the rights load (see `useAccess`).
 *
 * @returns {{ canCreate: boolean, canUpdate: boolean, canDelete: boolean, canComment: boolean }}
 */
export function useTaskAccess() {
  const { user } = useAuth()
  const { can } = useAccess()
  const page = user?.role === 'agent' ? 'vehicle-tasks' : 'task-board'
  return {
    canCreate: can(page, 'create'),
    canUpdate: can(page, 'update'),
    canDelete: can(page, 'delete'),
    canComment: user?.role === 'agent' ? can('vehicle-tasks', 'update') : can('task-board', 'comment'),
  }
}
