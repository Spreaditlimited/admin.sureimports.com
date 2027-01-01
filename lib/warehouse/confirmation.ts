export const warehouseConfirmationCopy: Record<
  string,
  { title: string; description: string; confirmLabel: string }
> = {
  save_expected_products: {
    title: 'Save expected products?',
    description:
      'These products and quantities will be used to check what arrives at the China warehouse. Existing arrival records are kept.',
    confirmLabel: 'Save products',
  },
  supplier_dispatch: {
    title: 'Save supplier parcel?',
    description:
      'Save this parcel’s tracking number and product quantities so the warehouse can match the delivery.',
    confirmLabel: 'Save parcel',
  },
  cancel_supplier_dispatch: {
    title: 'Cancel this parcel record?',
    description:
      'The parcel will no longer be expected as an active supplier dispatch. Its details stay in the activity history.',
    confirmLabel: 'Cancel parcel',
  },
  save_receipt: {
    title: 'Save this product arrival?',
    description:
      'Record the quantities and inspection results, and upload any selected photos. Photos stay private until you send the arrival for customer review. Editing a reviewed arrival requires a fresh customer review.',
    confirmLabel: 'Save arrival',
  },
  upload_photos: {
    title: 'Upload inspection photos?',
    description:
      'Attach the selected photos to this product arrival. Adding photos resets its customer review; send the updated arrival for review again.',
    confirmLabel: 'Upload photos',
  },
  publish_receipt: {
    title: 'Send this arrival for review?',
    description:
      'The customer will be able to view its inspection details and photos, and will receive a notification to confirm the goods or flag a problem.',
    confirmLabel: 'Send for review',
  },
  confirm_receipt: {
    title: 'Confirm these goods?',
    description:
      'Confirm that the quantities and inspection photos match what you expect. This allows the goods to proceed towards shipping once all other checks are complete.',
    confirmLabel: 'Confirm goods',
  },
  flag_receipt: {
    title: 'Report this problem?',
    description:
      'Your concern will be recorded and sent to the team. Dispatch remains blocked until the problem is resolved and the required review is complete.',
    confirmLabel: 'Report problem',
  },
  override_receipt: {
    title: 'Record customer agreement?',
    description:
      'Record the customer’s agreement and your reason for confirming this arrival on their behalf. Your identity and explanation will be kept in the audit history.',
    confirmLabel: 'Record agreement',
  },
  report_parcel_issue: {
    title: 'Report this warehouse issue?',
    description:
      'Record this parcel or product problem for resolution. Unresolved issues block dispatch.',
    confirmLabel: 'Report issue',
  },
  request_change: {
    title: 'Request a shipping change?',
    description:
      'Send this request to the team. Dispatch is paused while the request is unresolved; goods already dispatched cannot be rerouted here.',
    confirmLabel: 'Send request',
  },
  resolve_request: {
    title: 'Record this resolution?',
    description:
      'Save the agreed resolution in the shipment history. Other receipt, review and payment checks still apply.',
    confirmLabel: 'Record resolution',
  },
  confirm_all_received: {
    title: 'Confirm the full receipt check?',
    description:
      'Confirm that all expected goods have arrived and the required inspection and customer reviews are complete.',
    confirmLabel: 'Confirm receipt check',
  },
  save_dispatch: {
    title: 'Save this shipment?',
    description:
      'Reserve the selected goods for this shipping plan. This does not record departure from China.',
    confirmLabel: 'Save shipment',
  },
  issue_dispatch: {
    title: 'Issue this shipping quote?',
    description:
      'Calculate shipping from the current configured rate, include the recorded extra charges and fix the exchange rates for this quote. The customer will be notified to approve it before dispatch.',
    confirmLabel: 'Issue quote',
  },
  set_forwarding_cost: {
    title: 'Save this forwarding cost?',
    description:
      'Save the actual RMB cost of forwarding these goods to the customer’s nominated agent. It will be included in their quote.',
    confirmLabel: 'Save cost',
  },
  quote_dispatch: {
    title: 'Issue these charges?',
    description:
      'Send this itemised shipping quote for customer approval. Its amounts and exchange rates are fixed when issued.',
    confirmLabel: 'Issue quote',
  },
  accept_dispatch: {
    title: 'Approve this shipping plan?',
    description:
      'Agree to the selected goods, shipping method and quoted charges. The warehouse can then dispatch once all checks and any required pre-dispatch payment are complete. Nigeria-bound Sure Imports shipping is payable after Lagos arrival, before release; outside-shipper fees are payable before handover.',
    confirmLabel: 'Approve shipment',
  },
  link_invoice: {
    title: 'Link this invoice?',
    description:
      'Link the issued invoice to this quote. Existing payments remain in the invoicing system and are not recorded again.',
    confirmLabel: 'Link invoice',
  },
  dispatch: {
    title: 'Record departure from China?',
    description:
      'Confirm these goods have physically left the warehouse. We will recheck receipt quantities, completed customer reviews and dispatch eligibility, record your warehouse confirmation, update the customer’s dashboard and queue a notification. Dispatched goods are locked against ordinary edits.',
    confirmLabel: 'Record dispatch',
  },
  mark_arrived: {
    title: 'Record arrival at destination?',
    description:
      'Confirm this consignment has physically arrived at the destination office. The customer will be notified; any outstanding balance must be settled before collection or onward release.',
    confirmLabel: 'Record arrival',
  },
  release_dispatch: {
    title: 'Record release of these goods?',
    description:
      'Confirm the goods have been collected or handed over for onward delivery. Any required payment must already be settled. Your release method and reference will be recorded.',
    confirmLabel: 'Record release',
  },
  prepare_dispatch_change: {
    title: 'Start this shipping-plan change?',
    description:
      'Place the quoted plan into the change process. Existing invoices and payments must be reconciled; any required refund must settle before goods can be reallocated.',
    confirmLabel: 'Start plan change',
  },
  finish_dispatch_change: {
    title: 'Complete this plan change?',
    description:
      'Complete the reconciled change and release its undispatched quantities for a replacement plan. The original plan and financial history are retained.',
    confirmLabel: 'Complete change',
  },
  cancel_dispatch: {
    title: 'Cancel this unshipped plan?',
    description:
      'Cancel the plan and release its reserved quantities. This does not cancel an issued invoice or refund an existing payment.',
    confirmLabel: 'Cancel plan',
  },
  retry_notification: {
    title: 'Retry this notification?',
    description:
      'Queue another attempt for this recorded notification. The delivery attempt and its result remain in the notification history.',
    confirmLabel: 'Retry notification',
  },
  create_invoice: {
    title: 'Prepare the linked invoice?',
    description:
      'Create an invoice draft from the agreed shipping quote. Existing payments are preserved and the same quote cannot create a second linked invoice.',
    confirmLabel: 'Prepare invoice',
  },
  create_request: {
    title: 'Submit this shipping request?',
    description:
      'Create your Ship With Us request using these details. You can record each supplier parcel and its tracking number in your dashboard after the supplier ships it.',
    confirmLabel: 'Submit request',
  },
  delete_request: {
    title: 'Delete this shipping request?',
    description:
      'Remove this eligible request from your active requests. Check the shipment reference carefully before continuing.',
    confirmLabel: 'Delete request',
  },
  open_record: {
    title: 'Open this warehouse record?',
    description:
      'Open or initialise the warehouse record for this request. Receipt checks and shipping activity will be recorded against this reference.',
    confirmLabel: 'Open record',
  },
};
