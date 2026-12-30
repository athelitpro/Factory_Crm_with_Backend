import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_DEPARTMENT_TEMPLATES as SHARED_TEMPLATES,
  ROLE_PRESETS,
  STAFF_DEPARTMENTS as SHARED_DEPARTMENTS,
  STAFF_MODULES,
  STAFF_PERMISSIONS,
} from '../../../shared/constants.js';
import {
  DEFAULT_DEPARTMENT_TEMPLATES as BACKEND_TEMPLATES,
  STAFF_DEPARTMENTS as BACKEND_DEPARTMENTS,
  STAFF_MODULE_IDS,
  STAFF_PERMISSION_IDS,
} from '../../functions/src/lib/constants.js';
import {
  actorCanApproveStage,
  assertCanApproveStage,
  canEditBookingMeta,
  canSkipStages,
  canUpdateStageStatus,
} from '../../functions/src/lib/auth.js';
import { appendStageCompletion } from '../../functions/src/lib/stages.js';
import { buildCustomerOrderProjection } from '../../functions/src/lib/projection.js';

describe('Department list & shared/backend constant parity', () => {
  it('defines the exact 8 final departments in both shared and backend constants', () => {
    const expected = [
      'Cutting',
      'Billing',
      'Order',
      'Designing',
      'Production',
      'Management',
      'Accounts',
      'HRS',
    ];
    assert.deepEqual(SHARED_DEPARTMENTS, expected);
    assert.deepEqual(BACKEND_DEPARTMENTS, expected);
  });

  it('keeps module IDs, permission IDs, and department templates aligned', () => {
    assert.deepEqual(
      STAFF_MODULES.map((m) => m.id),
      STAFF_MODULE_IDS
    );
    assert.deepEqual(
      STAFF_PERMISSIONS.map((p) => p.id),
      STAFF_PERMISSION_IDS
    );
    assert.deepEqual(SHARED_TEMPLATES, BACKEND_TEMPLATES);
  });

  it('configures Designer preset to view all, upload images, and move Designing/Export/Printing forward & backward', () => {
    const designer = ROLE_PRESETS.find((p) => p.id === 'designer');
    assert.ok(designer, 'Designer preset must exist');
    assert.equal(designer.department, 'Designing');
    assert.equal(designer.approvalScopeMode, 'assigned_stages');
    assert.deepEqual(designer.approvedStageIds, [
      'stg-designing',
      'stg-export',
      'stg-printing',
    ]);
    assert.ok(designer.permissions.includes('orders.view'));
    assert.ok(designer.permissions.includes('orders.media_upload'));
    assert.ok(designer.permissions.includes('production.advance'));
    assert.ok(designer.permissions.includes('production.reverse'));
    assert.ok(designer.permissions.includes('production.stage_status'));
    assert.ok(!designer.permissions.includes('orders.edit'));
    assert.ok(!designer.permissions.includes('orders.create'));
    assert.ok(!designer.permissions.includes('dispatch.complete'));
    assert.ok(!designer.permissions.includes('cutting.complete'));
    assert.ok(!designer.permissions.includes('production.skip_stages'));
  });
});

describe('Stage approval authority & granular helpers', () => {
  const designerActor = {
    staffId: 'stf-des-1',
    isAdmin: false,
    authRole: 'staff',
    name: 'Asha Designer',
    department: 'Designing',
    approvalScopeMode: 'assigned_stages',
    approvedStageIds: ['stg-designing', 'stg-export', 'stg-printing'],
    permissions: [
      'orders.view',
      'orders.media_upload',
      'production.view',
      'production.stage_status',
      'production.advance',
      'production.reverse',
    ],
  };

  const adminActor = {
    staffId: 'stf-adm-1',
    isAdmin: true,
    authRole: 'admin',
    name: 'Bhavya',
    department: 'Management',
    approvalScopeMode: 'all',
    approvedStageIds: [],
    permissions: [...STAFF_PERMISSION_IDS],
  };

  it('allows Designer on Designing, Export, Printing only', () => {
    assert.equal(actorCanApproveStage(designerActor, 'stg-designing'), true);
    assert.equal(actorCanApproveStage(designerActor, 'stg-export'), true);
    assert.equal(actorCanApproveStage(designerActor, 'stg-printing'), true);
    assert.doesNotThrow(() => assertCanApproveStage(designerActor, 'stg-printing', 'Printing'));

    for (const blocked of ['stg-order-paper', 'stg-cutting', 'stg-fuzing', 'stg-despatch']) {
      assert.equal(actorCanApproveStage(designerActor, blocked), false);
      assert.throws(() => assertCanApproveStage(designerActor, blocked, blocked), {
        code: 'permission-denied',
      });
    }
  });

  it('allows Admin on every stage and every granular override check', () => {
    for (const stg of ['stg-order-paper', 'stg-cutting', 'stg-designing', 'stg-fuzing', 'stg-despatch']) {
      assert.equal(actorCanApproveStage(adminActor, stg), true);
      assert.doesNotThrow(() => assertCanApproveStage(adminActor, stg, stg));
    }
    assert.equal(canEditBookingMeta(adminActor), true);
    assert.equal(canSkipStages(adminActor), true);
    assert.equal(canUpdateStageStatus(adminActor), true);
  });

  it('separates booking meta, stage skipping, and stage status permissions for staff', () => {
    assert.equal(canEditBookingMeta(designerActor), false);
    assert.equal(canSkipStages(designerActor), false);
    assert.equal(canUpdateStageStatus(designerActor), true);

    const legacyOverrideActor = {
      ...designerActor,
      permissions: ['production.override'],
    };
    assert.equal(canEditBookingMeta(legacyOverrideActor), true);
    assert.equal(canSkipStages(legacyOverrideActor), true);
  });

  it('records approver metadata in stageHistory while stripping it from customerOrders projection', () => {
    const history = appendStageCompletion(
      [],
      { id: 'stg-designing', name: 'Designing' },
      '2026-12-30T06:00:00.000Z',
      designerActor
    );
    assert.equal(history.length, 1);
    assert.equal(history[0].approvedByStaffId, 'stf-des-1');
    assert.equal(history[0].approvedByName, 'Asha Designer');
    assert.equal(history[0].approvedByDepartment, 'Designing');

    const projection = buildCustomerOrderProjection(
      {
        id: 'ORD-3001',
        orderNumber: 'ORD-3001',
        customerId: 'cust-1',
        customerName: 'Apex Club',
        title: 'Jerseys',
        productType: 'T-shirt',
        productTypes: ['T-shirt'],
        dueDate: '2027-01-10',
        createdAt: '2026-12-30',
        updatedAt: '2026-12-30T06:00:00.000Z',
        stageId: 'stg-export',
        totalQty: 100,
        items: [],
        customerNote: 'Moved to Export',
        stageHistory: history,
      },
      'active',
      null
    );
    assert.deepEqual(projection.stageHistory, [
      {
        stageId: 'stg-designing',
        stageName: 'Designing',
        completedAt: '2026-12-30T06:00:00.000Z',
      },
    ]);
    assert.equal('approvedByName' in projection.stageHistory[0], false);
    assert.equal('approvedByStaffId' in projection.stageHistory[0], false);
  });
});
