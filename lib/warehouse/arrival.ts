import type { WarehouseReceipt } from './policy';

export type ArrivalSaveOptions = {
  receiptId?: string;
  resume?: boolean;
  createKey?: string;
  overageConfirmation?: { confirmed: boolean; reason: string };
};
export type ArrivalSaveResult = {
  cancelled?: boolean;
  receiptId?: string;
  uploaded: number;
  error?: string;
  receipt?: WarehouseReceipt;
};

/** Keep the saved arrival on partial image failure; retry only its remaining photos. */
export async function saveArrivalWithPhotos({
  receiptId,
  resume,
  saveDetails,
  files,
  uploadPhoto,
}: {
  receiptId?: string;
  resume?: boolean;
  saveDetails: () => Promise<string>;
  files: File[];
  uploadPhoto: (receiptId: string, file: File) => Promise<void>;
}): Promise<ArrivalSaveResult> {
  const result: ArrivalSaveResult = {
    receiptId: resume ? receiptId : undefined,
    uploaded: 0,
  };
  try {
    if (!resume) result.receiptId = await saveDetails();
    if (!result.receiptId)
      throw Error(
        'The arrival could not be identified. Refresh before retrying.',
      );
    for (const file of files) {
      await uploadPhoto(result.receiptId, file);
      result.uploaded++;
    }
  } catch (error) {
    result.error =
      error instanceof Error
        ? error.message
        : 'The arrival could not be saved. Please retry.';
  }
  return result;
}
