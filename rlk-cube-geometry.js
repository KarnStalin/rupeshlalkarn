/* Project one solid cube frame in camera space; shared by drawing and geometry checks. */
((factory) => {
  const geometry = factory();
  if (typeof module === 'object' && module.exports) module.exports = geometry;
  else window.RLKCubeGeometry = geometry;
})(() => {
  function projectFrame({ rotation: m, half, perspective, width, height, bondDiameter, atomSize }) {
    if (!(half > 0 && perspective > half * 2 && width > 0 && height > 0)) throw new RangeError('Invalid cube frame geometry');
    const visibleFace = (axis, sign) => sign * m[axis * 3 + 2] > half / perspective + .001;
    const vertices = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const point = [x * half, y * half, z * half];
      const camera = [0,1,2].map(row => point.reduce((sum, value, axis) => sum + m[axis * 3 + row] * value, 0));
      const scale = perspective / (perspective - camera[2]);
      vertices.push({ signs: [x,y,z], x: width/2 + camera[0]*scale, y: height/2 + camera[1]*scale, z: camera[2], scale, radius: atomSize/2*scale, visible: [x,y,z].some((sign, axis) => visibleFace(axis, sign)) });
    }
    const faces = [];
    for (let axis=0;axis<3;axis++) for (const sign of [-1,1]) {
      if (!visibleFace(axis,sign)) continue;
      const points=vertices.filter(v=>v.signs[axis]===sign);
      const cx=points.reduce((sum,v)=>sum+v.x,0)/4, cy=points.reduce((sum,v)=>sum+v.y,0)/4;
      points.sort((a,b)=>Math.atan2(a.y-cy,a.x-cx)-Math.atan2(b.y-cy,b.x-cx));
      faces.push({ axis,sign,points });
    }
    const edges = [];
    for (let i=0;i<vertices.length;i++) for (let j=i+1;j<vertices.length;j++) {
      const a=vertices[i], b=vertices[j];
      const axes=[0,1,2].filter(axis => a.signs[axis]!==b.signs[axis]);
      if (axes.length!==1) continue;
      if (![0,1,2].some(axis => axis!==axes[0] && visibleFace(axis,a.signs[axis]))) continue;
      const depth=(a.z+b.z)/2;
      edges.push({ a,b,axis:axes[0],z:depth,width:bondDiameter*perspective/(perspective-depth) });
    }
    return { faces, edges:edges.sort((a,b)=>a.z-b.z), nodes:vertices.filter(v=>v.visible).sort((a,b)=>a.z-b.z) };
  }
  return { projectFrame };
});
