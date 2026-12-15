const test = require('node:test');
const assert = require('node:assert/strict');
const { projectFrame } = require('../rlk-cube-geometry.js');

const settings = { half: 100, perspective: 1100, width: 360, height: 398, bondDiameter: 12, atomSize: 28 };
function rotation(pitch, yaw) {
  const x = pitch * Math.PI / 180, y = yaw * Math.PI / 180;
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y);
  // CSS rotateX(pitch) rotateY(yaw), in column order.
  return [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];
}

test('a front view contains only the front frame and projects its exact corner positions', () => {
  const frame = projectFrame({ ...settings, rotation: rotation(0, 0) });
  assert.equal(frame.faces.length, 1);
  assert.equal(frame.edges.length, 4);
  assert.equal(frame.nodes.length, 4);
  assert.deepEqual([frame.faces[0].axis, frame.faces[0].sign], [2, 1]);
  const scale = 1100 / 1000;
  for (const node of frame.nodes) {
    assert.equal(node.z, 100);
    assert.equal(node.x, 180 + node.signs[0] * 100 * scale);
    assert.equal(node.y, 199 + node.signs[1] * 100 * scale);
    assert.equal(node.radius, 14 * scale);
  }
});

test('a three-face view shares nine edges and seven corner balls without duplicates', () => {
  const frame = projectFrame({ ...settings, rotation: rotation(-30, -35) });
  assert.equal(frame.faces.length, 3);
  assert.equal(frame.edges.length, 9);
  assert.equal(frame.nodes.length, 7);
  assert.equal(new Set(frame.nodes.map(node => node.signs.join(','))).size, 7);
  for (const edge of frame.edges) {
    assert.equal(edge.a.signs.filter((sign, axis) => sign !== edge.b.signs[axis]).length, 1);
    assert.ok(frame.nodes.includes(edge.a) && frame.nodes.includes(edge.b));
  }
});

test('rotation and responsive sizes keep visible frame geometry finite and depth ordered', () => {
  for (const half of [87, 100, 140]) {
    for (let pitch = -80; pitch <= 80; pitch += 10) {
      for (let yaw = -180; yaw <= 180; yaw += 10) {
        const frame = projectFrame({ ...settings, half, rotation: rotation(pitch, yaw) });
        assert.ok(frame.faces.length >= 1 && frame.faces.length <= 3);
        for (const node of frame.nodes) {
          assert.ok([node.x, node.y, node.z, node.radius].every(Number.isFinite));
          assert.ok(node.radius > 0);
        }
        for (const edge of frame.edges) assert.ok(Number.isFinite(edge.width) && edge.width > 0);
        for (const pieces of [frame.edges, frame.nodes]) {
          assert.ok(pieces.every((piece, index) => index === 0 || piece.z >= pieces[index - 1].z));
        }
      }
    }
  }
});
