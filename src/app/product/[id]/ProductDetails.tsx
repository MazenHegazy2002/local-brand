'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCartStore } from '@/lib/cartStore';
import { useLanguage } from '@/providers/LanguageContext';
import WishlistButton from '@/components/WishlistButton';
import { RatingStars } from '@/components/ui/RatingStars';
import { useToast } from '@/components/ui';
import { ProductImage, Tag } from '@/types';
import { ShareButton } from '@/components/ShareButton';
import { ReportButton } from '@/components/ReportButton';
import { CountdownTimer } from '@/components/ui/CountdownTimer';
import { getSwatchStyle } from '@/lib/colors';
import { trackViewContent } from '@/lib/pixel-events';
import { metaContentId } from '@/lib/meta-content-id';

// Category slugs / name fragments that qualify for the Virtual Try-On button
const TRYON_CATEGORY_SLUGS = ['men', 'women'];
function isTryOnCategory(category: { slug?: string; name?: string } | null | undefined): boolean {
  if (!category) return false;
  const slug = (category.slug ?? '').toLowerCase();
  const name = (category.name ?? '').toLowerCase();
  return TRYON_CATEGORY_SLUGS.some(k => slug.includes(k) || name.includes(k));
}

export default function ProductDetails({
  product,
  virtualTryOnEnabled = false,
}: {
  product: any;
  virtualTryOnEnabled?: boolean;
}) {
  const { tr } = useLanguage();
  const { t, lang } = useLanguage();
  const isAr = lang === 'ar';
  const router = useRouter();
  const addItem = useCartStore(s => s.addItem);

  const productTitle = isAr && product.titleAr ? product.titleAr : product.title;
  const productDescription =
    isAr && product.descriptionAr ? product.descriptionAr : product.description;

  const images = React.useMemo(() => product.images || [], [product.images]);
  const primaryImage =
    images.find((i: ProductImage) => i.isPrimary)?.url || images[0]?.url || '/placeholder.png';

  const variants = React.useMemo(() => product.variants || [], [product.variants]);
  const hasVariants = variants.length > 0;

  const reviews = product.reviews || [];
  const reviewCount = reviews.length;
  const avgRating =
    reviewCount > 0
      ? reviews.reduce((sum: number, r: any) => sum + (r.rating || 0), 0) / reviewCount
      : 0;

  // ── Color & Size Parsing Logic ──
  // Supports both old format { "color":"Red","size":"M" } and new format { "color":"Red","sizes":["S","M","L"] }
  const parsedVariants = React.useMemo(() => {
    return (variants || []).flatMap((v: any) => {
      let color = '';
      let rawSizes: string[] = [];
      let singleSize = '';
      try {
        const attrs = JSON.parse(v.attributes || '{}');
        color = String(attrs.color || attrs.Color || '').trim();

        // New seller products store sizes as an array; old seeded data uses singular "size"
        if (Array.isArray(attrs.sizes) && attrs.sizes.length > 0) {
          rawSizes = attrs.sizes.map((s: any) => String(s).trim()).filter(Boolean);
        } else if (attrs.size || attrs.Size) {
          singleSize = String(attrs.size || attrs.Size || '').trim();
        }
      } catch (_e) {
        // Robust fallback for title-encoded layouts e.g. "Red - M"
        if (v.title && v.title.includes('-')) {
          const parts = v.title.split('-').map((p: string) => p.trim());
          if (parts.length >= 2) {
            color = parts[0];
            singleSize = parts[1];
          }
        }
      }

      // Fallback: use variant title as color name when attrs.color is missing
      if (!color && v.title) {
        color = v.title;
      }

      // Expand a variant with a sizes array into one virtual entry per size so the
      // existing deduplication + selection logic works without changes downstream.
      if (rawSizes.length > 0) {
        return rawSizes.map((sz: string) => ({ ...v, color, size: sz }));
      }
      return [{ ...v, color, size: singleSize }];
    });
  }, [variants]);

  // Extract unique color entities
  const uniqueColors = React.useMemo(() => {
    const colorMap = new Map<string, { variant: any; colorName: string }>();
    parsedVariants.forEach((v: any) => {
      if (v.color) {
        const key = v.color.toLowerCase();
        // Prioritize in-stock variant if there are duplicate color entries
        if (!colorMap.has(key) || (!colorMap.get(key)!.variant.stockCount && v.stockCount)) {
          colorMap.set(key, { variant: v, colorName: v.color });
        }
      }
    });
    return Array.from(colorMap.values());
  }, [parsedVariants]);

  const hasColors =
    uniqueColors.length > 0 &&
    !uniqueColors.every((c: any) => {
      const lower = c.colorName.toLowerCase();
      return lower === 'standard' || lower === 'default' || lower === '';
    });

  const initialColor = hasColors && uniqueColors.length === 1 ? uniqueColors[0].colorName : '';

  // Image search mapping matching search criteria (variant explicit image -> regex url match -> index alignment)
  const getMatchedImageUrl = React.useCallback(
    (colorName: string) => {
      if (!colorName) return null;
      const lowerColor = colorName.toLowerCase().trim();

      // 1. Direct check on matching variant image / variant attributes
      const matchingColorItem = uniqueColors.find(
        c => c.colorName.toLowerCase().trim() === lowerColor
      );
      const variant = matchingColorItem?.variant;
      if (variant) {
        let vImg = (variant as any).image || (variant as any).imageUrl;
        if (!vImg && variant.attributes) {
          try {
            const attrs =
              typeof variant.attributes === 'string'
                ? JSON.parse(variant.attributes)
                : variant.attributes;
            vImg =
              attrs.image ||
              attrs.imageUrl ||
              attrs.img ||
              attrs.image_url ||
              (Array.isArray(attrs.images) && attrs.images[0]) ||
              null;
          } catch (_e) {}
        }
        if (vImg) return vImg;
      }

      // 2. Search product images array by regex/substring on URL
      if (images.length > 0) {
        const matched = images.find((img: ProductImage) => {
          const url = typeof img === 'string' ? img : img?.url || '';
          const urlLower = url.toLowerCase();
          const regex = new RegExp(`\\b${lowerColor}\\b|[-_]${lowerColor}[-_.]`, 'i');
          return regex.test(urlLower) || urlLower.includes(lowerColor);
        });
        const matchedUrl = typeof matched === 'string' ? matched : matched?.url;
        if (matchedUrl) return matchedUrl;

        // 3. Positional index match: if color #1 is selected and images length aligns, use image #1
        const colorIndex = uniqueColors.findIndex(
          c => c.colorName.toLowerCase().trim() === lowerColor
        );
        if (colorIndex >= 0 && colorIndex < images.length) {
          const target = images[colorIndex];
          const targetUrl = typeof target === 'string' ? target : target?.url;
          if (targetUrl) return targetUrl;
        }
      }

      return null;
    },
    [images, uniqueColors]
  );

  // ── Interactive Client States ──
  const [selectedColor, setSelectedColor] = useState<string>(initialColor);
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [activeImage, setActiveImage] = useState<string>(() => {
    const matchedImg = initialColor ? getMatchedImageUrl(initialColor) : null;
    return matchedImg || primaryImage;
  });
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  // Sync initial color image and reset scroll to top ONLY when product ID actually changes
  const prevProductIdRef = React.useRef(product.id);
  useEffect(() => {
    // Scroll to the very beginning of the product page
    if (typeof window !== 'undefined' && !window.location.hash && process.env.NODE_ENV !== 'test') {
      try {
        if (typeof window.scrollTo === 'function') {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        }
      } catch {}
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    }

    if (prevProductIdRef.current !== product.id) {
      prevProductIdRef.current = product.id;
      setSelectedColor(initialColor);
      setSelectedSize('');
      setQty(1);
      const matchedImg = initialColor ? getMatchedImageUrl(initialColor) : null;
      setActiveImage(matchedImg || primaryImage);
    }
  }, [product.id, primaryImage, initialColor, getMatchedImageUrl]);

  // Extract all unique sizes for selected color, or all sizes if no color is selected yet
  const sizesForColor = parsedVariants.filter(
    (v: any) =>
      !hasColors || !selectedColor || v.color.toLowerCase() === selectedColor.toLowerCase()
  );

  const uniqueSizes = Array.from(
    new Map(
      sizesForColor.filter((v: any) => v.size).map((v: any) => [v.size.toLowerCase(), v.size])
    ).values()
  ) as string[];
  const hasSizes = uniqueSizes.length > 0;

  // Auto-select the only available size so the user doesn't have to pick manually
  useEffect(() => {
    if (uniqueSizes.length === 1 && !selectedSize) {
      setSelectedSize(uniqueSizes[0]);
    }
  }, [uniqueSizes.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dynamic color selection handler
  const galleryRef = React.useRef<HTMLDivElement>(null);
  const swipeStartX = React.useRef<number | null>(null);

  const handleColorSelect = (colorName: string, updateImage = true) => {
    setSelectedColor(colorName);
    if (updateImage) {
      // Bring the photo back into view when the buyer picks a color further down the page.
      const gallery = galleryRef.current;
      if (gallery && gallery.getBoundingClientRect().top < 80) {
        gallery.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
      const matchedImg = getMatchedImageUrl(colorName);
      if (matchedImg) {
        setActiveImage(matchedImg);
      }
    }

    // Auto-reset size if it doesn't exist for the new color
    const newSizes = parsedVariants.filter(
      (v: any) => v.color.toLowerCase() === colorName.toLowerCase()
    );
    const sizeExists = newSizes.some(
      (v: any) => v.size.toLowerCase() === selectedSize.toLowerCase()
    );
    if (!sizeExists) {
      setSelectedSize('');
    }
  };

  // Thumbnail click handler: switches active preview and syncs assigned color
  const handleThumbnailClick = (imgUrl: string, index: number) => {
    setActiveImage(imgUrl);

    if (!hasColors) return;

    const lowerUrl = (imgUrl || '').toLowerCase();

    // 1. Direct match with variant image / attributes
    const variantMatch = uniqueColors.find(({ variant }) => {
      let vImg = (variant as any).image || (variant as any).imageUrl;
      let vImgs: string[] = [];
      if (variant.attributes) {
        try {
          const attrs =
            typeof variant.attributes === 'string'
              ? JSON.parse(variant.attributes)
              : variant.attributes;
          vImg = vImg || attrs.image || attrs.imageUrl || attrs.img || attrs.image_url;
          if (Array.isArray(attrs.images)) {
            vImgs = attrs.images;
          }
        } catch (_e) {}
      }
      return (
        (vImg && (vImg === imgUrl || vImg.toLowerCase() === lowerUrl)) ||
        vImgs.some(u => u === imgUrl || u.toLowerCase() === lowerUrl)
      );
    });

    if (variantMatch) {
      handleColorSelect(variantMatch.colorName, false);
      return;
    }

    // 2. Regex / substring match on URL
    const urlMatch = uniqueColors.find(({ colorName }) => {
      const lowerColor = colorName.toLowerCase().trim();
      if (!lowerColor) return false;
      const regex = new RegExp(`\\b${lowerColor}\\b|[-_]${lowerColor}[-_.]`, 'i');
      return regex.test(lowerUrl) || lowerUrl.includes(lowerColor);
    });

    if (urlMatch) {
      handleColorSelect(urlMatch.colorName, false);
      return;
    }

    // 3. Positional index match if index aligns with uniqueColors
    if (uniqueColors[index]) {
      handleColorSelect(uniqueColors[index].colorName, false);
    }
  };

  // Active calculated variant
  const activeVariant =
    parsedVariants.find((v: any) => {
      const matchesColor = !hasColors || v.color.toLowerCase() === selectedColor.toLowerCase();
      const matchesSize = !hasSizes || v.size.toLowerCase() === selectedSize.toLowerCase();
      return matchesColor && matchesSize;
    }) || null;

  // Fallback variant when only 1 tier option exists
  const fallbackVariant = !hasColors && !hasSizes && variants.length > 0 ? variants[0] : null;

  const resolvedVariant = activeVariant || fallbackVariant;

  // Real-time stock status calculations
  const totalStockCount = variants.reduce((acc: number, v: any) => acc + v.stockCount, 0);
  const availableStock = resolvedVariant
    ? resolvedVariant.stockCount
    : hasColors && selectedColor
      ? parsedVariants
          .filter((v: any) => v.color.toLowerCase() === selectedColor.toLowerCase())
          .reduce((acc: number, v: any) => acc + v.stockCount, 0)
      : totalStockCount;

  const isFlashSaleActive =
    product.flashSalePrice !== null &&
    product.flashSalePrice !== undefined &&
    (!product.flashSaleStartsAt || new Date(product.flashSaleStartsAt) <= new Date()) &&
    (!product.flashSaleEndsAt || new Date(product.flashSaleEndsAt) > new Date());

  // Dynamic pricing matching state
  const activePrice = isFlashSaleActive
    ? (product.flashSalePrice ?? product.basePrice)
    : (resolvedVariant?.price ??
      (hasColors && selectedColor
        ? parsedVariants.find((v: any) => v.color.toLowerCase() === selectedColor.toLowerCase())
            ?.price
        : null) ??
      product.basePrice);

  const { toast } = useToast();

  // ViewContent pixel event, once per product page. The ID matches the catalog
  // feed so Meta can tie the view to the catalog item.
  const viewedProductRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (viewedProductRef.current === product.id) return;
    viewedProductRef.current = product.id;
    trackViewContent({
      id: metaContentId(product),
      title: product.title,
      price: Number(activePrice) || 0,
      category: product.category?.name,
    });
  }, [product, activePrice]);

  const handleAddToCart = () => {
    if (hasColors && !selectedColor) {
      toast({
        title: t('SelectColorFirst'),
        variant: 'error',
      });
      return;
    }
    if (hasSizes && !selectedSize) {
      toast({
        title: t('SelectSizeFirst'),
        variant: 'error',
      });
      return;
    }

    const variantId = resolvedVariant?.id || product.id;
    const sizeVal = selectedSize || undefined;
    const colorVal = selectedColor || undefined;
    const compositeId = `${variantId}-${sizeVal || ''}-${colorVal || ''}`;

    addItem({
      id: compositeId,
      variantId,
      name: productTitle,
      price: activePrice,
      qty,
      image: activeImage || primaryImage,
      selectedSize: sizeVal,
      selectedColor: colorVal,
      contentId: metaContentId(product),
    });
    setAdded(true);
    setTimeout(() => setAdded(false), 1200);
  };

  const imageUrls: string[] = images.map((img: ProductImage | string) =>
    typeof img === 'string' ? img : img.url
  );
  const activeIndex = Math.max(imageUrls.indexOf(activeImage), 0);

  const showImage = (step: number) => {
    if (imageUrls.length < 2) return;
    const next = (activeIndex + step + imageUrls.length) % imageUrls.length;
    handleThumbnailClick(imageUrls[next], next);
  };

  const handleSwipeEnd = (endX: number) => {
    if (swipeStartX.current === null) return;
    const distance = endX - swipeStartX.current;
    swipeStartX.current = null;
    if (Math.abs(distance) < 40) return;
    // Swiping toward the reading start moves forward, so the direction flips in RTL.
    const forward = isAr ? distance > 0 : distance < 0;
    showImage(forward ? 1 : -1);
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 md:p-10 shadow-sm border border-gray-100 dark:border-slate-800 flex flex-col md:flex-row gap-8 lg:gap-16">
      {/* ── Left Column: Media Showcase ── */}
      <div className="w-full md:w-1/2">
        <div
          ref={galleryRef}
          onTouchStart={e => (swipeStartX.current = e.touches[0].clientX)}
          onTouchEnd={e => handleSwipeEnd(e.changedTouches[0].clientX)}
          onMouseDown={e => (swipeStartX.current = e.clientX)}
          onMouseUp={e => handleSwipeEnd(e.clientX)}
          className="relative scroll-mt-24 touch-pan-y select-none aspect-square bg-slate-50 dark:bg-slate-800/50 rounded-xl overflow-hidden border border-gray-100 dark:border-slate-800 mb-4 relative group"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={activeImage}
            alt={productTitle}
            className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
            fetchPriority="high"
            loading="eager"
            draggable={false}
          />
          {imageUrls.length > 1 && (
            <>
              <button
                type="button"
                aria-label={tr('Previous')}
                onClick={() => showImage(-1)}
                className="absolute start-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-slate-800 shadow flex items-center justify-center font-black"
              >
                <span className="rtl:rotate-180">‹</span>
              </button>
              <button
                type="button"
                aria-label={tr('Next')}
                onClick={() => showImage(1)}
                className="absolute end-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-slate-800 shadow flex items-center justify-center font-black"
              >
                <span className="rtl:rotate-180">›</span>
              </button>
              <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1.5">
                {imageUrls.map((url, i) => (
                  <span
                    key={url + i}
                    className={`w-2 h-2 rounded-full ${i === activeIndex ? 'bg-[#1e3b8a]' : 'bg-white/80'}`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Gallery Thumbnails */}
        {images.length > 1 && (
          <div className="flex flex-wrap gap-3">
            {images.map((img: ProductImage, i: number) => {
              const imgUrl = typeof img === 'string' ? img : img.url;
              const isActive = activeImage === imgUrl;
              return (
                <button
                  key={(img as any).id || i}
                  type="button"
                  onClick={() => handleThumbnailClick(imgUrl, i)}
                  className={`w-20 h-20 rounded-lg bg-slate-50 dark:bg-slate-800/50 border p-1 overflow-hidden transition-all duration-300 transform hover:scale-105 ${
                    isActive
                      ? 'border-[#1e3b8a] dark:border-[#6b8ff5] ring-2 ring-[#1e3b8a]/20'
                      : 'border-gray-200 dark:border-slate-700 hover:border-gray-300 dark:hover:border-slate-600'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imgUrl}
                    className="w-full h-full object-cover rounded"
                    alt={`${productTitle} gallery thumbnail ${i + 1}`}
                    loading="lazy"
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Right Column: Configuration & Details ── */}
      <div className="w-full md:w-1/2 flex flex-col justify-start">
        {/* Brand redirect + verification badge + Share */}
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <Link
              href={`/brand/${(product.seller?.storeName || product.brand || 'brandy-store').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
              className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest hover:text-[#534AB7] dark:hover:text-[#6b8ff5] transition-colors"
            >
              {product.seller?.storeName || product.brand || tr('Brandyy Store')}
            </Link>
            {(product.seller as { status?: string }).status === 'ACTIVE' && (
              <span
                title={tr('Verified seller on Brandyy')}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#534AB7]/10 text-[#534AB7] dark:bg-[#534AB7]/20 dark:text-[#6b8ff5] rounded text-[10px] font-bold uppercase tracking-wide"
              >
                <svg className="w-3 h-3" viewBox="0 0 20 20" fill="currentColor">
                  <path
                    fillRule="evenodd"
                    d="M6.267 3.455a3.066 3.066 0 001.745-.723 3.066 3.066 0 013.976 0 3.066 3.066 0 001.745.723 3.066 3.066 0 012.812 2.812c.051.643.304 1.254.723 1.745a3.066 3.066 0 010 3.976 3.066 3.066 0 00-.723 1.745 3.066 3.066 0 01-2.812 2.812 3.066 3.066 0 00-1.745.723 3.066 3.066 0 01-3.976 0 3.066 3.066 0 00-1.745-.723 3.066 3.066 0 01-2.812-2.812 3.066 3.066 0 00-.723-1.745 3.066 3.066 0 010-3.976 3.066 3.066 0 00.723-1.745 3.066 3.066 0 012.812-2.812zm7.44 5.252a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  />
                </svg>
                {tr('Verified')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <ShareButton
              productId={product.id}
              productName={productTitle}
              productSlug={product.slug}
            />
            <ReportButton productId={product.id} productName={productTitle} />
          </div>
        </div>

        {/* Title */}
        <h1 className="text-3xl lg:text-4xl font-black text-slate-900 dark:text-slate-50 leading-tight mb-2">
          {productTitle}
        </h1>

        {/* Rating Stars */}
        <div className="flex items-center gap-2 mb-4">
          <RatingStars value={avgRating} readOnly size="md" />
          <span className="text-sm font-semibold text-slate-650 dark:text-slate-400">
            {reviewCount > 0
              ? `${avgRating.toFixed(1)} (${reviewCount} ${t('Reviews') || 'reviews'})`
              : `0.0 (${t('NoReviewsYet') || 'No reviews yet'})`}
          </span>
        </div>

        {/* Dynamic Price & In-stock Indicators */}
        <div className="flex items-center gap-4 mb-6 flex-wrap">
          <div className="text-3xl font-black text-[#534AB7] dark:text-[#6b8ff5]">
            {activePrice.toLocaleString()} {t('EGP') || tr('EGP')}
          </div>

          <div
            className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
              availableStock > 5
                ? 'bg-green-50 dark:bg-green-950/20 text-green-700 dark:text-green-400 border-green-200 dark:border-green-900/50'
                : availableStock > 0
                  ? 'bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/50'
                  : 'bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-400 border-red-200 dark:border-red-900/50'
            }`}
          >
            {availableStock > 0 ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 dark:bg-green-400 animate-pulse" />
                {t('InStock') || tr('In Stock')} ({availableStock} {t('Left') || tr('Left')})
              </>
            ) : (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                {t('OutOfStock') || tr('Out of Stock')}
              </>
            )}
          </div>
        </div>

        {/* Flash Sale Banner & Countdown */}
        {isFlashSaleActive && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/50 rounded-xl">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <span className="inline-block bg-red-650 text-white text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded mb-1 animate-pulse">
                  {tr('⚡ Flash Sale')}
                </span>
                <div className="text-xs text-red-700 dark:text-red-400 font-semibold">
                  {tr('Original Price:')}{' '}
                  <span className="line-through">
                    {product.basePrice.toLocaleString()} {tr('EGP')}
                  </span>
                </div>
              </div>
              {product.flashSaleEndsAt && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    {tr('Ends in:')}
                  </span>
                  <CountdownTimer
                    targetDate={
                      product.flashSaleEndsAt instanceof Date
                        ? product.flashSaleEndsAt.toISOString()
                        : String(product.flashSaleEndsAt)
                    }
                    compact
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Low Stock Urgency Banner */}
        {availableStock > 0 && availableStock <= 5 && (
          <div className="mb-6 p-3.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-250 dark:border-amber-900/50 text-amber-850 dark:text-amber-400 text-xs font-bold rounded-xl flex items-center gap-2.5 animate-pulse">
            <span className="text-sm">⚠️</span> {tr('Low Stock! Only')} {availableStock}{' '}
            {tr('items left in stock.')}
          </div>
        )}

        {/* ── Variant Pickers (Client-side interactive swatches & sizing) ── */}
        <div className="space-y-6 mb-8">
          {/* Colors Circular Picker */}
          {hasColors && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  {tr('Colors')}
                </span>
                <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                  {selectedColor}
                </span>
              </div>
              <div className="flex flex-wrap gap-2.5 items-center">
                {uniqueColors.map(({ variant, colorName }) => {
                  const isSelected = selectedColor.toLowerCase() === colorName.toLowerCase();
                  const swatchStyle = getSwatchStyle(colorName);

                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => handleColorSelect(colorName)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-2 ${
                        isSelected
                          ? 'border-[#1e3b8a] bg-blue-50/80 text-[#1e3b8a] ring-2 ring-[#1e3b8a]/20 shadow-sm'
                          : 'border-gray-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-gray-300'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full border-2 border-slate-300 shadow-sm shrink-0"
                        style={swatchStyle}
                      />
                      {colorName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Size pill buttons */}
          {hasSizes && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  {tr('Size')}
                </span>
                {selectedSize && (
                  <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                    {selectedSize}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {uniqueSizes.map(sizeName => {
                  const sizeVariant = parsedVariants.find(
                    (v: any) =>
                      v.size.toLowerCase() === sizeName.toLowerCase() &&
                      (!hasColors ||
                        !selectedColor ||
                        v.color.toLowerCase() === selectedColor.toLowerCase())
                  );
                  const isOutOfStock = !sizeVariant || sizeVariant.stockCount === 0;
                  const isSelected = selectedSize.toLowerCase() === sizeName.toLowerCase();

                  return (
                    <button
                      key={sizeName}
                      type="button"
                      disabled={isOutOfStock}
                      onClick={() => setSelectedSize(sizeName)}
                      className={`min-w-[44px] h-10 px-3 rounded-lg border text-sm font-bold transition-all duration-200 transform hover:scale-105 active:scale-95 ${
                        isOutOfStock
                          ? 'border-gray-200 dark:border-slate-700 text-gray-300 dark:text-slate-600 cursor-not-allowed line-through'
                          : isSelected
                            ? 'border-[#534AB7] bg-[#534AB7] text-white shadow-md shadow-[#534AB7]/30 scale-105'
                            : 'border-gray-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-[#534AB7] hover:text-[#534AB7] dark:hover:border-[#6b8ff5] dark:hover:text-[#6b8ff5]'
                      }`}
                    >
                      {sizeName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── Quantity Picker & Cart Call-To-Action ── */}
        <div className="flex flex-col sm:flex-row items-stretch gap-4">
          {/* Quantity */}
          <div className="flex items-center justify-between border border-gray-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800/40 px-2.5 h-12 w-full sm:w-32">
            <button
              onClick={() => setQty(Math.max(1, qty - 1))}
              disabled={availableStock === 0}
              className="w-8 h-8 rounded shrink-0 flex items-center justify-center text-gray-500 dark:text-slate-400 hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors text-xl font-semibold disabled:opacity-30"
            >
              −
            </button>
            <div className="font-bold text-slate-900 dark:text-slate-100 w-full text-center">
              {qty}
            </div>
            <button
              onClick={() => setQty(Math.min(availableStock, qty + 1))}
              disabled={availableStock === 0 || qty >= availableStock}
              className="w-8 h-8 rounded shrink-0 flex items-center justify-center text-gray-500 dark:text-slate-400 hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors text-xl font-semibold disabled:opacity-30"
            >
              +
            </button>
          </div>

          {/* Add to cart */}
          <button
            onClick={handleAddToCart}
            data-track="add-to-cart"
            disabled={added || availableStock === 0}
            className={`flex-1 h-12 rounded-xl font-black text-sm tracking-wider uppercase transition-all shadow-sm flex items-center justify-center gap-2 ${
              added
                ? 'bg-green-500 text-white shadow-green-500/20'
                : availableStock === 0
                  ? 'bg-gray-300 dark:bg-slate-800 text-gray-500 dark:text-slate-500 cursor-not-allowed shadow-none'
                  : 'bg-[#534AB7] hover:bg-[#433b9c] dark:bg-[#2563eb] dark:hover:bg-[#1d4ed8] text-white shadow-[#534AB7]/20'
            }`}
          >
            {added ? (
              <>{t('AddedToCart') || tr('Added ✓')}</>
            ) : availableStock === 0 ? (
              <>{t('OutOfStock') || tr('Out of Stock')}</>
            ) : (
              <>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="9" cy="21" r="1" />
                  <circle cx="20" cy="21" r="1" />
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                </svg>
                {t('AddToCart') || tr('Add to Cart')}
              </>
            )}
          </button>

          {/* Wishlist Icon Overlay */}
          <div className="flex-shrink-0 flex items-center justify-center">
            <WishlistButton
              product={{
                id: product.id,
                title: productTitle,
                name: productTitle,
                basePrice: product.basePrice,
                price: activePrice,
                image: activeImage || primaryImage,
              }}
              className="!w-12 !h-12 !bg-white dark:!bg-slate-800 border border-gray-200 dark:border-slate-700 hover:!bg-gray-50 dark:hover:!bg-slate-700/60"
            />
          </div>
        </div>

        {/* ── Virtual Try-On button (AI plugin, men/women categories only) ── */}
        {virtualTryOnEnabled && isTryOnCategory(product.category) && (
          <button
            onClick={() => {
              const params = new URLSearchParams({
                product_image: activeImage || primaryImage,
                title: productTitle,
                ...(selectedColor ? { color: selectedColor } : {}),
              });
              router.push(`/virtual-tryon?${params.toString()}`);
            }}
            className="mt-3 w-full h-12 rounded-xl font-black text-sm tracking-wider uppercase transition-all flex items-center justify-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-lg shadow-violet-500/20 active:scale-95"
          >
            <span className="text-base">✨</span>
            {tr('Try It On — AI Fitting Room')}
          </button>
        )}

        {/* Description */}
        <p className="text-slate-600 dark:text-slate-350 leading-relaxed mt-8 mb-6 whitespace-pre-line">
          {productDescription}
        </p>

        {/* SKU/UPC code indicator */}
        {(variants.some((v: any) => v.sku) || variants.some((v: any) => v.upc)) && (
          <div className="mb-8 text-[11px] text-gray-400 dark:text-slate-500 font-mono flex flex-wrap gap-x-4 gap-y-1 bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-lg border border-gray-100 dark:border-slate-800/80">
            {resolvedVariant?.sku && (
              <span>
                {tr('SKU:')} {resolvedVariant.sku}
              </span>
            )}
            {!resolvedVariant?.sku && variants[0]?.sku && (
              <span>
                {tr('SKU:')} {variants[0].sku}
              </span>
            )}
            {resolvedVariant?.upc && (
              <span>
                {tr('UPC:')} {resolvedVariant.upc}
              </span>
            )}
            {!resolvedVariant?.upc && variants[0]?.upc && (
              <span>
                {tr('UPC:')} {variants[0].upc}
              </span>
            )}
          </div>
        )}

        {/* Global stock overview */}
        {hasVariants && (
          <div className="text-[11px] text-slate-400 dark:text-slate-500 font-semibold mt-4 text-center sm:text-start">
            {tr('Total available:')} {totalStockCount} {tr('units across all options')}
          </div>
        )}

        {/* Guarantee */}
        <div className="mt-8 bg-slate-50 dark:bg-slate-800/40 border border-gray-100 dark:border-slate-800 rounded-xl p-4 flex gap-4">
          <div className="w-10 h-10 shrink-0 bg-[#eef3f7] dark:bg-slate-700/60 text-[#534AB7] dark:text-[#6b8ff5] rounded-full flex items-center justify-center">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
          <div>
            <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm mb-1">
              🛡️ {t('BrandyGuarantee') || tr('14-Day Escrow Protection')}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t('GuaranteeText') ||
                tr(
                  'Every product is authenticated. Your payment is safely held in escrow for 14 days post-delivery to guarantee product quality, authenticity, and stress-free returns.'
                )}
            </p>
          </div>
        </div>

        {/* Tags */}
        {product.tags && product.tags.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-6">
            {product.tags.map((tag: Tag) => (
              <span
                key={tag.id}
                className="text-xs font-semibold text-slate-500 dark:text-slate-400 border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1 rounded-full animate-fade-in"
              >
                #{isAr && tag.nameAr ? tag.nameAr : tag.name}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
