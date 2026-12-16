import { V2 } from "@tramp/contracts";
import type { z } from "zod";

/** The contract's multi-entity stores (contracts/src/v2/stores/multi-entity.ts), named once for this part. */
export const BankAccountMove = V2.Stores.STORE_RECORDS.bank_account_move;
export type BankAccountMove = z.infer<typeof BankAccountMove>;
export const SupplierIdentity = V2.Stores.STORE_RECORDS.supplier_identity;
export type SupplierIdentity = z.infer<typeof SupplierIdentity>;
export const VatCheck = V2.Stores.STORE_RECORDS.vat_check;
export type VatCheck = z.infer<typeof VatCheck>;
