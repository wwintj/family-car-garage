import type { EnergyRecordType } from "@/lib/energy-record-types";
import { isEnergyTypeCompatibleWithPowertrain } from "@/lib/energy-record-policy";
import type { ServiceRecordType } from "@/lib/service-record-types";
import type { VehiclePowertrain, VehicleStatus } from "@/lib/vehicle-types";

/**
 * "Quick add" is only a navigation shortcut: it opens the existing create
 * dialogs on the existing vehicle pages. All writes still go through the
 * original API routes, validation, authorization and audit.
 */
export const QUICK_ADD_PARAM = "new";

export type QuickAddVehicle = {
  id: string;
  name: string;
  powertrain: VehiclePowertrain;
};

export const OBSERVATION_QUICK_ADD_VALUE = "OBSERVATION";

export type QuickAddAction =
  | { kind: "energy"; type: EnergyRecordType; label: string; href: string }
  | { kind: "service"; type: ServiceRecordType; label: string; href: string }
  | {
      kind: "observation";
      type: typeof OBSERVATION_QUICK_ADD_VALUE;
      label: string;
      href: string;
    };

const ENERGY_TYPES: readonly EnergyRecordType[] = ["FUEL", "CHARGING"];
const SERVICE_TYPES: readonly ServiceRecordType[] = ["MAINTENANCE", "REPAIR"];

const ENERGY_ACTION_LABELS: Record<EnergyRecordType, string> = {
  FUEL: "加油",
  CHARGING: "充电",
};

const SERVICE_ACTION_LABELS: Record<ServiceRecordType, string> = {
  MAINTENANCE: "保养",
  REPAIR: "维修",
};

export function getQuickAddActions(vehicle: QuickAddVehicle): QuickAddAction[] {
  const vehicleBase = `/dashboard/vehicles/${encodeURIComponent(vehicle.id)}`;
  const energyActions = ENERGY_TYPES.filter((type) =>
    isEnergyTypeCompatibleWithPowertrain(vehicle.powertrain, type),
  ).map((type): QuickAddAction => ({
    kind: "energy",
    type,
    label: ENERGY_ACTION_LABELS[type],
    href: `${vehicleBase}/energy?${QUICK_ADD_PARAM}=${type}`,
  }));
  const serviceActions = SERVICE_TYPES.map((type): QuickAddAction => ({
    kind: "service",
    type,
    label: SERVICE_ACTION_LABELS[type],
    href: `${vehicleBase}/service?${QUICK_ADD_PARAM}=${type}`,
  }));

  const observationAction: QuickAddAction = {
    kind: "observation",
    type: OBSERVATION_QUICK_ADD_VALUE,
    label: "记里程",
    href: `${vehicleBase}/odometer?${QUICK_ADD_PARAM}=${OBSERVATION_QUICK_ADD_VALUE}`,
  };

  return [...energyActions, ...serviceActions, observationAction];
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Returns the energy type to open, or null when the request is not allowed. */
export function resolveEnergyQuickAdd(
  value: string | string[] | undefined,
  vehicle: { powertrain: VehiclePowertrain; status: VehicleStatus },
): EnergyRecordType | null {
  const candidate = firstValue(value);

  if (
    vehicle.status !== "ACTIVE" ||
    !(ENERGY_TYPES as readonly string[]).includes(candidate ?? "")
  ) {
    return null;
  }

  const type = candidate as EnergyRecordType;

  return isEnergyTypeCompatibleWithPowertrain(vehicle.powertrain, type)
    ? type
    : null;
}

/** Returns the service type to open, or null when the request is not allowed. */
export function resolveServiceQuickAdd(
  value: string | string[] | undefined,
  vehicle: { status: VehicleStatus },
): ServiceRecordType | null {
  const candidate = firstValue(value);

  if (
    vehicle.status !== "ACTIVE" ||
    !(SERVICE_TYPES as readonly string[]).includes(candidate ?? "")
  ) {
    return null;
  }

  return candidate as ServiceRecordType;
}

/** Whether to open the "record reading" dialog on the odometer page. */
export function resolveObservationQuickAdd(
  value: string | string[] | undefined,
  vehicle: { status: VehicleStatus },
): boolean {
  return (
    vehicle.status === "ACTIVE" &&
    firstValue(value) === OBSERVATION_QUICK_ADD_VALUE
  );
}
