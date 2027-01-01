/**
 * The access catalog: every module → page → action (and money FIELD) that a role can grant, for the
 * dealer app and the agent app. This file is the source of truth. On every API start
 * (`syncAccessCatalog`) it is written to the `modules` / `pages` / `page_actions` tables; the super
 * admin can only rename rows and switch them on or off. Codes are stable: API gates
 * (`requireAccess('vehicles', 'create')`) and the frontend (`useAccess().can('vehicles', 'create')`) use them.
 *
 * Conventions: `list` = see the list, `view` = open one record, `create` / `update` / `delete` as
 * named; other verbs are page-specific. A page code is unique within its app. The same code in both
 * apps means the same feature (e.g. `vehicle-documents`), so shared screens and shared API routes
 * can check one code for dealer employees and agent staff alike.
 */

/** The two apps whose staff get roles (matches the Prisma `RoleType` enum). */
export type AccessApp = 'DEALER' | 'AGENT';

/** ACTION = a button/verb; FIELD = a figure the member may see (money). */
export type AccessActionKind = 'ACTION' | 'FIELD';

/** One action (or field) on a page. */
export interface CatalogActionSpec {
  readonly code: string;
  readonly label: string;
  readonly kind?: AccessActionKind;
}

/** One page: a screen with a route, or a section inside another screen (`route: null`). */
export interface CatalogPageSpec {
  readonly code: string;
  readonly label: string;
  readonly route: string | null;
  readonly actions: readonly CatalogActionSpec[];
  /**
   * For a page split out of an older action. Read only when the catalog sync first creates this
   * page: every role that allowed `page.action` gets this page with all its actions, and every
   * one-off permission on that action is copied to each of them. Later syncs ignore it.
   */
  readonly carryOver?: { readonly page: string; readonly action: string };
}

/** A group of pages. */
export interface CatalogModuleSpec {
  readonly code: string;
  readonly label: string;
  readonly pages: readonly CatalogPageSpec[];
}

/** Page code → `'*'` (every action) or the action codes to grant. */
export type GrantSpec = Readonly<Record<string, '*' | readonly string[]>>;

/** A built-in role every firm gets: created on demand, editable, never deleted or deactivated. */
export interface BuiltInRoleSpec {
  readonly systemKey: string;
  readonly name: string;
  readonly description: string;
  readonly grants: GrantSpec;
}

const LIST_VIEW: readonly CatalogActionSpec[] = [
  { code: 'list', label: 'List' },
  { code: 'view', label: 'View' },
];

const CRUD: readonly CatalogActionSpec[] = [
  ...LIST_VIEW,
  { code: 'create', label: 'Create' },
  { code: 'update', label: 'Update' },
  { code: 'delete', label: 'Delete' },
];

/** Money figures on a vehicle. Hidden figures are removed by the API, not only by the screen. */
const VEHICLE_MONEY_FIELDS: readonly CatalogActionSpec[] = [
  { code: 'show-purchase-price', label: 'Show purchase price', kind: 'FIELD' },
  { code: 'show-sale-price', label: 'Show sale price', kind: 'FIELD' },
  { code: 'show-profit', label: 'Show profit and margin', kind: 'FIELD' },
];

/** Sections inside the vehicle details screen, the same in both apps. */
const VEHICLE_SECTION_PAGES: readonly CatalogPageSpec[] = [
  {
    code: 'vehicle-persons',
    label: 'Seller and buyer',
    route: null,
    actions: [
      { code: 'view', label: 'View' },
      { code: 'create', label: 'Add seller or buyer' },
      { code: 'update', label: 'Edit seller or buyer' },
      { code: 'change-buyer', label: 'Change buyer' },
      { code: 'revoke-buyer', label: 'Revoke buyer' },
    ],
  },
  {
    code: 'vehicle-documents',
    label: 'Documents',
    route: null,
    actions: [
      { code: 'view', label: 'View, print and share' },
      { code: 'upload', label: 'Add documents' },
      { code: 'replace', label: 'Replace documents' },
      { code: 'delete', label: 'Delete documents' },
      { code: 'export', label: 'Download all (ZIP)' },
    ],
  },
  {
    code: 'vehicle-photos',
    label: 'Vehicle photos',
    route: null,
    actions: [
      { code: 'view', label: 'View' },
      { code: 'upload', label: 'Add photos' },
      { code: 'set-profile', label: 'Set profile photo' },
      { code: 'delete', label: 'Delete photos' },
    ],
  },
  {
    code: 'photo-bin',
    label: 'Photo Bin',
    route: null,
    actions: [
      { code: 'view', label: 'View' },
      { code: 'restore', label: 'Restore' },
      { code: 'delete-forever', label: 'Delete forever' },
    ],
  },
  {
    code: 'vehicle-expenses',
    label: 'Expenses',
    route: null,
    actions: [
      { code: 'view', label: 'View' },
      { code: 'create', label: 'Add' },
      { code: 'update', label: 'Edit' },
      { code: 'delete', label: 'Delete' },
    ],
  },
  {
    code: 'vehicle-comments',
    label: 'Comments',
    route: null,
    actions: [
      { code: 'view', label: 'View' },
      { code: 'create', label: 'Write comments' },
    ],
  },
];

const BIN_PAGE = (route: string): CatalogPageSpec => ({
  code: 'bin',
  label: 'Bin',
  route,
  actions: [
    { code: 'list', label: 'List' },
    { code: 'restore', label: 'Restore' },
    { code: 'delete-forever', label: 'Delete forever' },
  ],
});

const LEDGER_PAGE = (route: string): CatalogPageSpec => ({
  code: 'ledger',
  label: 'Ledger',
  route,
  actions: [
    { code: 'view', label: 'View' },
    { code: 'create', label: 'Add entries' },
    { code: 'reverse', label: 'Reverse entries' },
    { code: 'settle', label: 'Settle up' },
  ],
});

/** The same four actions on every list kept in Settings (tags, task statuses, documents, …). */
const SETTINGS_LIST_ACTIONS: readonly CatalogActionSpec[] = [
  { code: 'view', label: 'View' },
  { code: 'update', label: 'Edit' },
  { code: 'delete', label: 'Remove' },
  { code: 'create', label: 'Add' },
];

/**
 * One list kept on the Settings screen. Each had one "Manage …" action on the old `settings` page
 * (`fromAction`); roles that had it get the whole new page when it is first created.
 */
const SETTINGS_LIST_PAGE = (
  code: string,
  label: string,
  route: string,
  fromAction: string,
): CatalogPageSpec => ({
  code,
  label,
  route,
  actions: SETTINGS_LIST_ACTIONS,
  carryOver: { page: 'settings', action: fromAction },
});

const TEAM_ACTIONS: readonly CatalogActionSpec[] = [
  { code: 'view', label: 'View team and roles' },
  { code: 'add-member', label: 'Add team members' },
  { code: 'remove-member', label: 'Remove team members' },
  { code: 'manage-roles', label: 'Create and edit roles' },
  { code: 'assign-roles', label: 'Give roles and one-off permissions' },
];

export const ACCESS_CATALOG: Readonly<Record<AccessApp, readonly CatalogModuleSpec[]>> = {
  DEALER: [
    {
      code: 'overview',
      label: 'Overview',
      pages: [
        {
          code: 'dashboard',
          label: 'Dashboard',
          route: '/dealer/dashboard',
          actions: [{ code: 'view', label: 'View' }],
        },
      ],
    },
    {
      code: 'vehicles',
      label: 'Vehicles',
      pages: [
        {
          code: 'vehicles',
          label: 'Vehicle Processes',
          route: '/dealer/processes',
          actions: [
            ...CRUD,
            { code: 'change-status', label: 'Change status' },
            { code: 'manage-tags', label: 'Change tags' },
            ...VEHICLE_MONEY_FIELDS,
          ],
        },
        ...VEHICLE_SECTION_PAGES,
        {
          code: 'vehicle-history',
          label: 'Vehicle History',
          route: '/dealer/vehicle-history',
          actions: [{ code: 'view', label: 'View' }],
        },
        {
          code: 'export',
          label: 'Export',
          route: '/dealer/export',
          actions: [{ code: 'export', label: 'Export to Excel or PDF' }],
        },
        BIN_PAGE('/dealer/bin'),
      ],
    },
    {
      code: 'tasks',
      label: 'Tasks',
      pages: [
        {
          code: 'task-board',
          label: 'Task Board',
          route: '/dealer/board',
          actions: [
            { code: 'view', label: 'View own tasks' },
            { code: 'view-all', label: "View everyone's tasks" },
            { code: 'create', label: 'Create tasks' },
            { code: 'update', label: 'Edit and move tasks' },
            { code: 'delete', label: 'Delete tasks' },
            { code: 'comment', label: 'Write task comments' },
          ],
        },
      ],
    },
    {
      code: 'agents',
      label: 'Agents and RTO',
      pages: [
        {
          code: 'agents',
          label: 'Agents',
          route: '/dealer/agents',
          actions: [
            ...LIST_VIEW,
            { code: 'add', label: 'Add and invite agents' },
            { code: 'switch', label: 'Switch or settle agents' },
            { code: 'remove', label: 'Remove agents' },
          ],
        },
        {
          code: 'rto-work',
          label: 'RTO work on a vehicle',
          route: null,
          actions: [
            { code: 'view', label: 'View' },
            { code: 'assign', label: 'Assign to an agent' },
            { code: 'cancel', label: 'Cancel an assignment' },
            { code: 'edit-cost', label: 'Set agent cost' },
            { code: 'show-cost', label: 'Show agent cost', kind: 'FIELD' },
          ],
        },
      ],
    },
    {
      code: 'money',
      label: 'Money',
      pages: [
        {
          code: 'payments',
          label: 'Payments',
          route: '/dealer/payments',
          actions: [
            { code: 'view', label: 'View' },
            { code: 'record', label: 'Record payments' },
            { code: 'void', label: 'Void payments' },
            { code: 'edit-deal', label: 'Edit deal and sale terms' },
          ],
        },
        {
          code: 'banks',
          label: 'Banks',
          route: '/dealer/banks',
          actions: [
            ...CRUD,
            { code: 'settle', label: 'Record bank payments' },
            { code: 'void', label: 'Void bank payments' },
          ],
        },
        LEDGER_PAGE('/dealer/ledger'),
      ],
    },
    {
      code: 'settings',
      label: 'Settings',
      // The firm's own details are not here: only owners change them (`requireFirmOwner`).
      pages: [
        SETTINGS_LIST_PAGE('tags', 'Tags', '/dealer/settings', 'manage-tags'),
        SETTINGS_LIST_PAGE('task-statuses', 'Task Statuses', '/dealer/settings', 'manage-task-statuses'),
        SETTINGS_LIST_PAGE('job-templates', 'Job Templates', '/dealer/settings', 'manage-job-templates'),
        SETTINGS_LIST_PAGE('references', 'References', '/dealer/settings', 'manage-references'),
        SETTINGS_LIST_PAGE('wizard-documents', 'Wizard Documents', '/dealer/settings', 'manage-documents'),
        {
          code: 'team',
          label: 'Team and roles',
          route: '/dealer/roles',
          actions: TEAM_ACTIONS,
        },
      ],
    },
  ],
  AGENT: [
    {
      code: 'overview',
      label: 'Overview',
      pages: [
        {
          code: 'dashboard',
          label: 'Dashboard',
          route: '/agent/dashboard',
          actions: [{ code: 'view', label: 'View' }],
        },
      ],
    },
    {
      code: 'work',
      label: 'Work',
      pages: [
        {
          code: 'agent-board',
          label: 'Task Board',
          route: '/agent/board',
          actions: [
            { code: 'view', label: 'View' },
            { code: 'move', label: 'Move cards' },
          ],
        },
        {
          code: 'assignments',
          label: 'Assignments',
          route: '/agent/assignments',
          actions: [...LIST_VIEW, { code: 'change-status', label: 'Change status' }],
        },
        {
          code: 'rto-receipt',
          label: 'RTO receipt and RC book',
          route: null,
          actions: [
            { code: 'view', label: 'View' },
            { code: 'update', label: 'Upload receipt and tracking number' },
          ],
        },
      ],
    },
    {
      code: 'vehicles',
      label: 'Dealers and vehicles',
      pages: [
        {
          code: 'dealers',
          label: 'Dealers',
          route: '/agent/dealers',
          actions: [
            { code: 'list', label: 'List' },
            { code: 'create', label: 'Add dealers' },
            { code: 'update', label: 'Rename dealers' },
            { code: 'delete', label: 'Delete dealers' },
            { code: 'connect', label: 'Connect and disconnect' },
            { code: 'manage-tags', label: "Manage a dealer's tag list" },
          ],
        },
        {
          code: 'vehicles',
          label: 'Vehicles',
          route: '/agent/dealers/:dealerId/vehicles',
          actions: [
            ...CRUD,
            { code: 'change-status', label: 'Change status' },
            { code: 'manage-tags', label: 'Change tags' },
            ...VEHICLE_MONEY_FIELDS,
          ],
        },
        ...VEHICLE_SECTION_PAGES,
        {
          code: 'vehicle-tasks',
          label: 'Vehicle tasks',
          route: null,
          actions: [
            { code: 'view', label: 'View' },
            { code: 'create', label: 'Create' },
            { code: 'update', label: 'Edit' },
            { code: 'delete', label: 'Delete' },
          ],
        },
        BIN_PAGE('/agent/bin'),
      ],
    },
    {
      code: 'money',
      label: 'Money',
      pages: [LEDGER_PAGE('/agent/ledger')],
    },
    {
      code: 'settings',
      label: 'Settings',
      pages: [
        SETTINGS_LIST_PAGE('work-statuses', 'Work Statuses', '/agent/settings', 'manage-statuses'),
        SETTINGS_LIST_PAGE('wizard-documents', 'Wizard Documents', '/agent/settings', 'manage-documents'),
        {
          code: 'team',
          label: 'Staff and roles',
          route: '/agent/roles',
          actions: TEAM_ACTIONS,
        },
      ],
    },
  ],
};

const VIEW_VEHICLES: GrantSpec = {
  dashboard: ['view'],
  vehicles: ['list', 'view'],
  'vehicle-persons': ['view'],
  'vehicle-documents': ['view'],
  'vehicle-photos': ['view'],
  'vehicle-comments': ['view'],
  'vehicle-history': ['view'],
  'task-board': ['view', 'update'],
};

/** Every page and action of the agent app except the team page (money switches included, as agent staff had before). */
const AGENT_STAFF_GRANTS: GrantSpec = {
  dashboard: '*',
  'agent-board': '*',
  assignments: '*',
  'rto-receipt': '*',
  dealers: '*',
  vehicles: [
    'list',
    'view',
    'create',
    'update',
    'delete',
    'change-status',
    'manage-tags',
    'show-purchase-price',
    'show-sale-price',
    'show-profit',
  ],
  'vehicle-persons': '*',
  'vehicle-documents': '*',
  'vehicle-photos': '*',
  'photo-bin': '*',
  'vehicle-expenses': '*',
  'vehicle-comments': '*',
  'vehicle-tasks': '*',
  bin: '*',
  ledger: '*',
  'work-statuses': '*',
  'wizard-documents': '*',
};

export const BUILT_IN_ROLES: Readonly<Record<AccessApp, BuiltInRoleSpec>> = {
  DEALER: {
    systemKey: 'EMPLOYEE',
    name: 'Employee',
    description:
      'Built-in role for every employee who has no other role. Starts as view-only: vehicles, ' +
      'vehicle history and their own tasks. No money figures.',
    grants: VIEW_VEHICLES,
  },
  AGENT: {
    systemKey: 'STAFF',
    name: 'Staff',
    description:
      'Built-in role for every staff user who has no other role. Starts with the same access ' +
      'staff had before roles existed: everything except managing the team and roles.',
    grants: AGENT_STAFF_GRANTS,
  },
};

const MONEY_VIEW: GrantSpec = {
  payments: ['view'],
  banks: ['list', 'view'],
  vehicles: ['show-purchase-price', 'show-sale-price', 'show-profit'],
  'rto-work': ['show-cost'],
};

/**
 * What every employee could open before roles existed (given to each converted old role).
 */
export const LEGACY_BASE_GRANTS: GrantSpec = VIEW_VEHICLES;

/**
 * Old fixed capability key → the grants it becomes when an old dealer role is converted.
 */
export const LEGACY_CAPABILITY_GRANTS: Readonly<Record<string, GrantSpec>> = {
  'processes.view': {
    vehicles: ['list', 'view'],
    'vehicle-persons': ['view'],
    'vehicle-documents': ['view', 'export'],
    'vehicle-photos': ['view'],
    'photo-bin': ['view'],
    'vehicle-expenses': ['view'],
    'vehicle-comments': ['view'],
  },
  'processes.manage': {
    vehicles: ['list', 'view', 'create', 'update', 'delete', 'change-status', 'manage-tags'],
    'vehicle-persons': '*',
    'vehicle-documents': '*',
    'vehicle-photos': '*',
    'photo-bin': '*',
    'vehicle-expenses': '*',
    'vehicle-comments': '*',
    bin: '*',
    export: '*',
  },
  'tasks.viewAll': { 'task-board': ['view', 'view-all'] },
  'tasks.manage': { 'task-board': ['view', 'create', 'update', 'delete', 'comment'] },
  'taskStatuses.manage': { 'task-statuses': '*' },
  'jobTemplates.manage': { 'job-templates': '*' },
  'references.manage': { references: '*' },
  'documents.manage': { 'wizard-documents': '*' },
  'employees.manage': { team: ['view', 'add-member', 'remove-member'] },
  'roles.manage': { team: '*' },
  'agents.manage': { agents: '*', 'rto-work': ['view', 'assign', 'cancel', 'edit-cost'] },
  'ledger.view': { ledger: ['view'] },
  'payments.view': MONEY_VIEW,
  'payments.manage': {
    ...MONEY_VIEW,
    payments: '*',
    banks: '*',
  },
};

const pageIndex = new Map<string, CatalogPageSpec>();
for (const app of Object.keys(ACCESS_CATALOG) as AccessApp[]) {
  for (const module of ACCESS_CATALOG[app]) {
    for (const page of module.pages) {
      const key = `${app}:${page.code}`;
      if (pageIndex.has(key)) throw new Error(`Access catalog: duplicate page code ${key}`);
      const codes = new Set<string>();
      for (const action of page.actions) {
        if (codes.has(action.code)) {
          throw new Error(`Access catalog: duplicate action ${key}.${action.code}`);
        }
        codes.add(action.code);
      }
      pageIndex.set(key, page);
    }
  }
}

/**
 * Finds a page of the code catalog.
 *
 * @param app - DEALER or AGENT.
 * @param pageCode - Page code.
 */
export function findCatalogPageSpec(app: AccessApp, pageCode: string): CatalogPageSpec | undefined {
  return pageIndex.get(`${app}:${pageCode}`);
}

/**
 * Whether the code catalog of an app has this page and action.
 *
 * @param app - DEALER or AGENT.
 * @param pageCode - Page code.
 * @param actionCode - Action code.
 */
export function catalogHas(app: AccessApp, pageCode: string, actionCode: string): boolean {
  return Boolean(findCatalogPageSpec(app, pageCode)?.actions.some((a) => a.code === actionCode));
}

/**
 * Throws at start-up when a grant spec names a page or action the catalog does not have (catches
 * typos in built-in roles and legacy mappings).
 */
function assertGrantSpec(app: AccessApp, spec: GrantSpec, where: string): void {
  for (const [pageCode, actions] of Object.entries(spec)) {
    const page = findCatalogPageSpec(app, pageCode);
    if (!page) throw new Error(`Access catalog: ${where} names unknown page ${app}:${pageCode}`);
    if (actions === '*') continue;
    for (const code of actions) {
      if (!page.actions.some((a) => a.code === code)) {
        throw new Error(`Access catalog: ${where} names unknown action ${app}:${pageCode}.${code}`);
      }
    }
  }
}

for (const app of Object.keys(BUILT_IN_ROLES) as AccessApp[]) {
  assertGrantSpec(app, BUILT_IN_ROLES[app].grants, `built-in role ${BUILT_IN_ROLES[app].name}`);
}
assertGrantSpec('DEALER', LEGACY_BASE_GRANTS, 'legacy base grants');
for (const [cap, spec] of Object.entries(LEGACY_CAPABILITY_GRANTS)) {
  assertGrantSpec('DEALER', spec, `legacy capability ${cap}`);
}
