export function customerTrackingUrl(trackingId: string) {
  return (
    "https://www.sureimports.com/track/local/" + encodeURIComponent(trackingId)
  );
}
export function validDeliveryEmail(value: string) {
  return (
    value.length <= 254 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value)
  );
}
