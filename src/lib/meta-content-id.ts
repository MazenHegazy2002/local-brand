import { PLATFORM_URL } from '@/lib/constants';

/**
 * The ID Meta uses to match pixel events to items in the product catalog.
 *
 * The catalog feed (/api/products/meta-feed) uses the product page URL as the
 * item ID, falling back to the product ID when the encoded URL is longer than
 * Meta's 100 character limit. Pixel and Conversions API events must send the
 * exact same ID, or catalog ads and retargeting can't tie a view, add to cart
 * or purchase back to a product.
 */
export function metaContentId(
  product: { id: string; slug?: string | null },
  baseUrl: string = PLATFORM_URL
): string {
  const link = `${baseUrl.replace(/\/+$/, '')}/product/${product.slug || product.id}`;
  return encodeURI(link).length <= 100 ? link : product.id;
}
