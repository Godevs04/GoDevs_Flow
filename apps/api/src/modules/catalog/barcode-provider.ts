/**
 * Where product details for a barcode would come from. No service has been approved yet, so none is registered and
 * the app asks for the details by hand. A service is added by calling `useBarcodeProvider` once at start-up.
 */
export interface BarcodeDetails { name?: string; brand?: string; description?: string; hsn?: string; unit?: string; mrpMinor?: number }
export interface BarcodeProvider { name: string; find(code: string): Promise<BarcodeDetails | null> }

let provider: BarcodeProvider | null = null;
export const useBarcodeProvider = (p: BarcodeProvider | null) => { provider = p; };

/** A suggestion to review, never saved by itself. A service that is slow or down does not hold up adding the item. */
export async function lookUpBarcode(code: string) {
  if (!provider) return { available: false, suggestion: null };
  const slow = new Promise<null>((r) => setTimeout(r, 4_000, null).unref());
  const details = await Promise.race([provider.find(code), slow]).catch(() => null);
  return { available: true, suggestion: details && { ...details, source: provider.name } };
}
