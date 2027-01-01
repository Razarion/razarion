import {UnlockTip} from './unlock-tip';

/** "Save your progress" over the unlock dialog: the bubble belongs to the lower one and goes (phone, 2027-01-01). */
describe('UnlockTip', () => {
  let masks: HTMLElement[];
  let tip: UnlockTip;

  function dialog(zIndex: number, content: string): HTMLElement {
    const mask = document.createElement('div');
    mask.style.cssText = `position:fixed;inset:0;z-index:${zIndex}`;
    mask.innerHTML = `<div class="p-dialog" style="width:200px;height:200px">${content}</div>`;
    document.body.appendChild(mask);
    masks.push(mask);
    return mask;
  }

  beforeEach(() => {
    masks = [];
    tip = new UnlockTip();
  });

  afterEach(() => {
    tip.hide();
    masks.forEach(mask => mask.remove());
  });

  const UNLOCK = '<button data-tip="unlock-use">Unlock</button>';
  const shown = () => !!document.querySelector('.unlock-tip');

  it('points at the button of the unlock dialog', () => {
    dialog(1100, UNLOCK);
    tip.show();
    expect(shown()).toBeTrue();
  });

  it('goes while another dialog lies over it, and comes back', () => {
    dialog(1100, UNLOCK);
    tip.show();
    const save = dialog(1102, 'Save your progress');
    tip.show();
    expect(shown()).toBeFalse();
    save.remove();
    tip.show();
    expect(shown()).toBeTrue();
  });

  it('goes by the z-index, not by the order in the page', () => {
    dialog(1102, 'Save your progress');
    dialog(1100, UNLOCK);
    tip.show();
    expect(shown()).toBeFalse();
  });
});
