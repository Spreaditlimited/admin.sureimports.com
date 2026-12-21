import { mailTemplate, escapeEmailText } from "../email/temp/mailTemplate2";
import { customerTrackingUrl } from "./tracking-link";
import { fezShipmentStatus, type FezShipmentStatus } from "./protocol";
export type DeliveryNoticeStatus = FezShipmentStatus | "OUT_FOR_DELIVERY";
export function deliveryNoticeStatus(raw: string): DeliveryNoticeStatus | null {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ") === "out for delivery"
    ? "OUT_FOR_DELIVERY"
    : fezShipmentStatus(raw);
}
const copy: Record<
  DeliveryNoticeStatus,
  { subject: string; heading: string; body: string; label: string }
> = {
  SCHEDULED: {
    subject: "Track your Sure Imports delivery",
    heading: "Your delivery is booked",
    body: "We have booked your local delivery with Fez. Your parcel is awaiting pickup. Use the tracking link below to follow its progress.",
    label: "Pending pickup",
  },
  COLLECTED: {
    subject: "Fez has picked up your Sure Imports parcel",
    heading: "Your parcel has been picked up",
    body: "Fez has confirmed pickup of your parcel. Follow your delivery using the same tracking link below.",
    label: "Picked up",
  },
  IN_TRANSIT: {
    subject: "Your Sure Imports delivery is on the way",
    heading: "Your parcel is on the way",
    body: "Fez reports that your parcel is in transit. Check the tracking page for its latest confirmed progress.",
    label: "In transit",
  },
  OUT_FOR_DELIVERY: {
    subject: "Your Sure Imports parcel is out for delivery",
    heading: "Your parcel is out for delivery",
    body: "Fez reports that your parcel is out for delivery. Please keep your contact phone available and check the tracking page for updates.",
    label: "Out for delivery",
  },
  DELIVERED: {
    subject: "Fez has confirmed your Sure Imports delivery",
    heading: "Your parcel has been delivered",
    body: "Fez has marked your parcel as delivered. If you have not received it, please contact our team so we can help.",
    label: "Delivered",
  },
  FAILED: {
    subject: "An update on your Sure Imports delivery",
    heading: "Your delivery needs attention",
    body: "Fez reports that delivery was unsuccessful. Check the tracking page and contact our team if you need help arranging the next step.",
    label: "Delivery unsuccessful",
  },
  CANCELLED: {
    subject: "Your Sure Imports delivery was cancelled",
    heading: "A delivery update from Fez",
    body: "Fez has marked this delivery as cancelled. Please contact our team if you need help with your parcel.",
    label: "Cancelled",
  },
  RETURNED: {
    subject: "Fez has reported a return for your Sure Imports parcel",
    heading: "Your parcel has been returned",
    body: "Fez has marked your parcel as returned. Please contact our team to discuss the next step.",
    label: "Returned",
  },
};
export function deliveryEmail(input: {
  id: string;
  to: string;
  name: string;
  trackingId: string;
  carrierStatus: DeliveryNoticeStatus;
  kind: string;
}) {
  const c = copy[input.carrierStatus];
  if (!c) throw Error("Unsupported delivery notification status");
  const url = customerTrackingUrl(input.trackingId),
    support = "https://www.sureimports.com/contact-us#contact-options";
  const heading =
    input.kind === "CURRENT" ? "Your delivery tracking details" : c.heading;
  const body =
    input.kind === "CURRENT"
      ? "Here is the tracking link for your local delivery with Fez. The latest confirmed status is shown below."
      : c.body;
  const name = escapeEmailText(input.name || "there"),
    number = escapeEmailText(input.trackingId);
  const html = mailTemplate({
    zTitle: c.subject,
    zBodyTitle: heading,
    zLabel: "LOCAL DELIVERY · FEZ",
    zPreheader: input.trackingId + " · " + c.label,
    zBody1: `<p>Hello ${name},</p><p>${escapeEmailText(body)}</p><div class="si-panel" style="padding:18px;border:1px solid #e4e2ec;border-radius:8px;background:#f7f6fb"><p style="margin:0 0 6px;font-size:12px">FEZ TRACKING NUMBER</p><p style="margin:0 0 12px;font-size:20px;font-weight:bold;letter-spacing:.4px">${number}</p><p style="margin:0">${escapeEmailText(c.label)}</p></div>`,
    zButtonTitle: "Track your delivery",
    zButtonLink: url,
    zBody2: `<p>Need help? <a href="${support}">Contact our team</a>.</p>`,
    zFooter: "This is a service update about your Sure Imports delivery.",
  });
  return {
    to: input.to,
    subject: c.subject,
    html,
    text: `Hello ${input.name || "there"},\n\n${body}\n\nFez tracking number: ${input.trackingId}\nStatus: ${c.label}\nTrack your delivery: ${url}\n\nContact our team: ${support}`,
    messageId: `<fez-delivery-${input.id}@sureimports.com>`,
  };
}
