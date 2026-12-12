import { metaContentId } from '@/lib/meta-content-id';
import { normalizePhoneForMeta } from '@/lib/server-events';

describe('metaContentId', () => {
  it('uses the product page URL, like the catalog feed', () => {
    expect(metaContentId({ id: 'p1', slug: 'man-crewneck' }, 'https://brandyy.shop')).toBe(
      'https://brandyy.shop/product/man-crewneck'
    );
  });

  it('falls back to the product URL by id when there is no slug', () => {
    expect(metaContentId({ id: 'abc123', slug: null }, 'https://brandyy.shop/')).toBe(
      'https://brandyy.shop/product/abc123'
    );
  });

  it('uses the product id when the encoded URL is over 100 characters', () => {
    const slug = 'هودي-شتوي-قطن-مصري-بقبعة-لون-أسود';
    expect(metaContentId({ id: 'p2', slug }, 'https://brandyy.shop')).toBe('p2');
  });
});

describe('normalizePhoneForMeta', () => {
  it('adds the Egypt country code to local mobile numbers', () => {
    expect(normalizePhoneForMeta('010 2096 0757')).toBe('201020960757');
  });

  it('keeps numbers that already have a country code', () => {
    expect(normalizePhoneForMeta('+20 10 20960757')).toBe('201020960757');
    expect(normalizePhoneForMeta('0020 10 20960757')).toBe('201020960757');
  });
});
