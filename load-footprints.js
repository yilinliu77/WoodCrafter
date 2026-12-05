'use strict';
(() => {
  const finiteVector = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
  const positive = value => Number.isFinite(value) && value > 0;

  function triangles(value) {
    let values;
    if (typeof value === 'string') value = {encoding:'f32-triangles-base64', data:value};
    if (value?.encoding === 'f32-triangles-base64' && typeof value.data === 'string') {
      const raw = atob(value.data);
      if (raw.length % 36) return null;
      const bytes = new Uint8Array(raw.length);
      for (let i=0; i<raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const view = new DataView(bytes.buffer);
      values = Array.from({length:raw.length/4}, (_,i) => view.getFloat32(i*4,true));
    } else if (Array.isArray(value)) values = value.flat(Infinity);
    else if (ArrayBuffer.isView(value)) values = Array.from(value);
    if (!values?.length || values.length%9 || !values.every(Number.isFinite)) return null;
    return values;
  }

  function validBounds(bounds) {
    return Array.isArray(bounds) && bounds.length === 2 && bounds.every(finiteVector) && bounds[0].every((n,i)=>n<=bounds[1][i]);
  }

  function clipTriangle(points, bounds) {
    let polygon = points;
    for (let axis=0; axis<3; axis++) {
      for (const [boundary,side] of [[bounds[0][axis],1],[bounds[1][axis],-1]]) {
        if (!polygon.length) return [];
        const output = [];
        let a = polygon[polygon.length-1], aInside = (a[axis]-boundary)*side>=-1e-10;
        for (const b of polygon) {
          const bInside = (b[axis]-boundary)*side>=-1e-10;
          if (aInside !== bInside) {
            const t = (boundary-a[axis])/(b[axis]-a[axis]);
            output.push(a.map((n,i)=>n+t*(b[i]-n)));
          }
          if (bInside) output.push(b);
          a = b; aInside = bInside;
        }
        polygon = output;
      }
    }
    const output = [];
    for (let i=1; i+1<polygon.length; i++) output.push(...polygon[0],...polygon[i],...polygon[i+1]);
    return output;
  }

  function build(T, values) {
    if (!values?.length) return null;
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(values,3));
    geometry.setIndex(Array.from({length:values.length/3},(_,i)=>i));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }

  function surfaceArea(geometry) {
    const p = geometry.getAttribute('position'), indices = geometry.getIndex();
    let area = 0;
    const count = indices?.count ?? p.count;
    for (let i=0; i+2<count; i+=3) {
      const a=indices?indices.getX(i):i,b=indices?indices.getX(i+1):i+1,c=indices?indices.getX(i+2):i+2;
      const ux=p.getX(b)-p.getX(a),uy=p.getY(b)-p.getY(a),uz=p.getZ(b)-p.getZ(a);
      const vx=p.getX(c)-p.getX(a),vy=p.getY(c)-p.getY(a),vz=p.getZ(c)-p.getZ(a);
      area += Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)/2;
    }
    return area;
  }

  function crop(T, geometry, name, options) {
    if (!options.detail) return geometry;
    if (typeof options.clipGeometry === 'function') {
      const clipped = options.clipGeometry(geometry,name);
      if (clipped !== geometry) geometry.dispose();
      return clipped || null;
    }
    const bounds = options.cropBoundsForPart?.(name);
    if (!validBounds(bounds)) return geometry;
    const p=geometry.getAttribute('position'),indices=geometry.getIndex(),count=indices?.count??p.count,values=[];
    for (let i=0; i+2<count; i+=3) {
      const polygon=[0,1,2].map(k=>{const j=indices?indices.getX(i+k):i+k;return [p.getX(j),p.getY(j),p.getZ(j)];});
      values.push(...clipTriangle(polygon,bounds));
    }
    geometry.dispose();
    return build(T,values);
  }

  function attachment(patch, footprint, load) {
    const partName=patch?.partName||footprint.partName||load.partName;
    const partNames=patch?.partNames||footprint.partNames||load.partNames;
    return {...(typeof partName==='string'?{partName}:{}),...(Array.isArray(partNames)?{partNames:partNames.slice()}: {})};
  }

  window.CREATE_LOAD_FOOTPRINT_GEOMETRIES = (T, load, options = {}) => {
    const footprint = load?.footprint;
    if (!T || !footprint || footprint.kind === 'point' || footprint.areaM2 === 0) return [];
    const patches=Array.isArray(footprint.patches)&&footprint.patches.length?footprint.patches:[footprint];
    const result=[];
    let hadTriangles=false;
    for (const patch of patches) {
      if (patch.areaM2 === 0) continue;
      const values=triangles(patch.triangles);
      if (!values) continue;
      hadTriangles=true;
      let geometry=build(T,values);
      const recordedAreaM2=positive(patch.areaM2)?patch.areaM2:surfaceArea(geometry);
      const attached=attachment(patch,footprint,load);
      geometry=crop(T,geometry,attached.partName,options);
      if (!geometry) continue;
      const visibleAreaM2=surfaceArea(geometry);
      if (!positive(visibleAreaM2)) { geometry.dispose(); continue; }
      const exact=(footprint.kind==='stored-region'||footprint.exact===true)&&footprint.exact!==false&&patch.exact!==false;
      const source=patch.source||footprint.source||'Stored load-region triangles';
      result.push({...attached,geometry,exact,equivalent:!exact,source:exact?source:`${source}; equivalent-area schematic`,areaM2:recordedAreaM2,visibleAreaM2});
    }
    if (result.length) return result;

    if (hadTriangles || !positive(footprint.areaM2)) return [];
    const position=finiteVector(footprint.position)?footprint.position:load.position;
    if (!finiteVector(position)) return [];
    const savedNormal=finiteVector(footprint.normal)&&Math.hypot(...footprint.normal)>1e-12?footprint.normal:null;
    const force=finiteVector(load.forceN)?load.forceN:load.direction;
    const normal=savedNormal||(finiteVector(force)&&Math.hypot(...force)>1e-12?force:null);
    if (!normal) return [];
    let geometry=new T.CircleGeometry(Math.sqrt(footprint.areaM2/Math.PI),64);
    const direction=new T.Vector3(...normal).normalize();
    geometry.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),direction));
    geometry.translate(...position);
    const attached=attachment(null,footprint,load);
    geometry=crop(T,geometry,attached.partName,options);
    if (!geometry) return [];
    geometry.computeBoundingBox();geometry.computeBoundingSphere();
    const visibleAreaM2=surfaceArea(geometry);
    if (!positive(visibleAreaM2)) { geometry.dispose(); return []; }
    return [{...attached,geometry,exact:false,equivalent:true,source:`${footprint.source?footprint.source+'; ':''}Equivalent-area circle (schematic)${savedNormal?'':'; orientation follows force, not a recorded surface normal'}`,areaM2:footprint.areaM2,visibleAreaM2}];
  };
})();
