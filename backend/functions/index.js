import './src/lib/init.js';
import { onRequest } from 'firebase-functions/v2/https';

export const healthCheck = onRequest(
  {
    region: 'asia-south1',
    cors: false,
    minInstances: 0,
    maxInstances: 2,
    timeoutSeconds: 10,
  },
  (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.set('Allow', 'GET, HEAD');
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }
    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      service: 'athelitpro-functions',
      region: 'asia-south1',
      timestamp: new Date().toISOString(),
    });
  }
);

// Auth & Customer Portal Claim
export { claimCustomerAccess } from './src/auth/index.js';

// Orders Lifecycle & Projections
export {
  previewNextNumbers,
  createOrder,
  updateOrder,
  moveOrderStage,
  deleteOrder,
  markOrderDispatched,
  rebuildCustomerProjections,
} from './src/orders/index.js';

// Cutting Queue & Table Progress
export {
  assignCuttingTable,
  reassignCuttingTable,
  startCutting,
  pauseCutting,
  resumeCutting,
  completeCutting,
} from './src/cutting/index.js';

// Cutting Tables Administration
export {
  addCuttingTable,
  renameCuttingTable,
  toggleCuttingTableActive,
  setCuttingTableStatus,
} from './src/cuttingTables/index.js';

// Workflow Stages Administration
export {
  addWorkflowStage,
  renameWorkflowStage,
  moveWorkflowStageOrder,
  deleteWorkflowStage,
  resetWorkflowStages,
} from './src/stages/index.js';

// Customers Directory
export {
  addCustomer,
  updateCustomer,
  unlinkCustomerLogin,
} from './src/customers/index.js';

// Staff Accounts
export {
  createStaffAccount,
  updateStaffAccount,
  resendStaffPasswordSetupEmail,
  updateOwnProfile,
} from './src/staff/index.js';

// Factory Settings & Garment Sizes
export {
  updateFactorySettings,
  updateGarmentSizes,
  updateStaffDepartments,
  updateDepartmentTemplate,
} from './src/settings/index.js';

// Customer Portal Messages
export {
  sendCustomerMessage,
  markMessageReviewed,
} from './src/messages/index.js';

// Scheduled Storage Orphan Cleanup — intentionally excluded from initial deployment
// (deferred until explicitly approved to avoid Cloud Scheduler / automated deletion).
// export { cleanupOrphanedStorageFiles } from './src/maintenance/index.js';
