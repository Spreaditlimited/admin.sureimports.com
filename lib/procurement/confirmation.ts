import type { WarehouseConfirmation } from "@/components/warehouse/useWarehouseConfirmation";

export const procurementConfirmationCopy: Record<
  string,
  WarehouseConfirmation
> = {
  save_costs: {
    title: "Save this costing draft?",
    description:
      "Save the entered product and domestic delivery costs. This keeps a draft and does not approve funding.",
    confirmLabel: "Save draft",
  },
  submit_costs: {
    title: "Submit costs to the reviewer?",
    description:
      "Submit these confirmed costs for approval. The costing and exchange rate are saved together; changes then require a reviewer correction request.",
    confirmLabel: "Submit costs",
  },
  approve_costs: {
    title: "Approve these buyer costs?",
    description:
      "Approve this costing for buyer funding. This does not send money or record a customer payment.",
    confirmLabel: "Approve costs",
  },
  request_changes: {
    title: "Return costs for correction?",
    description:
      "Send your explanation to the buyer so they can correct and resubmit the costing.",
    confirmLabel: "Request correction",
  },
  record_funding: {
    title: "Record funds sent to the buyer?",
    description:
      "Record an RMB transfer you have already made. This does not initiate a transfer. Check the amount and reference to avoid a duplicate record.",
    confirmLabel: "Record funds sent",
  },
  record_return: {
    title: "Record funds returned by the buyer?",
    description:
      "Record RMB already received back from the buyer and update the outstanding funding balance.",
    confirmLabel: "Record returned funds",
  },
  add_shipment: {
    title: "Save this supplier parcel?",
    description:
      "Record the selected products, quantities, courier and tracking number so the warehouse can identify the parcel.",
    confirmLabel: "Save parcel",
  },
  update_shipment: {
    title: "Save changes to this parcel?",
    description:
      "Replace the saved parcel details with these entries. Existing warehouse checks still apply.",
    confirmLabel: "Save parcel changes",
  },
  receive_items: {
    title: "Save this inspection?",
    description:
      "Record the received quantities, quantities that passed inspection and any issues for this supplier parcel.",
    confirmLabel: "Save inspection",
  },
  resolve_issue: {
    title: "Resolve this product issue?",
    description:
      "Record your explanation and mark this issue resolved. Other receipt and customer review checks remain required.",
    confirmLabel: "Resolve issue",
  },
  measure: {
    title: "Save billable measurements and charges?",
    description:
      "Save the warehouse measurements and any additional charges with their reasons for shipping reconciliation.",
    confirmLabel: "Save measurements",
  },
  verify_warehouse: {
    title: "Confirm goods and move to shipping?",
    description:
      "Confirm all goods and customer reviews are complete, use the saved measurements and charges, move the order to Pay for Shipping and release the buyer’s active-order slot.",
    confirmLabel: "Confirm and continue",
  },
  claim: {
    title: "Claim this order for purchasing?",
    description:
      "Take responsibility for purchasing this order. It counts towards your active-order limit until warehouse verification is complete.",
    confirmLabel: "Claim order",
  },
  assign: {
    title: "Assign this buyer?",
    description:
      "Assign purchasing responsibility to the selected buyer. Existing capacity and funding restrictions still apply.",
    confirmLabel: "Assign buyer",
  },
  release: {
    title: "Release this buyer’s claim?",
    description:
      "Remove the current buyer’s assignment and record your explanation. The order becomes available for another buyer if permitted.",
    confirmLabel: "Release claim",
  },
  reopen: {
    title: "Reopen purchasing?",
    description:
      "Reopen this order for purchasing and keep the reason in its history. Existing funding and warehouse restrictions still apply.",
    confirmLabel: "Reopen purchasing",
  },
  note: {
    title: "Send this team update?",
    description:
      "Save this message in the order’s internal history for the team to read.",
    confirmLabel: "Send update",
  },
};
export function procurementConfirmation(
  action: string,
  details: WarehouseConfirmation["details"] = [],
): WarehouseConfirmation {
  const copy = procurementConfirmationCopy[action];
  if (!copy) throw new Error("Confirmation for this action is unavailable.");
  return { ...copy, details };
}
