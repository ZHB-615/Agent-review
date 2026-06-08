import { Direction } from '../types'
import type { OfficeMapDefinition } from './officeMapRuntime'
import hospitalOfficeV2Mask from './hospitalOfficeV2Mask.json'

export const hospitalOfficeV2Map: OfficeMapDefinition = {
  id: 'hospital-office-v2-map',
  imageSize: { width: 3840, height: 2160 },
  agentSafeRadiusPx: 55,
  walkablePolygons: hospitalOfficeV2Mask.walkablePolygons,
  collisionPolygons: hospitalOfficeV2Mask.collisionPolygons,
  waypoints: [
    { id: 'entrance', x: 1920, y: 1860, label: '入口大厅' },
    { id: 'center', x: 1920, y: 1341, label: '中央大厅' },
    { id: 'registration-front', x: 1532, y: 1250, label: '登记台前走廊' },
    { id: 'triage-front', x: 2416, y: 1320, label: '分诊台前走廊' },
    { id: 'left-hall', x: 950, y: 1190, label: '左侧主通道' },
    { id: 'right-hall', x: 3006, y: 1184, label: '右侧主通道' },
    { id: 'top-hall-left', x: 930, y: 900, label: '左上走廊' },
    { id: 'top-hall-mid', x: 1900, y: 900, label: '上方走廊' },
    { id: 'top-hall-right', x: 2868, y: 900, label: '右上走廊' },

    { id: 'general-door-outside', x: 760, y: 900, label: 'General door-outside' },
    { id: 'general-door-inside', x: 706, y: 876, label: 'General door-inside' },
    { id: 'pharmacy-door-outside', x: 858, y: 1042, label: 'Pharmacy door-outside' },
    { id: 'pharmacy-door-inside', x: 650, y: 1030, label: 'Pharmacy door-inside' },
    { id: 'treatment-door-outside', x: 1749, y: 908, label: 'Treatment door-outside' },
    { id: 'treatment-door-inside', x: 1759, y: 888, label: 'Treatment door-inside' },
    { id: 'imaging-door-outside', x: 2490, y: 972, label: 'Imaging door-outside' },
    { id: 'imaging-door-inside', x: 2648, y: 780, label: 'Imaging door-inside' },
    { id: 'lab-door-outside', x: 3192, y: 1032, label: 'Laboratory door-outside' },
    { id: 'lab-door-inside', x: 3270, y: 576, label: 'Laboratory door-inside' },

    { id: 'meeting-door-outside', x: 888, y: 1518, label: 'Case discussion door-outside' },
    { id: 'meeting-door-inside', x: 700, y: 1512, label: 'Case discussion door-inside' },
    { id: 'monitoring-door-outside', x: 2884, y: 1432, label: 'Monitoring door-outside' },
    { id: 'monitoring-door-inside', x: 3096, y: 1184, label: 'Monitoring door-inside' },
    { id: 'waiting-door-outside', x: 2920, y: 1540, label: 'Waiting door-outside' },
    { id: 'waiting-door-inside', x: 3076, y: 1657, label: 'Waiting door-inside' },
  ],
  edges: [
    { from: 'entrance', to: 'center' },
    { from: 'center', to: 'registration-front' },
    { from: 'center', to: 'triage-front' },
    { from: 'registration-front', to: 'left-hall' },
    { from: 'triage-front', to: 'right-hall' },
    { from: 'left-hall', to: 'top-hall-left' },
    { from: 'registration-front', to: 'top-hall-mid' },
    { from: 'triage-front', to: 'top-hall-mid' },
    { from: 'right-hall', to: 'top-hall-right' },

    { from: 'top-hall-left', to: 'general-door-outside' },
    { from: 'general-door-outside', to: 'general-door-inside' },
    { from: 'left-hall', to: 'pharmacy-door-outside' },
    { from: 'pharmacy-door-outside', to: 'pharmacy-door-inside' },
    { from: 'top-hall-mid', to: 'treatment-door-outside' },
    { from: 'treatment-door-outside', to: 'treatment-door-inside' },
    { from: 'top-hall-mid', to: 'imaging-door-outside' },
    { from: 'imaging-door-outside', to: 'imaging-door-inside' },
    { from: 'top-hall-right', to: 'lab-door-outside' },
    { from: 'lab-door-outside', to: 'lab-door-inside' },

    { from: 'left-hall', to: 'meeting-door-outside' },
    { from: 'meeting-door-outside', to: 'meeting-door-inside' },
    { from: 'right-hall', to: 'monitoring-door-outside' },
    { from: 'monitoring-door-outside', to: 'monitoring-door-inside' },
    { from: 'right-hall', to: 'waiting-door-outside' },
    { from: 'waiting-door-outside', to: 'waiting-door-inside' },
  ],
  roleDocks: {
    main: { id: 'dock-main', x: 585, y: 570, waypointId: 'general-door-inside', facingDir: Direction.UP, label: 'General Consultation', visualMode: 'desk' },
    coordinator: { id: 'dock-coordinator', x: 548, y: 1496, waypointId: 'meeting-door-inside', facingDir: Direction.UP, label: 'Case Discussion', visualMode: 'standing' },
    researcher: { id: 'dock-researcher', x: 1600, y: 540, waypointId: 'treatment-door-inside', facingDir: Direction.UP, label: 'Treatment / Procedure Room', visualMode: 'standing' },
    builder: { id: 'dock-builder', x: 2320, y: 562, waypointId: 'imaging-door-inside', facingDir: Direction.UP, label: 'Imaging Department', visualMode: 'desk' },
    tester: { id: 'dock-tester', x: 2163, y: 562, waypointId: 'imaging-door-inside', facingDir: Direction.UP, label: 'Imaging Review', visualMode: 'desk' },
    writer: { id: 'dock-writer', x: 870, y: 1042, waypointId: 'pharmacy-door-inside', facingDir: Direction.UP, label: 'Pharmacy Records', visualMode: 'desk' },
    gateway_sre: { id: 'dock-sre', x: 3099, y: 1118, waypointId: 'monitoring-door-inside', facingDir: Direction.UP, label: 'Equipment Ops', visualMode: 'desk' },
    frontdesk: { id: 'dock-frontdesk', x: 1406, y: 1160, waypointId: 'registration-front', facingDir: Direction.DOWN, label: 'Registration Desk', visualMode: 'desk' },
    fallback: { id: 'dock-assistant', x: 2440, y: 1103, waypointId: 'triage-front', facingDir: Direction.UP, label: 'Triage Nurse Station', visualMode: 'desk' },
  },
  semanticDocks: {
    main: [
      { id: 'semantic-main-consultation', x: 585, y: 570, waypointId: 'general-door-inside', facingDir: Direction.UP, label: 'General Consultation workstation', visualMode: 'desk' },
    ],
    coordinator: [
      { id: 'semantic-coordinator-case-discussion', x: 548, y: 1496, waypointId: 'meeting-door-inside', facingDir: Direction.UP, label: 'Case discussion table', visualMode: 'standing' },
    ],
    researcher: [
      { id: 'semantic-researcher-treatment-bed', x: 1600, y: 540, waypointId: 'treatment-door-inside', facingDir: Direction.UP, label: 'Treatment bed review point', visualMode: 'standing' },
      { id: 'semantic-researcher-treatment-equipment', x: 1880, y: 720, waypointId: 'treatment-door-inside', facingDir: Direction.LEFT, label: 'Treatment equipment check point', visualMode: 'standing' },
    ],
    builder: [
      { id: 'semantic-builder-imaging-console', x: 2320, y: 562, waypointId: 'imaging-door-inside', facingDir: Direction.UP, label: 'Imaging engineering console', visualMode: 'desk' },
      { id: 'semantic-builder-imaging-review', x: 2163, y: 562, waypointId: 'imaging-door-inside', facingDir: Direction.UP, label: 'Imaging procedure build point', visualMode: 'desk' },
    ],
    tester: [
      { id: 'semantic-tester-imaging', x: 2163, y: 562, waypointId: 'imaging-door-inside', facingDir: Direction.UP, label: 'Imaging review station', visualMode: 'desk' },
      { id: 'semantic-tester-equipment', x: 3099, y: 1118, waypointId: 'monitoring-door-inside', facingDir: Direction.UP, label: 'Monitor validation station', visualMode: 'desk' },
    ],
    writer: [
      { id: 'semantic-writer-pharmacy-records', x: 870, y: 1042, waypointId: 'pharmacy-door-inside', facingDir: Direction.UP, label: 'Pharmacy records counter', visualMode: 'desk' },
    ],
    gateway_sre: [
      { id: 'semantic-sre-monitoring', x: 3099, y: 1118, waypointId: 'monitoring-door-inside', facingDir: Direction.UP, label: 'Equipment operations rack', visualMode: 'desk' },
    ],
    frontdesk: [
      { id: 'semantic-frontdesk-registration', x: 1406, y: 1160, waypointId: 'registration-front', facingDir: Direction.DOWN, label: 'Registration reception point', visualMode: 'desk' },
    ],
    fallback: [
      { id: 'semantic-fallback-triage', x: 2440, y: 1103, waypointId: 'triage-front', facingDir: Direction.UP, label: 'Triage nurse station', visualMode: 'desk' },
      { id: 'semantic-fallback-center', x: 1920, y: 1341, waypointId: 'center', facingDir: Direction.UP, label: 'Central hall', visualMode: 'standing' },
    ],
  },
  customDocks: [
    { id: 'custom-triage-desk', x: 2440, y: 1103, waypointId: 'triage-front', facingDir: Direction.UP, label: 'Custom assistant triage desk', visualMode: 'desk' },
    { id: 'custom-case-discussion', x: 548, y: 1496, waypointId: 'meeting-door-inside', facingDir: Direction.UP, label: 'Custom assistant case discussion', visualMode: 'standing' },
    { id: 'custom-pharmacy-records', x: 870, y: 1042, waypointId: 'pharmacy-door-inside', facingDir: Direction.UP, label: 'Custom assistant pharmacy records', visualMode: 'desk' },
    { id: 'custom-imaging-review', x: 2163, y: 562, waypointId: 'imaging-door-inside', facingDir: Direction.UP, label: 'Custom assistant imaging review', visualMode: 'desk' },
    { id: 'custom-treatment-review', x: 1600, y: 540, waypointId: 'treatment-door-inside', facingDir: Direction.UP, label: 'Custom assistant treatment review', visualMode: 'standing' },
  ],
  occluders: hospitalOfficeV2Mask.occluders,
  hospitalWorkflowRoutes: hospitalOfficeV2Mask.hospitalWorkflowRoutes,
  hospitalWorkflowPatrolStops: hospitalOfficeV2Mask.hospitalWorkflowPatrolStops,
}
