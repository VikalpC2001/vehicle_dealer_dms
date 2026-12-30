import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAppAccess } from '../middlewares/access.middleware';
import {
  createProcessTaskHandler,
  listProcessTasksHandler,
  listProcessTaskBoardHandler,
  listProcessTaskHistoryHandler,
  getProcessTaskByIdHandler,
  updateProcessTaskHandler,
  deleteProcessTaskHandler,
} from '../controllers/process-task.controller';
import {
  createProcessTaskSchema,
  listProcessTasksSchema,
  listProcessTaskBoardSchema,
  listProcessTaskHistorySchema,
  getProcessTaskByIdSchema,
  updateProcessTaskSchema,
  deleteProcessTaskSchema,
} from '../validations/process-task.validation';
import {
  listTaskCommentsHandler,
  createTaskCommentHandler,
  updateTaskCommentHandler,
  deleteTaskCommentHandler,
} from '../controllers/task-comment.controller';
import {
  listTaskCommentsSchema,
  createTaskCommentSchema,
  updateTaskCommentSchema,
  deleteTaskCommentSchema,
} from '../validations/task-comment.validation';

const router = Router();

// Dealer staff use the Task Board page; agent staff use the vehicle tasks section.
const canView = requireAppAccess({
  DEALER: ['task-board', 'view'],
  AGENT: ['vehicle-tasks', 'view'],
});
const canCreate = requireAppAccess({
  DEALER: ['task-board', 'create'],
  AGENT: ['vehicle-tasks', 'create'],
});
const canUpdate = requireAppAccess({
  DEALER: ['task-board', 'update'],
  AGENT: ['vehicle-tasks', 'update'],
});
const canDelete = requireAppAccess({
  DEALER: ['task-board', 'delete'],
  AGENT: ['vehicle-tasks', 'delete'],
});
const canComment = requireAppAccess({
  DEALER: ['task-board', 'comment'],
  AGENT: ['vehicle-tasks', 'update'],
});

router.use(authenticate);

router.get('/', canView, validate(listProcessTasksSchema), asyncHandler(listProcessTasksHandler));

router.get(
  '/board',
  canView,
  validate(listProcessTaskBoardSchema),
  asyncHandler(listProcessTaskBoardHandler),
);

// Literal path — must precede `/:id` so it is not captured as an id.
router.get(
  '/history',
  canView,
  validate(listProcessTaskHistorySchema),
  asyncHandler(listProcessTaskHistoryHandler),
);

router.post(
  '/',
  canCreate,
  validate(createProcessTaskSchema),
  asyncHandler(createProcessTaskHandler),
);

router.get(
  '/:id',
  canView,
  validate(getProcessTaskByIdSchema),
  asyncHandler(getProcessTaskByIdHandler),
);

router.patch(
  '/:id',
  canUpdate,
  validate(updateProcessTaskSchema),
  asyncHandler(updateProcessTaskHandler),
);

router.delete(
  '/:id',
  canDelete,
  validate(deleteProcessTaskSchema),
  asyncHandler(deleteProcessTaskHandler),
);

// Per-task comment thread (dealer team ↔ managing agent). `/:id/comments` is a distinct pattern
// from `/:id`, so it does not collide with the task CRUD routes above.
router.get(
  '/:id/comments',
  canView,
  validate(listTaskCommentsSchema),
  asyncHandler(listTaskCommentsHandler),
);
router.post(
  '/:id/comments',
  canComment,
  validate(createTaskCommentSchema),
  asyncHandler(createTaskCommentHandler),
);
router.patch(
  '/:id/comments/:commentId',
  canComment,
  validate(updateTaskCommentSchema),
  asyncHandler(updateTaskCommentHandler),
);
router.delete(
  '/:id/comments/:commentId',
  canComment,
  validate(deleteTaskCommentSchema),
  asyncHandler(deleteTaskCommentHandler),
);

export default router;
