import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_DEPARTMENT_TEMPLATES as SHARED_TEMPLATES,
  EVENT_MAX_TEAMS as SHARED_EVENT_MAX_TEAMS,
  ORDER_KINDS as SHARED_ORDER_KINDS,
  ROLE_PRESETS,
  STAFF_DEPARTMENTS as SHARED_DEPARTMENTS,
  STAFF_MODULES,
  STAFF_PERMISSIONS,
} from '../../../shared/constants.js';
import {
  DEFAULT_DEPARTMENT_TEMPLATES as BACKEND_TEMPLATES,
  EVENT_MAX_TEAMS as BACKEND_EVENT_MAX_TEAMS,
  ORDER_KINDS as BACKEND_ORDER_KINDS,
  STAFF_DEPARTMENTS as BACKEND_DEPARTMENTS,
  STAFF_MODULE_IDS,
  STAFF_PERMISSION_IDS,
} from '../../functions/src/lib/constants.js';
import {
  actorCanApproveStage,
  assertCanApproveStage,
  canEditBookingMeta,
  canReverseAnyStage,
  canSkipStages,
  canUpdateStageStatus,
} from '../../functions/src/lib/auth.js';
import {
  appendStageCompletion,
  truncateStageHistoryOnReverse,
} from '../../functions/src/lib/stages.js';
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
    assert.deepEqual(SHARED_ORDER_KINDS, BACKEND_ORDER_KINDS);
    assert.equal(SHARED_EVENT_MAX_TEAMS, BACKEND_EVENT_MAX_TEAMS);
    assert.ok(STAFF_MODULE_IDS.includes('events'));
    assert.ok(STAFF_PERMISSION_IDS.includes('production.reverse_any'));
  });

  it('enforces Option B Redo presets: Admin & Order Taker reverse any stage, Designer only own stages, others forward-only', () => {
    const orderTaker = ROLE_PRESETS.find((p) => p.id === 'order_taker');
    assert.ok(orderTaker, 'Order Taker preset must exist');
    assert.ok(orderTaker.permissions.includes('production.reverse'));
    assert.ok(orderTaker.permissions.includes('production.reverse_any'));
    assert.ok(orderTaker.modules.includes('events'));

    const designer = ROLE_PRESETS.find((p) => p.id === 'designer');
    assert.ok(designer.permissions.includes('production.reverse'));
    assert.ok(!designer.permissions.includes('production.reverse_any'));
    assert.ok(designer.modules.includes('events'));

    const prodLead = ROLE_PRESETS.find((p) => p.id === 'production_lead');
    assert.ok(!prodLead.permissions.includes('production.reverse'));
    assert.ok(!prodLead.permissions.includes('production.reverse_any'));

    const cuttingMaster = ROLE_PRESETS.find((p) => p.id === 'cutting_master');
    assert.ok(!cuttingMaster.permissions.includes('production.reverse'));
    assert.ok(!cuttingMaster.permissions.includes('production.reverse_any'));

    assert.ok(!SHARED_TEMPLATES.Production.permissions.includes('production.reverse'));
    assert.ok(!SHARED_TEMPLATES.Management.permissions.includes('production.reverse'));
    assert.ok(SHARED_TEMPLATES.Order.permissions.includes('production.reverse_any'));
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
    assert.equal(canReverseAnyStage(adminActor), true);
    assert.equal(canSkipStages(adminActor), true);
    assert.equal(canUpdateStageStatus(adminActor), true);

    const orderTakerActor = {
      ...designerActor,
      department: 'Order',
      approvedStageIds: ['stg-order-paper'],
      permissions: ['production.view', 'production.reverse', 'production.reverse_any'],
    };
    assert.equal(canReverseAnyStage(orderTakerActor), true);
    assert.equal(canReverseAnyStage(designerActor), false);
  });

  it('truncates stageHistory entries at or after the reopened stage on redo/reverse', () => {
    const stages = [
      { id: 'stg-order-paper', orderIndex: 0 },
      { id: 'stg-cutting', orderIndex: 1 },
      { id: 'stg-designing', orderIndex: 2 },
      { id: 'stg-export', orderIndex: 3 },
      { id: 'stg-printing', orderIndex: 4 },
    ];
    const history = [
      { stageId: 'stg-order-paper', stageName: 'Order Paper' },
      { stageId: 'stg-cutting', stageName: 'Cutting' },
      { stageId: 'stg-designing', stageName: 'Designing' },
      { stageId: 'stg-export', stageName: 'Export' },
    ];
    const trimmed = truncateStageHistoryOnReverse(history, stages, 2);
    assert.deepEqual(
      trimmed.map((h) => h.stageId),
      ['stg-order-paper', 'stg-cutting']
    );
    assert.deepEqual(truncateStageHistoryOnReverse(history, stages, 0), []);
  });

  it('projects event metadata on customerOrders ONLY for event orders', () => {
    const standardProj = buildCustomerOrderProjection(
      {
        id: 'ORD-STD-1',
        customerId: 'cust-1',
        customerName: 'Apex Club',
        title: 'Standard Kits',
        productType: 'T-shirt',
        dueDate: '2027-01-10',
        stageId: 'stg-cutting',
        totalQty: 50,
      },
      'active',
      null
    );
    assert.equal('orderKind' in standardProj, false);
    assert.equal('teamCount' in standardProj, false);
    assert.equal('teamNames' in standardProj, false);

    const eventProj = buildCustomerOrderProjection(
      {
        id: 'EVT-1',
        orderKind: 'event',
        customerId: 'cust-1',
        customerName: 'Cricket Board',
        title: 'Cup 2027',
        productType: 'T-shirt',
        dueDate: '2027-01-15',
        stageId: 'stg-designing',
        totalQty: 120,
        teamCount: 2,
        teams: [
          { id: 'team-1', name: 'Mumbai Strikers', totalQty: 60 },
          { id: 'team-2', name: 'Pune Warriors', totalQty: 60 },
        ],
      },
      'active',
      null
    );
    assert.equal(eventProj.orderKind, 'event');
    assert.equal(eventProj.teamCount, 2);
    assert.deepEqual(eventProj.teamNames, ['Mumbai Strikers', 'Pune Warriors']);
    assert.equal('teams' in eventProj, false);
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
