import nccLicence from '@/config/ncc-licence.json';
import { jsPDF } from 'jspdf';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReceiptData } from './receipts';
import type { PhoneUnit } from './devices';
export function shopReceiptPdf(data: ReceiptData, devices: PhoneUnit[] = []) {
  const doc = new jsPDF();
  let y = 65;
  const clean = (s: unknown) =>
    String(s || '')
      .replace(/[–—]/g, '-')
      .replace(/₦/g, 'NGN ');
  const money = (n: number) =>
    `NGN ${(n / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const head = () => {
    doc.setFillColor(37, 28, 75);
    doc.rect(0, 0, 210, 43, 'F');
    try {
      const logo = `data:image/png;base64,${readFileSync(join(process.cwd(), 'public/email/sureimports-logo-dark.png')).toString('base64')}`;
      const dimensions = doc.getImageProperties(logo);
      const logoWidth = 58;
      const logoHeight = (logoWidth * dimensions.height) / dimensions.width;
      doc.addImage(logo, 'PNG', 16, 13, logoWidth, logoHeight);
    } catch {
      doc.setTextColor(255);
      doc.setFontSize(20);
      doc.text('SURE IMPORTS', 16, 22);
    }
    doc.setTextColor(255);
    doc.setFontSize(12);
    doc.text('PURCHASE RECEIPT', 194, 20, { align: 'right' });
    doc.setFontSize(9);
    doc.text('sureimports.com/shop', 194, 29, { align: 'right' });
    doc.setFontSize(7.5);
    doc.text('NCC Sales & Installation Licence', 16, 29);
    doc.setFontSize(8);
    doc.text(nccLicence.licenceNumber, 16, 35);
    doc.setTextColor(40);
  };
  const line = (text: string, bold = false) => {
    const lines = doc.splitTextToSize(clean(text), 176);
    const h = lines.length * 5 + 3;
    if (y + h > 276) {
      doc.addPage();
      head();
      y = 55;
    }
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(10);
    doc.text(lines, 17, y);
    y += h;
  };
  head();
  doc.setFontSize(9);
  doc.text(data.number, 17, 52);
  y = 63;
  line(
    `Paid: ${new Date(data.paidAt).toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos' })} | ${data.paymentMethod}`,
  );
  line(`Customer: ${data.customerName}`, true);
  line(data.email);
  if (data.address) line(`Delivery address: ${data.address}`);
  if (data.sourceInvoice) line(`Source invoice: ${data.sourceInvoice}`);
  line(`Order: ${data.orderKey}`);
  y += 5;
  const tableHead = () => {
    doc.setFillColor(244, 242, 248);
    doc.rect(17, y - 5, 177, 10, 'F');
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text('ITEM', 20, y + 1);
    doc.text('QTY', 116, y + 1, { align: 'right' });
    doc.text('UNIT PRICE', 153, y + 1, { align: 'right' });
    doc.text('AMOUNT', 191, y + 1, { align: 'right' });
    y += 14;
  };
  tableHead();
  for (const item of [
    ...data.items,
    ...(data.invoiceBreakdown?.otherItems || []),
  ]) {
    const name = doc.splitTextToSize(clean(item.name), 85);
    const height = Math.max(14, name.length * 5 + 7);
    if (y + height > 270) {
      doc.addPage();
      head();
      y = 58;
      tableHead();
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(name, 20, y);
    doc.text(String(item.quantity), 116, y, { align: 'right' });
    doc.text(money(item.unitMinor), 153, y, { align: 'right' });
    doc.text(money(item.totalMinor), 191, y, { align: 'right' });
    y += height;
    doc.setDrawColor(226);
    doc.line(17, y - 6, 194, y - 6);
  }
  y += 4;
  if (data.invoiceBreakdown?.discountMinor)
    line('Invoice discount: -' + money(data.invoiceBreakdown.discountMinor));
  if (data.invoiceBreakdown?.taxMinor)
    line('Invoice tax: ' + money(data.invoiceBreakdown.taxMinor));
  line(`TOTAL PAID: ${money(data.totalMinor)}`, true);
  line('Balance due for these items: NGN 0.00');
  line(`Payment reference(s): ${data.paymentReferences.join(', ')}`);
  y += 5;
  line('Device identifiers', true);
  for (const item of data.items) {
    const assigned = devices.filter((d) => d.saleId === item.saleId);
    if (!assigned.length)
      line(
        `${item.name}: IMEIs will be assigned before arrival where applicable.`,
      );
    for (const device of assigned) {
      line(`${item.name} - Device ${device.unitIndex}`, true);
      line(`IMEI 1: ${device.imei1}`);
      if (device.imeiCount === 2) line(`IMEI 2: ${device.imei2}`);
    }
  }
  line(
    'Device identifiers reflect the current fulfilment record at download. This receipt confirms the existing payment; it does not record an additional payment.',
  );
  line(
    'Thank you for choosing Sure Imports. For support and warranty claims, visit sureimports.com/dashboard/warranty or sureimports.com/contact-us.',
  );
  for (let page = 1; page <= doc.getNumberOfPages(); page++) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text(
      `Sure Importers Limited | hello@sureimports.com | Page ${page} of ${doc.getNumberOfPages()}`,
      17,
      290,
    );
  }
  return Buffer.from(doc.output('arraybuffer'));
}
