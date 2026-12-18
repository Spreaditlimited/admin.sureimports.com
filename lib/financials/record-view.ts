export type SearchableFinancialRecord = {
  status: string;
  source: string;
  reference: string;
  serviceName: string;
  serviceType: string;
  paymentMethod: string;
  customer: { name: string; email: string; phone: string; pidUser: string };
};
/** Search/filter the complete period once; exports use this collection before pagination. */
export function filterFinancialRecords<T extends SearchableFinancialRecord>(
  rows: readonly T[],
  status: string,
  search: string,
  sourceLabels: Record<string, string>,
): T[] {
  const query = search.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      (status === "ALL" || row.status === status) &&
      (!query ||
        [
          row.reference,
          row.serviceName,
          row.serviceType,
          row.paymentMethod,
          row.customer.name,
          row.customer.email,
          row.customer.phone,
          row.customer.pidUser,
          sourceLabels[row.source],
        ].some((value) => value?.toLocaleLowerCase().includes(query))),
  );
}
export function pageFinancialRecords<T>(
  rows: readonly T[],
  requested: number,
  size = 25,
) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const currentPage = Math.max(1, Math.min(requested, pages));
  return {
    pages,
    currentPage,
    visibleRows: rows.slice((currentPage - 1) * size, currentPage * size),
  };
}
