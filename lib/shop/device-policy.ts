export type DeviceInput = {
  unit: number;
  imeiCount: number;
  imei1: string;
  imei2: string;
};
export class DeviceError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function validImei(value: string) {
  if (!/^\d{15}$/.test(value) || /^(\d)\1{14}$/.test(value)) return false;
  let total = 0;
  for (let i = 0; i < 15; i++) {
    let n = Number(value[i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    total += n;
  }
  return total % 10 === 0;
}
export function validateDevices(
  value: unknown,
  quantity: number,
): DeviceInput[] {
  if (
    !Array.isArray(value) ||
    value.length !== quantity ||
    quantity < 1 ||
    quantity > 1000
  )
    throw new DeviceError('Record every physical phone in this order item.');
  const units = new Set<number>();
  const imeis = new Set<string>();
  return value.map((raw) => {
    if (!raw || typeof raw !== 'object')
      throw new DeviceError('Check the device details.');
    const x = raw as Record<string, unknown>;
    const unit = Number(x.unit);
    const imeiCount = Number(x.imeiCount);
    const imei1 = String(x.imei1 || '').trim();
    const imei2 = String(x.imei2 || '').trim();
    if (
      !Number.isInteger(unit) ||
      unit < 1 ||
      unit > quantity ||
      units.has(unit)
    )
      throw new DeviceError('Each phone must have a unique device number.');
    units.add(unit);
    if (
      ![1, 2].includes(imeiCount) ||
      !validImei(imei1) ||
      (imeiCount === 2 && !validImei(imei2)) ||
      (imeiCount === 1 && imei2)
    )
      throw new DeviceError(
        'Choose one or two IMEIs and enter a valid 15-digit IMEI for every slot.',
      );
    for (const imei of [imei1, ...(imeiCount === 2 ? [imei2] : [])]) {
      if (imeis.has(imei))
        throw new DeviceError(
          'The same IMEI cannot be assigned to two slots or phones.',
        );
      imeis.add(imei);
    }
    return { unit, imeiCount, imei1, imei2 };
  });
}
