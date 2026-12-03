import { isApplied, notRejectedSql, rejectionReason } from './content-check';

const state = (pictures: number, ids: number[] = []) => ({ pictures, attributeIds: new Set(ids) });

describe('content check', () => {
  it('extra photos: applied when Ozon shows all of them, or at least more than the own photos', () => {
    expect(isApplied('extra_photos', state(8), { own: 4, expected: 8 })).toBe(true);
    expect(isApplied('extra_photos', state(7), { own: 4, expected: 8 })).toBe(true); // a repeated photo dropped
    expect(isApplied('extra_photos', state(4), { own: 4, expected: 8 })).toBe(false);
    expect(isApplied('extra_photos', state(30), { own: 10, expected: 34 })).toBe(true);
    expect(isApplied('extra_photos', undefined, { own: 4, expected: 8 })).toBe(false);
  });

  it('rich content and video cover: the attribute is filled', () => {
    expect(isApplied('rich_content', state(4, [11254]))).toBe(true);
    expect(isApplied('rich_content', state(4, [4180]))).toBe(false);
    expect(isApplied('video_cover', state(4, [21845]))).toBe(true);
    expect(isApplied('video_cover', state(4, [11254]))).toBe(false);
  });

  it('takes the reason from error-level messages only', () => {
    expect(
      rejectionReason([
        { level: 'warning', code: 'warning_attribute_values_empty', message: 'ТН ВЭД' },
        { level: 'error', code: 'BR_date_and_category_do_not_match', message: 'Год не подходит категории' },
        { level: 'error', code: 'X', message: 'Год не подходит категории' },
      ]),
    ).toBe('Год не подходит категории');
    expect(rejectionReason([{ level: 'warning', message: 'x' }])).toMatch(/без пояснения/);
    expect(rejectionReason(undefined)).toMatch(/без пояснения/);
  });

  it('skips rejected books only until the card is edited', () => {
    expect(notRejectedSql('extra_photos')).toContain(`ce.kind = 'extra_photos'`);
    expect(notRejectedSql('extra_photos')).toContain(`ce."createdAt" > b."updatedAt"`);
  });
});
