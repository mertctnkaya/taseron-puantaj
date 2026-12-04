import type { DemoDatabase } from '@/lib/demoStore';
import type { CorridorTemplate, MasterStop } from '@/types/database';

export function createEmptyDb(): DemoDatabase {
  return {
    users: [],
    factories: [],
    hrOrgs: [],
    links: [],
    stops: [],
    corridors: [],
    workers: [],
    supportedStopSlugsByWorkspace: {},
    shuttleRoutes: [],
    routeTemplates: [],
    shiftTemplates: [],
    shiftTrips: [],
    memberships: [],
    shifts: [],
    attendance: [],
    absences: [],
    announcements: [],
    stopRequests: [],
    documents: [],
    paymentBatches: [],
  };
}

export function trimTime(value: string | null | undefined): string {
  if (!value) return '';
  return value.length >= 5 ? value.slice(0, 5) : value;
}

export function trimTimeNullable(value: string | null | undefined): string | null {
  if (!value) return null;
  return trimTime(value);
}

export interface DbCorridorTemplateRow {
  id: string;
  slug: string;
  name: string;
  sample_plate: string | null;
  time_window: string | null;
}

export interface DbCorridorTemplateStopRow {
  id: string;
  corridor_id: string;
  master_stop_id: string | null;
  stop_order: number;
  label: string;
  pickup_time: string | null;
}

export function mapCorridors(
  templates: DbCorridorTemplateRow[],
  templateStops: DbCorridorTemplateStopRow[],
  stopById: Map<string, MasterStop>,
): CorridorTemplate[] {
  return templates.map((tpl) => ({
    slug: tpl.slug,
    name: tpl.name,
    sample_plate: tpl.sample_plate,
    time_window: tpl.time_window,
    stops: templateStops
      .filter((ts) => ts.corridor_id === tpl.id)
      .sort((a, b) => a.stop_order - b.stop_order)
      .map((ts) => ({
        stop_order: ts.stop_order,
        label: ts.label,
        pickup_time: trimTimeNullable(ts.pickup_time),
        matched_slug: ts.master_stop_id ? stopById.get(ts.master_stop_id)?.slug || null : null,
      })),
  }));
}
