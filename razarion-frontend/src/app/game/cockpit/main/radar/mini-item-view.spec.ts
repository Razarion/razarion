import { MiniItemView } from './mini-item-view';

describe('MiniItemView', () => {
  it('keeps the units visible when the whole map is shown', () => {
    expect(MiniItemView.itemWidth(1)).toBe(4);
    expect(MiniItemView.itemWidth(5)).toBe(4);
  });

  it('grows the units with the zoom when zoomed in', () => {
    expect(MiniItemView.itemWidth(15)).toBeCloseTo(6);
  });
});
