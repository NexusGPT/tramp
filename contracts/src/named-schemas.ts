import type { z } from "zod";
import { ApiError } from "./errors.js";
import { Access, Me, Role, Scope } from "./organisation-model.js";
import { Money } from "./primitives.js";
import * as S from "./stores.js";
import * as V from "./api/views.js";
import * as Bills from "./api/bills.js";
import * as Movements from "./api/movements.js";
import * as Entities from "./api/entities.js";
import * as Duplicates from "./api/duplicates.js";

/** Shapes published under their own name in the interface description (components.schemas). */
export const NAMED_SCHEMAS: Record<string, z.ZodType> = {
  ApiError,
  Money,
  Role,
  Scope,
  Access,
  Me,
  Organisation: S.Organisation,
  Entity: S.Entity,
  Person: S.Person,
  Connection: S.Connection,
  Movement: S.Movement,
  Document: S.Document,
  Pair: S.Pair,
  OpenItem: S.OpenItem,
  SupplierRequest: S.SupplierRequest,
  Duplicate: S.Duplicate,
  Supplier: S.Supplier,
  Bill: S.Bill,
  Approval: S.Approval,
  PaymentOrder: S.PaymentOrder,
  EventLog: S.EventLog,
  ReadValues: S.ReadValues,
  ReasonRecord: S.ReasonRecord,
  BillStage: S.BillStage,
  BillWarning: S.BillWarning,
  OpenItemState: S.OpenItemState,
  EntityRef: V.EntityRef,
  PersonRef: V.PersonRef,
  SupplierRef: V.SupplierRef,
  WaitingSummary: V.WaitingSummary,
  MatchedShare: V.MatchedShare,
  ChaseView: V.ChaseView,
  DocumentCheck: V.DocumentCheck,
  DocumentView: V.DocumentView,
  TodoItem: V.TodoItem,
  PersonView: V.PersonView,
  PaymentPreview: V.PaymentPreview,
  ConnectionView: V.ConnectionView,
  TodoCard: Entities.TodoCard,
  EntitySummary: Entities.EntitySummary,
  MovementState: Movements.MovementState,
  MovementRow: Movements.MovementRow,
  DuplicateView: Duplicates.DuplicateView,
  BillRow: Bills.BillRow,
  ApprovalState: Bills.ApprovalState,
  ApprovalStep: Bills.ApprovalStep,
  BillDetail: Bills.BillDetail,
};
