import { describe, expect, it } from 'vitest';
import { pushTarget } from '../src/lib/push-target';

const businessId = '413e9a68-8158-48e0-9ba8-0a7255fe0701';
const answerId = 'fc4ec06c-3b1f-4b57-ae4e-7c702ccce541';

describe('where a tapped notification leads', () => {
  it('opens the answer in its shop', () => {
    expect(pushTarget({ businessId, answerId, tag: 'x' })).toEqual({ businessId, answerId });
  });

  it('opens the list when several came as one', () => {
    expect(pushTarget({ businessId })).toEqual({ businessId, answerId: null });
  });

  it('ignores anything that is not an id, as another app can send it', () => {
    expect(pushTarget({ businessId, answerId: '../payments/received' })).toEqual({ businessId, answerId: null });
    for (const data of [null, undefined, {}, { answerId }, { businessId: 'x', answerId }, { businessId: [businessId] }]) expect(pushTarget(data)).toBeNull();
  });
});
