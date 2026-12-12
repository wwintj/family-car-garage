/** Enum values, labels and plain DTOs of the parts inventory (M7). */

export const PART_CATEGORIES = [
  "PART",
  "CONSUMABLE",
  "FLUID",
  "ACCESSORY",
  "TOOL",
  "OTHER",
] as const;
export type PartCategoryName = (typeof PART_CATEGORIES)[number];
export const PART_CATEGORY_LABELS: Record<PartCategoryName, string> = {
  PART: "零件",
  CONSUMABLE: "耗材",
  FLUID: "油液",
  ACCESSORY: "附件",
  TOOL: "工具",
  OTHER: "其他",
};

export const PART_QUALITIES = [
  "GENUINE",
  "OEM",
  "AFTERMARKET",
  "UNKNOWN",
] as const;
export type PartQualityName = (typeof PART_QUALITIES)[number];
export const PART_QUALITY_LABELS: Record<PartQualityName, string> = {
  GENUINE: "原厂",
  OEM: "OEM",
  AFTERMARKET: "第三方",
  UNKNOWN: "未知",
};

export const FIT_STATUSES = [
  "CONFIRMED",
  "UNCONFIRMED",
  "INCOMPATIBLE",
] as const;
export type FitStatusName = (typeof FIT_STATUSES)[number];
export const FIT_STATUS_LABELS: Record<FitStatusName, string> = {
  CONFIRMED: "已确认适配",
  UNCONFIRMED: "待确认",
  INCOMPATIBLE: "不适配",
};

export const PURCHASE_CHANNELS = [
  "TAOBAO",
  "TMALL",
  "JD",
  "XIANYU",
  "PINDUODUO",
  "ALIBABA_1688",
  "DEALER_4S",
  "PARTS_MARKET",
  "OTHER",
] as const;
export type PurchaseChannelName = (typeof PURCHASE_CHANNELS)[number];
export const PURCHASE_CHANNEL_LABELS: Record<PurchaseChannelName, string> = {
  TAOBAO: "淘宝",
  TMALL: "天猫",
  JD: "京东",
  XIANYU: "闲鱼",
  PINDUODUO: "拼多多",
  ALIBABA_1688: "1688",
  DEALER_4S: "4S 店",
  PARTS_MARKET: "汽配城",
  OTHER: "其他",
};

export const PART_CONDITIONS = [
  "NEW",
  "USED",
  "DISMANTLED",
  "REFURBISHED",
] as const;
export type PartConditionName = (typeof PART_CONDITIONS)[number];
export const PART_CONDITION_LABELS: Record<PartConditionName, string> = {
  NEW: "新件",
  USED: "二手",
  DISMANTLED: "拆车件",
  REFURBISHED: "翻新",
};

export const OPERATION_KINDS = [
  "RECEIVE",
  "OPENING",
  "ISSUE",
  "RETURN_FROM_USE",
  "RETURN_TO_SELLER",
  "SCRAP",
  "COUNT_ADJUST",
  "OPEN_PACKAGE",
  "VOID_PURCHASE",
  "REVERSAL",
] as const;
export type OperationKindName = (typeof OPERATION_KINDS)[number];
export const OPERATION_KIND_LABELS: Record<OperationKindName, string> = {
  RECEIVE: "采购入库",
  OPENING: "期初入库",
  ISSUE: "领用",
  RETURN_FROM_USE: "领用退回",
  RETURN_TO_SELLER: "退货给卖家",
  SCRAP: "报废",
  COUNT_ADJUST: "盘点调整",
  OPEN_PACKAGE: "开封",
  VOID_PURCHASE: "作废采购",
  REVERSAL: "更正冲销",
};

/** Operations a user records directly on a part (the others come from elsewhere). */
export const MEMBER_OPERATION_KINDS = [
  "ISSUE",
  "RETURN_FROM_USE",
  "RETURN_TO_SELLER",
  "SCRAP",
  "OPEN_PACKAGE",
] as const;
export const ADMIN_OPERATION_KINDS = ["COUNT_ADJUST", "OPENING"] as const;
export const RECORDABLE_OPERATION_KINDS = [
  ...MEMBER_OPERATION_KINDS,
  ...ADMIN_OPERATION_KINDS,
] as const;
export type RecordableOperationKind =
  (typeof RECORDABLE_OPERATION_KINDS)[number];

/** Kinds a super admin may reverse with a compensating operation. */
export const REVERSIBLE_OPERATION_KINDS: readonly OperationKindName[] = [
  "OPENING",
  "ISSUE",
  "RETURN_FROM_USE",
  "RETURN_TO_SELLER",
  "SCRAP",
  "COUNT_ADJUST",
];

export const INSTALLATION_ACTIONS = ["INSTALL", "REMOVE"] as const;
export type InstallationActionName = (typeof INSTALLATION_ACTIONS)[number];
export const INSTALLATION_ACTION_LABELS: Record<
  InstallationActionName,
  string
> = { INSTALL: "安装", REMOVE: "拆除" };

export const SHOPPING_STATUSES = ["OPEN", "PURCHASED", "CANCELLED"] as const;
export type ShoppingStatusName = (typeof SHOPPING_STATUSES)[number];
export const SHOPPING_STATUS_LABELS: Record<ShoppingStatusName, string> = {
  OPEN: "待采购",
  PURCHASED: "已购买",
  CANCELLED: "已取消",
};

/** A vehicle reference that respects the viewer's ACL. */
export type VehicleRefDto =
  { kind: "visible"; id: string; name: string } | { kind: "hidden" } | null;

export type PartFieldsDto = {
  name: string;
  category: PartCategoryName;
  brand: string | null;
  oemNumber: string | null;
  manufacturerNumber: string | null;
  specification: string | null;
  stockUnit: string;
  quality: PartQualityName;
  lowStockThreshold: string | null;
  notes: string | null;
};

export type PartListItemDto = PartFieldsDto & {
  id: string;
  isArchived: boolean;
  onHand: string;
  isLow: boolean;
};

export type BatchDto = {
  id: string;
  receivedOn: string;
  quantityReceived: string;
  onHand: string;
  unitCost: string | null;
  condition: PartConditionName;
  location: string | null;
  openedOn: string | null;
  purchaseId: string | null;
  purchaseLabel: string | null;
};

export type MovementDto = {
  batchId: string;
  quantityDelta: string;
  unitCost: string | null;
};

export type OperationDto = {
  id: string;
  kind: OperationKindName;
  occurredOn: string;
  netQuantity: string;
  vehicle: VehicleRefDto;
  odometerKm: string | null;
  refundAmount: string | null;
  reason: string | null;
  notes: string | null;
  createdByName: string;
  createdAt: string;
  purchaseId: string | null;
  sourceOperationId: string | null;
  reversesOperationId: string | null;
  reversedByOperationId: string | null;
  returnableQuantity: string | null;
  movements: MovementDto[];
};

export type FitDto = {
  vehicleId: string;
  vehicleName: string;
  status: FitStatusName;
  evidence: string | null;
  createdByName: string;
  createdAt: string;
  history: {
    status: FitStatusName;
    evidence: string | null;
    createdByName: string;
    createdAt: string;
  }[];
};

export type PricePointDto = {
  purchaseId: string;
  purchasedOn: string;
  channel: PurchaseChannelName;
  channelName: string | null;
  sellerName: string | null;
  purchaseQuantity: string;
  purchaseUnit: string;
  lineTotal: string;
  unitCost: string;
  status: "ACTIVE" | "VOIDED";
};

export type LastPurchaseDto = {
  purchaseId: string;
  purchasedOn: string;
  channel: PurchaseChannelName;
  channelName: string | null;
  sellerName: string | null;
  productUrl: string | null;
  shareCode: string | null;
  unitCost: string;
};

export type InstallationDto = {
  id: string;
  vehicle: VehicleRefDto;
  partId: string;
  partName: string;
  action: InstallationActionName;
  performedOn: string;
  odometerKm: string | null;
  position: string | null;
  operationId: string | null;
  notes: string | null;
  createdByName: string;
  voided: { at: string; reason: string | null } | null;
};

export type VehicleOptionDto = { id: string; name: string };

export type PartDetailDto = {
  id: string;
  fields: PartFieldsDto;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  onHand: string;
  isLow: boolean;
  stockValue: string;
  hasUnknownCost: boolean;
  batches: BatchDto[];
  operations: OperationDto[];
  fits: FitDto[];
  priceHistory: PricePointDto[];
  lastPurchase: LastPurchaseDto | null;
  installations: InstallationDto[];
  vehicleOptions: VehicleOptionDto[];
  canAdmin: boolean;
};

export type PurchaseLineDto = {
  lineNumber: number;
  partId: string;
  partName: string;
  stockUnit: string;
  purchaseQuantity: string;
  purchaseUnit: string;
  unitsPerPurchaseUnit: string;
  stockQuantity: string;
  lineTotal: string;
  unitCost: string;
  batchId: string | null;
  batchOnHand: string | null;
};

export type PurchaseDto = {
  id: string;
  channel: PurchaseChannelName;
  channelName: string | null;
  orderNumber: string | null;
  productUrl: string | null;
  shareCode: string | null;
  sellerName: string | null;
  purchasedOn: string;
  paidOn: string | null;
  shippingFee: string | null;
  condition: PartConditionName;
  warrantyNote: string | null;
  notes: string | null;
  vehicle: VehicleRefDto;
  voucher: { attachmentId: string; name: string } | null;
  status: "ACTIVE" | "VOIDED";
  voidedAt: string | null;
  voidReason: string | null;
  createdByName: string;
  createdAt: string;
  total: string;
  refunded: string;
  lines: PurchaseLineDto[];
  canVoid: boolean;
};

export type PartOptionDto = {
  id: string;
  name: string;
  stockUnit: string;
  brand: string | null;
  oemNumber: string | null;
};

export type ShoppingItemDto = {
  id: string;
  partId: string | null;
  name: string;
  quantity: string | null;
  notes: string | null;
  status: ShoppingStatusName;
  createdByName: string;
  createdAt: string;
  closedAt: string | null;
};

export type LowStockDto = {
  partId: string;
  name: string;
  stockUnit: string;
  onHand: string;
  threshold: string;
  lastPurchase: LastPurchaseDto | null;
  onList: boolean;
};

export type ShoppingPageDto = {
  lowStock: LowStockDto[];
  items: ShoppingItemDto[];
};

export type VehiclePartActivityDto = {
  issues: {
    operationId: string;
    partId: string;
    partName: string;
    stockUnit: string;
    occurredOn: string;
    quantity: string;
    odometerKm: string | null;
    reversed: boolean;
    /** The work order (M8) that issued this, if any. */
    serviceRecordId: string | null;
  }[];
  installations: InstallationDto[];
};

export function channelLabel(
  channel: PurchaseChannelName,
  channelName: string | null,
): string {
  return channel === "OTHER" && channelName
    ? channelName
    : PURCHASE_CHANNEL_LABELS[channel];
}
