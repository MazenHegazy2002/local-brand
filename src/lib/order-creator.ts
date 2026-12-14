// Internal order-creation helper used by:
//   - The `createOrder` server action (the user-facing path that derives
//     `userId` from the NextAuth session).
//   - The PaySky callback (which derives `userId` from the verified
//     `paysky:pending:<MerchantReference>` Redis record so it doesn't have
//     to require a fresh session cookie — the SecureHash already proves the
//     merchant ref came from us).
//
// Splitting this out lets server-to-server callers create an order
// "as" a user without a cookie. The user-facing action stays the only
// path that consults `getServerSession`.

import { prisma } from '@/lib/prisma';
import {
  OrderStatus,
  OrderItemStatus,
  DiscountType,
  PaymentStatus,
  PaymentMethod,
} from '@/generated/client';
import { MAX_DISCOUNT_PCT, LOYALTY_POINT_VALUE } from '@/lib/constants';
import { createOrderSchema } from '@/lib/validation';
import { getSetting } from '@/lib/admin-settings-registry';

/** Placeholder email domain for customers added through manual orders. */
export const MANUAL_EMAIL_DOMAIN = '@manual.brandyy.shop';

export interface CreateOrderResult {
  success?: boolean;
  orderId?: string;
  error?: string;
  quote?: {
    subtotal: number;
    discountAmount: number;
    pointsRedeemed: number;
    vatAmount: number;
    shippingFee: number;
    total: number;
  };
}

export async function createOrderForUser(
  userId: string | null,
  formData: unknown,
  /** referralSlug read from the `brandy_ref` cookie by the server action (Task 32) */
  referralSlug?: string | null,
  /** quoteOnly: compute the totals and return them without creating the order */
  opts: {
    quoteOnly?: boolean;
    /** Order entered by hand by an admin / co-admin (e.g. from WhatsApp). */
    manual?: { source: string; createdById: string };
  } = {}
): Promise<CreateOrderResult> {
  try {
    // ── 0. Guard Read-Only Mode ───────────────────────────────────────────────
    const isReadOnly = await getSetting<boolean>('READ_ONLY_MODE');
    if (isReadOnly) {
      return {
        error:
          'Checkout is temporarily paused because the store is in read-only mode. Please try again later.',
      };
    }

    // ── 1. Validate Input ─────────────────────────────────────────────────────
    const validated = createOrderSchema.safeParse(formData);
    if (!validated.success) {
      return { error: 'Invalid input data' };
    }

    const {
      items: cartItemsInput,
      addressId,
      guestEmail,
      shippingAddress,
      couponCode,
      promoCode,
      paymentMethod,
      paymentSenderDetail,
      paymentReference,
      paymentReceiptUrl,
      orderNotes,
      giftWrapping,
    } = validated.data;
    let pointsRedeemed = validated.data.pointsRedeemed ?? 0;

    if (!userId && !guestEmail) {
      return { error: 'Unauthorized. Please log in or provide guest email.' };
    }

    let buyerContact: { name: string | null; phone: string | null } | null = null;
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, name: true, phone: true },
      });
      if (user) buyerContact = { name: user.name, phone: user.phone };
      if (user && user.role !== 'BUYER') {
        return {
          error:
            'Only customer accounts can place orders. Seller, Admin, and Affiliate accounts cannot purchase products.',
        };
      }
    }

    // ── 2. Resolve shipping address ───────────────────────────────────────────
    const address = addressId
      ? await prisma.address.findUnique({ where: { id: addressId } })
      : null;

    if (addressId && !address) return { error: 'Address not found' };

    const resolvedAddress = address
      ? {
          // Saved addresses carry no contact fields, so take them from the account.
          fullName: buyerContact?.name || undefined,
          phone: buyerContact?.phone || undefined,
          street: address.street,
          city: address.city,
          governorate: address.governorate,
          postalCode: address.postalCode || undefined,
          country: address.country,
        }
      : shippingAddress
        ? {
            ...shippingAddress,
            fullName: shippingAddress.fullName || buyerContact?.name || undefined,
            phone: shippingAddress.phone || buyerContact?.phone || undefined,
          }
        : null;

    if (!resolvedAddress) {
      return { error: 'A shipping address is required to place an order.' };
    }

    // Guests have no saved profile, so every contact and delivery field must be filled in.
    if (!userId) {
      const a = resolvedAddress as Record<string, unknown>;
      const filled = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
      const phoneDigits = String(a.phone ?? '').replace(/\D/g, '');
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(guestEmail).trim()) ||
        !filled(a.fullName) ||
        phoneDigits.length < 10 ||
        !filled(a.street) ||
        !filled(a.city) ||
        !filled(a.governorate)
      ) {
        return {
          error:
            'Please fill in your name, phone, email, address, city and governorate to place your order.',
        };
      }
    }

    // Persist the guest contact email inside the address snapshot too, so
    // admin/seller views that already render the snapshot pick it up for free.
    const addressSnapshot = userId ? resolvedAddress : { ...resolvedAddress, email: guestEmail };

    // Merge any duplicate cart items matching the same (variantId, selectedSize, selectedColor)
    const mergedCartItems: Array<{
      variantId: string;
      quantity: number;
      selectedSize?: string;
      selectedColor?: string;
    }> = [];

    for (const item of cartItemsInput) {
      const existing = mergedCartItems.find(
        m =>
          m.variantId === item.variantId &&
          (m.selectedSize || null) === (item.selectedSize || null) &&
          (m.selectedColor || null) === (item.selectedColor || null)
      );
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        mergedCartItems.push({ ...item });
      }
    }

    // Batch fetch all needed variants to avoid N+1 queries
    const variantIds = Array.from(new Set(mergedCartItems.map(item => item.variantId)));
    const variants = await prisma.productVariant.findMany({
      where: { id: { in: variantIds } },
      include: { product: { include: { seller: true } } },
    });
    const variantMap = new Map(variants.map(v => [v.id, v]));

    let subtotal = 0;
    let totalWeightGrams = 0;
    // One parcel per seller, shipped from the seller's governorate.
    const parcels = new Map<string, { originGovernorate: string | null; weightGrams: number }>();
    const orderItemsData: Array<{
      variantId: string;
      productTitleSnapshot: string;
      sellerNameSnapshot: string;
      priceAtPurchase: number;
      quantity: number;
      status: OrderItemStatus;
      selectedSize?: string | null;
      selectedColor?: string | null;
    }> = [];

    for (const itemInput of mergedCartItems) {
      const variant = variantMap.get(itemInput.variantId);

      if (!variant) {
        return {
          error:
            'One or more items in your cart are no longer available. Please refresh your cart and try again.',
        };
      }
      // Guard: reject deleted or unpublished products server-side
      if (
        variant.product.deletedAt ||
        !variant.product.published ||
        variant.product.seller?.status !== 'ACTIVE'
      ) {
        return {
          error: `"${variant.product.title}" is no longer available. Please remove it from your cart.`,
        };
      }
      if (variant.stockCount < itemInput.quantity) {
        return { error: `Out of stock: ${variant.product.title}` };
      }

      // Use active flash-sale price when applicable, else variant/base price
      const now = new Date();
      const flashActive =
        variant.product.flashSalePrice != null &&
        variant.product.flashSaleEndsAt != null &&
        variant.product.flashSaleEndsAt > now;
      const price = flashActive
        ? (variant.product.flashSalePrice as number)
        : variant.price || variant.product.basePrice;
      const lineTotal = price * itemInput.quantity;
      subtotal += lineTotal;

      // Accumulate weight
      const lineGrams = (variant.product.weightGrams ?? 500) * itemInput.quantity;
      totalWeightGrams += lineGrams;
      const parcel = parcels.get(variant.product.sellerId) ?? {
        originGovernorate: variant.product.seller?.governorate ?? null,
        weightGrams: 0,
      };
      parcel.weightGrams += lineGrams;
      parcels.set(variant.product.sellerId, parcel);

      orderItemsData.push({
        variantId: variant.id,
        productTitleSnapshot: variant.product.title,
        sellerNameSnapshot: variant.product.seller.storeName,
        priceAtPurchase: price,
        quantity: itemInput.quantity,
        status: OrderItemStatus.PENDING,
        selectedSize: itemInput.selectedSize || null,
        selectedColor: itemInput.selectedColor || null,
      });
    }

    // ── 3. Apply Coupon or Affiliate Promo ────────────────────────────────────
    let discountAmount = 0;
    let couponId: string | null = null;
    let couponUsageLimit: number | null = null;
    let affiliateId: string | null = null;
    let affiliateDiscountPct = 0;

    if (couponCode) {
      const coupon = await prisma.coupon.findUnique({
        where: { code: couponCode.trim().toUpperCase() },
      });
      if (coupon && coupon.isActive && coupon.expiryDate > new Date()) {
        const canUse = !coupon.usageLimit || coupon.usedCount < coupon.usageLimit;
        const minMet = !coupon.minOrderValue || subtotal >= coupon.minOrderValue;

        if (canUse && minMet) {
          couponId = coupon.id;
          couponUsageLimit = coupon.usageLimit ?? null;
          if (coupon.discountType === DiscountType.PERCENTAGE) {
            discountAmount = subtotal * (coupon.discountValue / 100);
            if (coupon.maxDiscount) discountAmount = Math.min(discountAmount, coupon.maxDiscount);
          } else {
            discountAmount = Math.min(coupon.discountValue, subtotal);
          }
        }
      }
    } else if (promoCode) {
      try {
        const { applyPromoToCheckout } = await import('@/lib/checkout-affiliate');
        const promoResult = await applyPromoToCheckout({
          promoCode,
          orderTotalEgp: subtotal,
          buyerId: userId || '',
        });
        if (promoResult.affiliateId) {
          discountAmount = promoResult.discountAmountEgp;
          affiliateId = promoResult.affiliateId;
          affiliateDiscountPct = promoResult.discountPct;
        }
      } catch (err) {
        console.error('Failed to apply affiliate promo code:', err);
      }
    }

    // ── Cookie-based referral attribution (Task 32) ───────────────────────────
    // If the buyer landed via a referral link (/ref/[slug]) and has not already
    // been attributed via a promo code, attribute the sale to the referrer.
    // No discount is given for referral-link attribution (the discount was the
    // incentive when they typed the code; the link is purely a tracking path).
    if (!affiliateId && referralSlug && userId) {
      try {
        const referrer = await prisma.affiliate.findUnique({
          where: { referralSlug: referralSlug.toUpperCase() },
        });
        if (referrer && referrer.status === 'ACTIVE') {
          affiliateId = referrer.id;
          // No discount for cookie-only attribution — buyer didn't enter a code
        }
      } catch (err) {
        console.error('Failed to resolve referral slug:', err);
      }
    }

    // Validate loyalty points if requested
    let pointsDiscount = 0;
    if (pointsRedeemed && pointsRedeemed > 0) {
      if (!userId) {
        return { error: 'Guests cannot redeem loyalty points.' };
      }
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { loyaltyPoints: true },
      });
      if (!user || user.loyaltyPoints < pointsRedeemed) {
        return { error: 'Insufficient loyalty points balance.' };
      }
      // Only burn the points that fit under the discount cap.
      const room = Math.max(0, subtotal * MAX_DISCOUNT_PCT - discountAmount);
      pointsRedeemed = Math.min(pointsRedeemed, Math.floor(room / LOYALTY_POINT_VALUE));
      pointsDiscount = pointsRedeemed * LOYALTY_POINT_VALUE;
    }

    // Hard cap: total discount must not exceed MAX_DISCOUNT_PCT of subtotal
    discountAmount = Math.min(discountAmount + pointsDiscount, subtotal * MAX_DISCOUNT_PCT);

    const subtotalAfterDiscount = Math.max(0, subtotal - discountAmount);
    const { getVatRate } = await import('@/lib/vat');
    const vatAmount = subtotalAfterDiscount * (await getVatRate());

    // Egypt Post price per seller parcel (seller's governorate -> customer's).
    const { getOrderShippingFee } = await import('@/lib/shipping-rates');
    let shippingFee = getOrderShippingFee(resolvedAddress.governorate, [...parcels.values()]);
    try {
      const { getSetting } = await import('@/lib/admin-settings-registry');
      const freeShippingEnabled = await getSetting<boolean>('FREE_SHIPPING_ENABLED');
      const freeShippingThreshold = await getSetting<number>('FREE_SHIPPING_THRESHOLD');
      if (freeShippingEnabled && subtotalAfterDiscount >= freeShippingThreshold) {
        shippingFee = 0;
      }
    } catch (err) {
      console.error('Failed to resolve dynamic free shipping settings:', err);
      const { FREE_SHIPPING_THRESHOLD } = await import('@/lib/shipping-rates');
      if (subtotalAfterDiscount >= FREE_SHIPPING_THRESHOLD) {
        shippingFee = 0;
      }
    }

    // Money is stored in EGP to the piastre; float sums like 751.931 must not reach the order.
    const finalTotal = Math.round((subtotalAfterDiscount + vatAmount + shippingFee) * 100) / 100;

    if (opts.quoteOnly) {
      return {
        quote: {
          subtotal,
          discountAmount,
          pointsRedeemed,
          vatAmount,
          shippingFee,
          total: finalTotal,
        },
      };
    }

    // ── 4. Execute Transaction ───────────────────────────────────────────────
    const order = await prisma.$transaction(async tx => {
      // Stock decrement
      for (const item of mergedCartItems) {
        const updated = await tx.productVariant.updateMany({
          where: { id: item.variantId, stockCount: { gte: item.quantity } },
          data: { stockCount: { decrement: item.quantity } },
        });
        if (updated.count === 0) throw new Error(`Stock error for variant ${item.variantId}`);
      }

      // Deduct loyalty points from buyer's profile if redeemed
      if (pointsRedeemed && pointsRedeemed > 0 && userId) {
        const updatedUser = await tx.user.updateMany({
          where: { id: userId, loyaltyPoints: { gte: pointsRedeemed } },
          data: { loyaltyPoints: { decrement: pointsRedeemed } },
        });
        if (updatedUser.count === 0) {
          throw new Error('Insufficient loyalty points balance.');
        }

        await tx.loyaltyTransaction.create({
          data: {
            userId,
            amount: -pointsRedeemed,
            type: 'REDEEMED_AT_CHECKOUT',
            description: `Redeemed ${pointsRedeemed} pts at checkout`,
          },
        });
      }

      const isManualTransfer = paymentMethod === 'INSTAPAY' || paymentMethod === 'VODAFONE_CASH';
      const newOrder = await tx.order.create({
        data: {
          userId,
          guestEmail: userId ? null : guestEmail,
          couponId,
          totalAmount: finalTotal,
          discountAmount,
          shippingFee,
          paymentMethod: paymentMethod as PaymentMethod,
          paymentStatus: PaymentStatus.UNPAID,
          paymentSenderDetail: paymentSenderDetail || null,
          paymentReference: paymentReference || null,
          paymentReceiptUrl: paymentReceiptUrl || null,
          // New orders wait for the seller (or an admin) to confirm them; online card
          // payments stay PENDING_PAYMENT until the gateway confirms.
          status:
            paymentMethod === 'CASH_ON_DELIVERY' ||
            isManualTransfer ||
            process.env.NODE_ENV === 'development'
              ? OrderStatus.PENDING
              : OrderStatus.PENDING_PAYMENT,
          shippingAddressSnapshot: JSON.stringify(addressSnapshot),
          orderNotes: orderNotes || null,
          giftWrapping: giftWrapping || false,
          ...(opts.manual
            ? { source: opts.manual.source, createdById: opts.manual.createdById }
            : {}),
          items: { create: orderItemsData },
        },
      });

      if (couponId) {
        const res = await tx.coupon.updateMany({
          where:
            couponUsageLimit == null
              ? { id: couponId }
              : { id: couponId, usedCount: { lt: couponUsageLimit } },
          data: { usedCount: { increment: 1 } },
        });
        if (res.count === 0) {
          throw new Error('Coupon usage limit reached');
        }
      }

      return newOrder;
    });

    // ── 5. Post-Order Actions ────────────────────────────────────────────────
    if (affiliateId) {
      try {
        const { recordAffiliateSale } = await import('@/lib/checkout-affiliate');
        await recordAffiliateSale({
          orderId: order.id,
          affiliateId,
          buyerId: userId || null,
          orderTotalBeforeDiscountEgp: subtotal,
          orderTotalAfterDiscountEgp: subtotalAfterDiscount,
          discountPct: affiliateDiscountPct,
          discountAmountEgp: discountAmount,
        });
      } catch (err) {
        console.error('Failed to record affiliate sale:', err);
      }
    }

    // ── Activate referrer bonus on joiner's first order ──────────────────
    if (userId) {
      try {
        // Check if this buyer is an affiliate who was referred by someone else
        const joinerAffiliate = await prisma.affiliate.findUnique({ where: { userId } });
        if (joinerAffiliate) {
          const referral = await prisma.affiliateReferral.findFirst({
            where: {
              newAffiliateId: joinerAffiliate.id,
              firstOrderTriggered: false,
              referrerBonusId: { not: null },
            },
          });
          if (referral?.referrerBonusId) {
            // Count completed orders for this user to confirm this is their first
            const prevOrders = await prisma.order.count({
              where: { userId, id: { not: order.id }, status: { not: 'CANCELLED' } },
            });
            if (prevOrders === 0) {
              await prisma.$transaction([
                prisma.affiliateBonus.update({
                  where: { id: referral.referrerBonusId },
                  data: { status: 'ACTIVE', activatedAt: new Date() },
                }),
                prisma.affiliateReferral.update({
                  where: { id: referral.id },
                  data: { firstOrderTriggered: true, firstOrderId: order.id },
                }),
              ]);
            }
          }
        }
      } catch (err) {
        console.error('Failed to activate referrer bonus:', err);
      }
    }

    // Note: Loyalty points are awarded when the order reaches DELIVERED status (see /api/orders/[id]/status).

    // Best-effort confirmation email. Failures here MUST NOT block the order.
    void (async () => {
      try {
        const m = await import('@/lib/email');
        const orderWithItems = await prisma.order.findUnique({
          where: { id: order.id },
          include: { items: true },
        });
        if (!orderWithItems) return;

        // The admin alert below must go out even if the customer email fails.
        try {
          if (userId) {
            const user = await prisma.user.findUnique({ where: { id: userId } });
            // Manual-order customers without a real email get a placeholder address.
            if (user?.email && !user.email.endsWith(MANUAL_EMAIL_DOMAIN)) {
              await m.sendEmail({
                to: user.email,
                subject: `Order Confirmation - ${order.id.slice(0, 8)}`,
                html: m.generateOrderConfirmationEmail(orderWithItems, user),
              });
            }
          } else if (guestEmail) {
            await m.sendEmail({
              to: guestEmail,
              subject: `Order Confirmation - ${order.id.slice(0, 8)}`,
              html: m.generateOrderConfirmationEmail(orderWithItems, null),
            });
          }
        } catch (customerEmailErr) {
          console.error('Order confirmation email failed:', customerEmailErr);
        }

        // Notify Admins of the new order
        try {
          const { notifyAdminNewOrder } = await import('@/lib/admin-registration-alerts');
          const customerName = resolvedAddress.fullName || 'Customer';
          const customerEmail = userId
            ? (await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))
                ?.email ||
              guestEmail ||
              'Unknown'
            : guestEmail || 'Guest';

          await notifyAdminNewOrder({
            orderId: order.id,
            totalAmount: order.totalAmount,
            paymentMethod: order.paymentMethod,
            customerName,
            customerEmail,
            itemCount: orderWithItems.items?.length || 0,
            shippingAddress: `${resolvedAddress.street || ''}, ${resolvedAddress.city || ''}`,
          });
        } catch (adminAlertErr) {
          console.error('Failed to notify admin of new order:', adminAlertErr);
        }

        // Sellers hear about it now for cash on delivery; prepaid orders wait for payment.
        const { notifySellersOfOrder } = await import('@/lib/seller-order-alerts');
        await notifySellersOfOrder(order.id);
      } catch (err) {
        console.error('Order confirmation email failed:', err);
      }
    })();

    // Best-effort WhatsApp confirmation message. Failures must not block the checkout thread.
    // Manual orders were already agreed with the customer, and they are not
    // website conversions, so they skip the confirmation bot and the ad events.
    if (!opts.manual)
      void (async () => {
        try {
          const { sendWhatsAppConfirmation } = await import('@/lib/whatsapp');
          const phone = resolvedAddress.phone;
          if (phone) {
            await sendWhatsAppConfirmation(order.id, phone);
          }
        } catch (err) {
          console.error('WhatsApp order confirmation dispatch failed:', err);
        }
      })();

    // Best-effort Server-Side Purchase Event (Meta CAPI & TikTok Events API for COD & Online)
    // Read the buyer's browser details now, while the request is still in scope.
    const browserContext = opts.manual
      ? {}
      : await (await import('@/lib/server-events')).readBrowserContext();
    if (!opts.manual)
      void (async () => {
        try {
          const { dispatchServerPurchaseEvents } = await import('@/lib/server-events');
          const { metaContentId } = await import('@/lib/meta-content-id');
          const orderWithItems = await prisma.order.findUnique({
            where: { id: order.id },
            include: {
              items: {
                include: {
                  variant: { select: { product: { select: { id: true, slug: true } } } },
                },
              },
            },
          });
          const userObj = userId
            ? await prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
            : null;
          const email = userObj?.email || guestEmail || undefined;

          await dispatchServerPurchaseEvents({
            orderId: order.id,
            totalAmount: order.totalAmount,
            currency: 'EGP',
            customerEmail: email,
            customerPhone: resolvedAddress.phone,
            ...browserContext,
            items: (orderWithItems?.items || []).map(i => ({
              // Same ID as the catalog feed and the browser pixel events.
              id: i.variant?.product ? metaContentId(i.variant.product) : i.variantId,
              price: i.priceAtPurchase,
              quantity: i.quantity,
            })),
          });
        } catch (capiErr) {
          console.error('Server purchase event dispatch failed:', capiErr);
        }
      })();

    return { success: true, orderId: order.id };
  } catch (error: unknown) {
    const err = error as Error;
    console.error('createOrderForUser error:', err);

    // Notify admins of order creation failure
    try {
      const { notifyAdminError } = await import('@/lib/admin-registration-alerts');
      void notifyAdminError({
        message: `Order Creation Failed: ${err.message}`,
        stack: err.stack,
        path: 'createOrderForUser',
        userId: userId || undefined,
      });
    } catch {
      // ignore
    }

    return { error: err.message || 'Failed to create order' };
  }
}
