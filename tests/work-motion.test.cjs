const test = require('node:test');
const assert = require('node:assert/strict');
const { sliderCrank } = require('../work-motion.js');

test('connecting-rod length stays constant through a full crank revolution', () => {
  for (let step = 0; step <= 360; step++) {
    const { pinX, pinY, pistonY } = sliderCrank(step * Math.PI / 180);
    const measuredLength = Math.hypot(pinX - 180, pinY - pistonY);
    assert.ok(Math.abs(measuredLength - 83) < 1e-9);
    assert.ok(pistonY >= 61 - 1e-9 && pistonY <= 123 + 1e-9);
  }
});

test('piston travel equals twice the crank radius and returns to its starting position', () => {
  const top = sliderCrank(-Math.PI / 2);
  const bottom = sliderCrank(Math.PI / 2);
  assert.ok(Math.abs(bottom.pistonY - top.pistonY - 62) < 1e-9);
  assert.deepEqual(sliderCrank(0), sliderCrank(2 * Math.PI));
});

test('invalid mechanism geometry is rejected', () => {
  for (const args of [[NaN], [0, 0, 83], [0, 31, 20], [0, 31, 31]]) {
    assert.throws(() => sliderCrank(...args), RangeError);
  }
});
