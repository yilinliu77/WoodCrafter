'use strict';
(() => {
  function decode(value, label) {
    if (Array.isArray(value) || ArrayBuffer.isView(value)) return new Float32Array(value);
    if (typeof value !== 'string') throw new Error(`The paper ${label} buffer is missing.`);
    const raw=atob(value);
    if (raw.length%4) throw new Error(`The paper ${label} buffer is incomplete.`);
    const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    const view=new DataView(bytes.buffer),values=new Float32Array(raw.length/4);
    for(let i=0;i<values.length;i++)values[i]=view.getFloat32(i*4,true);
    return values;
  }

  function rgb(T, value) {
    if(Array.isArray(value)||ArrayBuffer.isView(value))return value;
    if(value&&Number.isFinite(value.r)&&Number.isFinite(value.g)&&Number.isFinite(value.b))return [value.r,value.g,value.b];
    if(typeof value==='string'||typeof value==='number'){
      const color=new T.Color(value);return [color.r,color.g,color.b];
    }
    throw new Error('The paper field color function did not return a color.');
  }

  window.BUILD_PAPER_UTILIZATION=(T,data,joint,{clipGeometry}={})=>{
    if(!T||!data||!joint?.partNames?.length)throw new Error('A local paper inspection and its source data are required.');
    if(data.units!=='m'||data.up!=='z'||data.pose!=='assembled-undeformed')throw new Error('Paper diagnostic surfaces must use their assembled, undeformed source coordinates in metres, Z up.');
    if(data.scenario!==joint.paperField?.scenario&&data.scenario!==joint.scenario)throw new Error('The paper diagnostic scenario does not match this inspection.');
    const byPart=Object.create(null),partMaxima=Object.create(null),spatialParts=Object.create(null),kindLabels=new Set();
    const note=[data.note,'The paper maps these values onto its rendered model, so this view is close to, but not identical with, the figure. It does not replace Wood score or Joint score.'].filter(Boolean).join(' ');
    const field={available:false,kind:'paper',metric:'paper-utilization',unit:'η',label:'Paper utilization diagnostic',values:partMaxima,source:data.source,rounded:data.rounded===true,coordinateDecimalPlaces:data.coordinateDecimalPlaces,utilizationDecimalPlaces:data.utilizationDecimalPlaces,note,spatial:{available:false,encoding:'f32-per-vertex-base64',metric:'paper-utilization',metricLabel:'Paper utilization view (rounded figure values)',coordinateSystem:'assembled undeformed world metres, Z up',parts:spatialParts}};
    let disposed=false;
    const dispose=()=>{if(disposed)return;disposed=true;for(const entry of Object.values(byPart))entry.dispose();};
    try{
      for(const name of joint.partNames){
        const part=data.parts?.[name];if(!part)continue;
        const positions=decode(part.positions,'position'),sourceValues=decode(part.values,'utilization');
        if(!positions.length||positions.length%9||sourceValues.length*3!==positions.length)throw new Error(`The paper surface buffers do not match for ${name}.`);
        if(part.triangleCount!==undefined&&part.triangleCount!==positions.length/9)throw new Error(`The paper triangle count does not match for ${name}.`);
        if(Array.isArray(part.kind)&&part.kind.length!==positions.length/9)throw new Error(`The paper surface labels do not match for ${name}.`);
        for(const value of positions)if(!Number.isFinite(value))throw new Error(`A paper surface coordinate is invalid for ${name}.`);
        for(const value of sourceValues)if(!Number.isFinite(value))throw new Error(`A paper diagnostic scalar is invalid for ${name}.`);
        for(const kind of part.kind||[])kindLabels.add(kind);
        let geometry=new T.BufferGeometry();
        geometry.setAttribute('position',new T.BufferAttribute(positions,3));
        const indices=new Uint32Array(sourceValues.length),rawColors=new Float32Array(sourceValues.length*3);
        for(let i=0;i<sourceValues.length;i++){indices[i]=i;rawColors[i*3]=rawColors[i*3+1]=rawColors[i*3+2]=sourceValues[i];}
        geometry.setIndex(new T.BufferAttribute(indices,1));

        geometry.setAttribute('color',new T.BufferAttribute(rawColors,3));
        if(typeof clipGeometry==='function'){
          const source=geometry;
          try{geometry=clipGeometry(source,name);}catch(error){source.dispose();throw error;}
          if(geometry!==source)source.dispose();
        }
        if(!geometry)continue;
        const position=geometry.getAttribute('position'),raw=geometry.getAttribute('color');
        if(!position?.count){geometry.dispose();continue;}
        if(!raw||raw.count!==position.count){geometry.dispose();throw new Error('The paper crop did not preserve its diagnostic scalars.');}
        const values=new Float32Array(position.count),colors=new Float32Array(position.count*3);
        let maximum=-Infinity;
        for(let i=0;i<values.length;i++){
          const value=raw.getX(i);
          if(!Number.isFinite(value)){geometry.dispose();throw new Error('The paper crop contains an invalid diagnostic scalar.');}
          values[i]=value;maximum=Math.max(maximum,value);colors[i*3]=colors[i*3+1]=colors[i*3+2]=1;
        }
        geometry.setAttribute('color',new T.BufferAttribute(colors,3));
        geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
        const material=new T.MeshBasicMaterial({color:0xffffff,vertexColors:true,side:T.DoubleSide});
        const mesh=new T.Mesh(geometry,material),wireGeometry=new T.WireframeGeometry(geometry);
        const wireMaterial=new T.LineBasicMaterial({color:0x263b35,transparent:true,opacity:.3,depthTest:true});
        const wire=new T.LineSegments(wireGeometry,wireMaterial);
        mesh.name=`Paper diagnostic: ${name}`;wire.name=`Paper surface wire: ${name}`;
        mesh.userData.paperUtilization=true;wire.userData.paperUtilization=true;
        mesh.userData.partName=wire.userData.partName=name;
        let entryDisposed=false;
        const entry={mesh,wire,values,update(colorFn){
          if(entryDisposed)return;
          if(typeof colorFn!=='function')throw new Error('A paper diagnostic color function is required.');
          const attribute=geometry.getAttribute('color');
          for(let i=0;i<values.length;i++){
            const color=rgb(T,colorFn(values[i]));
            if(color.length<3||![color[0],color[1],color[2]].every(Number.isFinite))throw new Error('The paper diagnostic color is invalid.');
            attribute.setXYZ(i,color[0],color[1],color[2]);
          }
          attribute.needsUpdate=true;
        },dispose(){
          if(entryDisposed)return;entryDisposed=true;
          mesh.parent?.remove(mesh);wire.parent?.remove(wire);
          geometry.dispose();wireGeometry.dispose();material.dispose();wireMaterial.dispose();
        }};
        byPart[name]=entry;partMaxima[name]=maximum;
        spatialParts[name]={data:values,vertexCount:values.length,mappedCount:values.length};
      }
      field.kindLabels=Array.from(kindLabels);
      field.available=Object.keys(byPart).length>0;field.spatial.available=field.available;
      if(!field.available)field.reason='The paper values have no surface inside this close-up.';
      return {field,byPart,dispose};
    }catch(error){dispose();throw error;}
  };
})();
