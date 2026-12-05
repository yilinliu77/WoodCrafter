(function () {
  'use strict';
  const instances = new WeakMap();
  const pending = new Map();
  const loadedOrder = [];
  const scalarScales = new WeakMap();
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const readerLabel=value=>window.READABLE_VIEWER_COPY?.label(value)||String(value??'').replace(/_/g,' ').replace(/\s*\|\s*/g,' · ');
  const explanation=(value,fallback='No reliable result is available for this design.')=>window.READABLE_VIEWER_COPY?.explanation(value,fallback)||fallback;
  const motionExplanation=joint=>joint?.motion?.kind==='captured'?'Several mating surfaces hold this connection together. It remains assembled because a clear separating motion has not been verified.':explanation(joint?.motion?.reason,'A clear separating motion has not been verified for this connection.');
  const palette = ['#bb844d','#8da78c','#c49b55','#719aa3','#bb8172','#a49cbd','#b4a16c','#8fa5ba','#91a66b','#c28fa5'];
  const currentScript = document.currentScript;
  const scriptBase = currentScript?.src ? new URL('.', currentScript.src).href : new URL('.', document.baseURI).href;

  function scriptLoad(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve(script);
      script.onerror = () => { script.remove(); reject(new Error('The 3D model could not be opened. Try reopening the viewer.')); };
      document.head.appendChild(script);
    });
  }
  let vendorPromise;
  function loadVendor() {
    if (window.WoodCrafterTHREE && window.WoodCrafterOrbitControls) return Promise.resolve();
    if (!vendorPromise) vendorPromise = scriptLoad(new URL('vendor/three-orbit.js', scriptBase).href).catch(error => { vendorPromise = null; throw error; });
    return vendorPromise;
  }
  async function loadModel(id, modelBase) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('This model identifier is invalid.');
    window.ASSEMBLY_MODELS = window.ASSEMBLY_MODELS || {};
    if (window.ASSEMBLY_MODELS[id]) return window.ASSEMBLY_MODELS[id];
    if (pending.has(id)) return pending.get(id);
    const promise = scriptLoad(new URL(`${modelBase}${id}.js`, scriptBase).href).then(script => {
      script.remove();
      const data = window.ASSEMBLY_MODELS[id];
      if (!data || !Array.isArray(data.parts) || !data.parts.length) throw new Error('This stored design has no viewable part geometry.');
      loadedOrder.push(id);
      while (loadedOrder.length > 3) {
        const old = loadedOrder.shift();
        delete window.ASSEMBLY_MODELS[old];
        pending.delete(old);
      }
      return data;
    }).catch(error => { pending.delete(id); throw error; });
    pending.set(id, promise);
    return promise;
  }
  function decode(data, TypedArray) {
    if (Array.isArray(data)) return new TypedArray(data);
    if (ArrayBuffer.isView(data)) return new TypedArray(data);
    if (typeof data !== 'string') throw new Error('A stored part has invalid geometry.');
    const raw = atob(data);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    if (bytes.byteLength % TypedArray.BYTES_PER_ELEMENT) throw new Error('A stored part has incomplete geometry.');
    return new TypedArray(bytes.buffer);
  }

  let physicsManifestPromise;
  const physicsPending = new Map();
  const physicsLoadedOrder = [];
  const physicsDetailsPending = new Map();
  async function loadPhysicsDetails(id,data){
    if(!data)return data;
    const entry=window.VIEWER_PHYSICS_METADATA?.[id];
    if(!entry?.file)return data;
    if(!physicsDetailsPending.has(id))physicsDetailsPending.set(id,(window.VIEWER_PHYSICS_DETAILS?.[id]?Promise.resolve():scriptLoad(new URL(entry.file,scriptBase).href).then(script=>script.remove())).then(()=>{
      const raw=window.VIEWER_PHYSICS_DETAILS?.[id];
      return raw?(window.HYDRATE_VIEWER_PHYSICS_DETAILS?.(raw)||raw):null;
    }).catch(()=>{physicsDetailsPending.delete(id);return null;}));
    const details=await physicsDetailsPending.get(id);
    if(details){
      data.viewerDetails=details;
      for(const scenario of data.scenarios||[]){
        const extra=details.scenarios?.[scenario.id];if(!extra)continue;
        if(extra.limits)scenario.limits=extra.limits;
        if(extra.checks){
          scenario.checks=extra.checks;
          const wood=extra.checks.wood;
          if(wood){
            data.fields||={};data.fields[scenario.id]||={};
            data.fields[scenario.id].wood={available:wood.available===true,reason:wood.reason,kind:'part',unit:'η',label:'Scored wood EC5 utilization',metric:'scored-ec5',values:wood.values||{},peakValues:wood.peakValues||{},governingChecks:wood.governingChecks||{},minStressedVolumeM3:wood.minStressedVolumeM3,allowable:{available:true,value:1,unit:'η',source:wood.source||'Saved EC5 acceptance check'}};
            const nodal=wood.nodalField;
            data.fields[scenario.id].woodNodal=nodal?.available===true?{...nodal,kind:'part',unit:'η',label:'Nodal wood EC5 utilization',metric:'nodal-ec5',values:nodal.values||wood.peakValues||{},allowable:{available:true,value:1,unit:'η',source:'Saved local EC5 material utilization; acceptance retains the stressed-volume rule'}}:{available:false,reason:nodal?.reason||'Point-by-point wood strength values are unavailable. Wood score shows the strength check used to assess this design.',kind:'part',unit:'η',label:'Nodal wood EC5 utilization'};
          }
        }
        for(const [index,row] of Object.entries(extra.loads||{})){
          const load=scenario.boundaryConditions?.loads?.[Number(index)];if(!load)continue;
          if(row.footprint)load.footprint=row.footprint;
          if(row.componentsVerified===true&&Array.isArray(row.components)){load.components=row.components;load.componentsVerified=true;load.componentSource=row.componentSource;}
        }
      }
    }
    return data;
  }
  const paperPending=new Map();
  async function loadPaperField(entry){
    if(!entry?.id||!entry?.file)return null;
    if(window.PAPER_UTILIZATION_FIELDS?.[entry.id])return window.PAPER_UTILIZATION_FIELDS[entry.id];
    if(!paperPending.has(entry.id))paperPending.set(entry.id,scriptLoad(new URL(entry.file,scriptBase).href).then(script=>{script.remove();return window.PAPER_UTILIZATION_FIELDS?.[entry.id]||null;}).catch(()=>{paperPending.delete(entry.id);return null;}));
    return paperPending.get(entry.id);
  }
  async function loadPhysics(id) {
    if (!window.PHYSICS_MANIFEST) {
      physicsManifestPromise ||= scriptLoad(new URL('physics.js', scriptBase).href).catch(() => null);
      await physicsManifestPromise;
    }
    if (window.ASSEMBLY_PHYSICS?.[id]) return loadPhysicsDetails(id,window.HYDRATE_PHYSICS?.(window.ASSEMBLY_PHYSICS[id])||window.ASSEMBLY_PHYSICS[id]);
    const entry = window.PHYSICS_MANIFEST?.[id];
    if (!entry?.file) return null;
    if (!physicsPending.has(id)) {
      physicsPending.set(id, scriptLoad(new URL(entry.file, scriptBase).href).then(async script => {
        script.remove();
        const raw=window.ASSEMBLY_PHYSICS?.[id],data=raw?(window.HYDRATE_PHYSICS?.(raw)||raw):null;
        physicsLoadedOrder.push(id);
        while(physicsLoadedOrder.length>4){const old=physicsLoadedOrder.shift();delete window.ASSEMBLY_PHYSICS[old];physicsPending.delete(old);if(window.VIEWER_PHYSICS_DETAILS)delete window.VIEWER_PHYSICS_DETAILS[old];physicsDetailsPending.delete(old);}
        return loadPhysicsDetails(id,data);
      }).catch(() => { physicsPending.delete(id); return null; }));
    }
    return physicsPending.get(id);
  }

  function clippedGeometry(T, source, bounds) {
    const positions=source.getAttribute('position').array,indices=source.index.array;
    const output=[],outputColors=[];
    const colors=source.getAttribute('color')?.array;
    const epsilon=1e-10;
    function cut(polygon,axis,bound,keepGreater){
      if(!polygon.length)return polygon;
      const next=[];
      for(let i=0;i<polygon.length;i++){
        const a=polygon[i],b=polygon[(i+1)%polygon.length];
        const da=(a[axis]-bound)*(keepGreater?1:-1),db=(b[axis]-bound)*(keepGreater?1:-1);
        const aIn=da>=-epsilon,bIn=db>=-epsilon;
        if(aIn)next.push(a);
        if(aIn!==bIn){const t=da/(da-db);const v=a.map((n,k)=>n+(b[k]-n)*t);v[axis]=bound;next.push(v);}
      }
      return next;
    }
    for(let i=0;i<indices.length;i+=3){
      let polygon=[0,1,2].map(j=>{const k=indices[i+j]*3;return colors?[positions[k],positions[k+1],positions[k+2],colors[k],colors[k+1],colors[k+2]]:[positions[k],positions[k+1],positions[k+2]];});
      for(let axis=0;axis<3&&polygon.length;axis++){polygon=cut(polygon,axis,bounds[0][axis],true);polygon=cut(polygon,axis,bounds[1][axis],false);}
      for(let j=1;j+1<polygon.length;j++){
        const a=polygon[0],b=polygon[j],c=polygon[j+1],u=b.map((n,k)=>n-a[k]),v=c.map((n,k)=>n-a[k]);
        const cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
        if(cross.reduce((sum,n)=>sum+n*n,0)>1e-24){output.push(...a.slice(0,3),...b.slice(0,3),...c.slice(0,3));if(colors)outputColors.push(...a.slice(3),...b.slice(3),...c.slice(3));}
      }
    }
    if(!output.length)return null;
    const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(output,3));geometry.computeVertexNormals();geometry.computeBoundingBox();
    if(colors)geometry.setAttribute('color',new T.Float32BufferAttribute(outputColors,3));
    return geometry;
  }

  class AssemblyViewer {
    constructor(container, options = {}) {
      if (!(container instanceof Element)) throw new Error('A viewer container is required.');
      const previous = instances.get(container);
      if (previous) previous.dispose();
      instances.set(container, this);
      this.container = container;
      this.options = options;
      this.disposed = false;
      this.generation = 0;
      this.parts = [];
      this.selected = null;
      this.mode = 'wood';
      this.explosion = 0;
      this.edgesVisible = true;
      this.jointsVisible = false;
      this.connectionMeshes = [];
      this.connections = [];
      this.physics = null;
      this.scenarioId = null;
      this.field = 'solid';
      this.scaleMode = ['wood','woodNodal','utilization','paper'].includes(options.field)?'allowable':'p99';
      this.joint = options.joint || null;
      this.jointView = 'detail';
      this.contactsVisible = true;
      this.animationEnabled = this._motionAvailable()&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      this.animationPlaying = false;
      this.animationOrigin = null;
      this.boundaryVisible = true;
      this.boundaryObjects = [];
      this._listeners = [];
      container.classList.add('assembly-viewer');
      container.innerHTML = `<div class="av-toolbar"><div class="av-view-buttons" role="group" aria-label="View"><button type="button" data-av-field="solid" aria-pressed="true">Solid</button><button type="button" data-av-field="stress" aria-pressed="false" disabled>Stress (MPa)</button><button type="button" data-av-field="woodNodal" aria-pressed="false" disabled>Wood field</button><button type="button" data-av-field="wood" aria-pressed="false" disabled>Wood score</button><button type="button" data-av-field="displacement" aria-pressed="false" disabled>Total displacement</button><button type="button" data-av-field="utilization" aria-pressed="false" disabled>Joint score</button>${this.joint?.paperField?'<button type="button" data-av-field="paper" aria-pressed="false" disabled>Paper field</button>':''}</div><button type="button" data-av="animation" aria-pressed="${this.animationEnabled}" ${this._motionAvailable()?'':'disabled'}>Toggle animate</button></div>
        <div class="av-physics-toolbar"><label>Load case <select data-av="scenario" aria-label="Choose a loading scenario" disabled><option>Loading load cases…</option></select></label><button type="button" data-av="boundary" aria-pressed="true">Loads &amp; supports</button></div>
        <div class="av-physics-summary" aria-live="polite" hidden></div>
        <div class="av-design-checks" hidden></div>
        <div class="av-legends"><div class="av-field-legend" hidden></div><div class="av-boundary-legend" hidden></div></div>
        <div class="av-stage"><canvas class="av-canvas" tabindex="0" aria-label="Interactive 3D assembly. Select a part to focus it and see its connections. Drag to rotate, scroll to zoom, right-drag to move the view."></canvas><div class="av-load-labels" aria-label="Applied forces in newtons"></div><div class="av-message" role="status" aria-live="polite">Loading the assembly…</div><div class="av-orientation" aria-hidden="true">Z ↑<span>mm</span></div><div class="av-selection" aria-live="polite"></div></div>
        <div class="av-bottom"><label class="av-explode-label">Explode <input data-av="explode" type="range" min="0" max="100" value="0" aria-label="Explode assembly" ${this._motionAvailable()?'':'disabled'}><output data-av="explode-value">0%</output></label><label class="av-part-label">Focus part <select data-av="part" aria-label="Choose a part to focus"><option value="">All parts</option></select></label><button type="button" data-av="joints" aria-pressed="false">Joints</button></div>
        <div class="av-footnote"><span>Drag: rotate · Scroll: zoom · Click a part: focus and show connections</span><span class="av-model-summary"></span></div>`;
      if(this.joint){
        container.classList.add('av-joint-viewer');
        container.querySelector('.av-toolbar').insertAdjacentHTML('afterend','<div class="av-joint-toolbar" role="group" aria-label="Choose how much of the connection to show"><button type="button" data-av-joint="detail" aria-pressed="true">Joint detail</button><button type="button" data-av-joint="parts" aria-pressed="false">Full mating parts</button><button type="button" data-av-joint="assembly" aria-pressed="false">Assembly context</button><label class="av-contact-label"><input type="checkbox" data-av-contacts checked> Contact faces</label><span class="av-joint-note">Close-up · open cut edges show where the view is cropped</span></div>');
      }
      this.stage = container.querySelector('.av-stage');
      this.canvas = container.querySelector('canvas');
      this.message = container.querySelector('.av-message');
      this.selection = container.querySelector('.av-selection');
      this.partSelect = container.querySelector('[data-av="part"]');
      this._bindUI();
      this._initialization = this._initialize();
      this.ready = this._initialization;
    }
    static mount(container, modelId, options = {}) {
      const viewer = new AssemblyViewer(container, options);
      viewer.ready = viewer.ready.then(() => viewer.load(modelId));
      return viewer;
    }
    async _initialize() {
      try {
        await loadVendor();
        if (this.disposed) return;
        const T = this.T = window.WoodCrafterTHREE;
        this.renderer = new T.WebGLRenderer({canvas:this.canvas, antialias:true, alpha:false, preserveDrawingBuffer:false});
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setClearColor(0xffffff, 1);
        this.renderer.outputColorSpace = T.SRGBColorSpace;
        this.renderer.toneMapping = T.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.35;
        this.scene = new T.Scene();
        this.camera = new T.PerspectiveCamera(34, 1, .001, 1000);
        this.camera.up.set(0,0,1);
        this.controls = new window.WoodCrafterOrbitControls(this.camera,this.canvas);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = .09;
        this.controls.screenSpacePanning = true;
        this.controls.maxPolarAngle = Math.PI;
        this.scene.add(new T.HemisphereLight(0xffffff,0xd4d9ca,2.4));
        const key = new T.DirectionalLight(0xfff4e5,3.0);key.position.set(-3,5,7);this.scene.add(key);
        const fill = new T.DirectionalLight(0xffffff,1.6);fill.position.set(4,-3,4);this.scene.add(fill);
        this.assembly = new T.Group();this.scene.add(this.assembly);
        this.raycaster = new T.Raycaster();this.pointer = new T.Vector2();
        this.resizeObserver = new ResizeObserver(()=>this._resize());this.resizeObserver.observe(this.stage);
        this.visibilityObserver = new IntersectionObserver(entries=>{this.inView=entries[0]?.isIntersecting;});this.visibilityObserver.observe(this.container);
        this.inView = true;
        this._resize();
        this.renderer.setAnimationLoop(time=>{if(!this.disposed&&this.inView&&this.stage.clientWidth&&this.stage.clientHeight){this._animateExplosion(time);this.controls.update();this._updateBoundaryLabels();this.renderer.render(this.scene,this.camera);}});
      } catch (error) {
        this.failed = true;
        this._error('The interactive viewer needs WebGL. Enable hardware acceleration or use a browser with WebGL support; the paper images remain available.');
        if(this.options.onError)this.options.onError(error);
      }
    }
    _on(target,type,fn,options){target.addEventListener(type,fn,options);this._listeners.push(()=>target.removeEventListener(type,fn,options));}
    _bindUI(){
      this._on(this.container,'click',event=>{const scaleControl=event.target.closest('[data-av-scale]');if(scaleControl){this.setScaleMode(scaleControl.dataset.avScale);return;}const fieldControl=event.target.closest('[data-av-field]');if(fieldControl){this.setField(fieldControl.dataset.avField);return;}const jointControl=event.target.closest('[data-av-joint]');if(jointControl){this.setJointView(jointControl.dataset.avJoint);return;}const control=event.target.closest('[data-av]');if(!control)return;const action=control.dataset.av;if(action==='animation')this.setAnimation(!this.animationEnabled);else if(action==='joints'){this.jointsVisible=!this.jointsVisible;this._appearance();}else if(action==='boundary'){this.boundaryVisible=!this.boundaryVisible;this._updateBoundaryVisibility();}});
      this._on(this.container.querySelector('[data-av="explode"]'),'input',event=>{this.setAnimation(false);this.setExplode(Number(event.target.value)/100);});
      this._on(this.container.querySelector('[data-av="scenario"]'),'change',event=>this.setScenario(event.target.value));
      if(this.joint)this._on(this.container.querySelector('[data-av-contacts]'),'change',event=>{this.contactsVisible=event.target.checked;this._appearance();});
      this._on(this.partSelect,'change',event=>this.selectPart(event.target.value===''?null:Number(event.target.value)));
      this._on(this.canvas,'pointerdown',event=>{this.pointerStart={x:event.clientX,y:event.clientY,button:event.button};});
      this._on(this.canvas,'pointerup',event=>{const p=this.pointerStart;if(p&&p.button===0&&Math.hypot(p.x-event.clientX,p.y-event.clientY)<5)this._pick(event);this.pointerStart=null;});
      this._on(this.canvas,'keydown',event=>{
        if(!this.camera||!this.parts.length)return;
        const T=this.T,offset=this.camera.position.clone().sub(this.controls.target);
        if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){
          const spherical=new T.Spherical().setFromVector3(offset.clone().applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(0,1,0))));
          if(event.key==='ArrowLeft')spherical.theta-=.12;if(event.key==='ArrowRight')spherical.theta+=.12;
          if(event.key==='ArrowUp')spherical.phi=Math.max(.01,spherical.phi-.12);if(event.key==='ArrowDown')spherical.phi=Math.min(Math.PI-.01,spherical.phi+.12);
          offset.setFromSpherical(spherical).applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(0,0,1)));
          this.camera.position.copy(this.controls.target).add(offset);this.controls.update();event.preventDefault();
        }else if(['+','=','-','_'].includes(event.key)){offset.multiplyScalar(event.key==='-'||event.key==='_'?1.15:1/1.15);this.camera.position.copy(this.controls.target).add(offset);this.controls.update();event.preventDefault();}
        else if(event.key==='Home'){this.reset();event.preventDefault();}else if(event.key==='Escape'){this.selectPart(null);}
      });
      this._on(this.canvas,'webglcontextlost',event=>{event.preventDefault();this._error('The 3D graphics context was interrupted. Reopen this viewer to restore it.');});
    }
    _resize(){
      if(!this.renderer)return;
      const width=this.stage.clientWidth,height=this.stage.clientHeight;if(!width||!height)return;
      this.renderer.setSize(width,height,false);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();
    }
    _error(message){this.message.textContent=explanation(message,'The 3D view could not be opened. Try reopening the viewer.');this.message.hidden=false;this.message.classList.add('av-error');this.canvas.setAttribute('aria-hidden','true');}
    _partCropBounds(name){
      const box=this.joint?.bounds,extra=this.joint?.partBounds?.[name];
      if(!box||!extra)return box;
      return [box[0].map((n,i)=>Math.max(n,extra[0][i])),box[1].map((n,i)=>Math.min(n,extra[1][i]))];
    }
    _motionAvailable(){return this.joint?.motion?.available!==false;}
    async load(id){
      if(!id||this.disposed)return this;
      const generation=++this.generation;
      await this._initialization;
      if(this.disposed||this.failed||generation!==this.generation)return this;
      this.message.classList.remove('av-error');this.message.textContent='Loading the assembly…';this.message.hidden=false;
      try{
        const data=await loadModel(id,this.options.modelBase||'models/');
        if(this.disposed||generation!==this.generation)return this;
        this._clearGeometry();
        this.presentation=window.MODEL_PRESENTATIONS?.[id]||{};
        const T=this.T,scale=data.units==='mm'?.001:1;
        const fullBox=new T.Box3();let triangles=0;
        for(let i=0;i<data.parts.length;i++){
          const part=data.parts[i];
          const positions=decode(part.positions,Float32Array),indices=decode(part.indices,Uint32Array);
          if(positions.length%3||indices.length%3||!positions.length||!indices.length)throw new Error('A stored part has invalid triangle arrays.');
          if(scale!==1)for(let k=0;k<positions.length;k++)positions[k]*=scale;
          const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.BufferAttribute(positions,3));geometry.setIndex(new T.BufferAttribute(indices,1));geometry.computeVertexNormals();geometry.computeBoundingBox();
          const box=geometry.boundingBox.clone();fullBox.union(box);
          const material=new T.MeshStandardMaterial({color:0xcda975,roughness:.83,metalness:0,side:T.DoubleSide,flatShading:true,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
          const mesh=new T.Mesh(geometry,material);mesh.userData.partIndex=i;
          const edgeGeometry=new T.EdgesGeometry(geometry,28);
          const edgeMaterial=new T.LineBasicMaterial({color:0x67543c,transparent:true,opacity:.3});
          const edges=new T.LineSegments(edgeGeometry,edgeMaterial);
          const triangleMaterial=new T.LineBasicMaterial({color:0x263c38,transparent:true,opacity:.22,depthWrite:false,toneMapped:false});
          const triangleWire=new T.LineSegments(new T.WireframeGeometry(geometry),triangleMaterial);triangleWire.visible=false;
          const group=new T.Group();group.add(mesh,edges,triangleWire);this.assembly.add(group);
          const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
          const name=part.name||`Part ${i+1}`,jointMember=!!this.joint?.partNames?.includes(name);
          let cropMesh=null,cropEdges=null,cropTriangleWire=null;
          if(jointMember&&this.joint.bounds){
            const cropGeometry=clippedGeometry(T,geometry,this._partCropBounds(name));
            if(cropGeometry){cropMesh=new T.Mesh(cropGeometry,material);cropMesh.userData.partIndex=i;cropEdges=new T.LineSegments(new T.EdgesGeometry(cropGeometry,28),edgeMaterial);cropTriangleWire=new T.LineSegments(new T.WireframeGeometry(cropGeometry),triangleMaterial);cropTriangleWire.visible=false;group.add(cropMesh,cropEdges,cropTriangleWire);}
          }
          let contactMesh=null,cropContactMesh=null;
          const contactFaces=this.joint?.contactFaces?.[name];
          if(jointMember&&contactFaces?.length){
            const contactPositions=[];
            for(const face of contactFaces){const polygon=face.p||face;if(polygon.length>=3)for(let j=1;j+1<polygon.length;j++)contactPositions.push(...polygon[0],...polygon[j],...polygon[j+1]);}
            if(contactPositions.length){
              const contactGeometry=new T.BufferGeometry();contactGeometry.setAttribute('position',new T.Float32BufferAttribute(contactPositions,3));contactGeometry.setIndex(Array.from({length:contactPositions.length/3},(_,i)=>i));contactGeometry.computeVertexNormals();
              const contactMaterial=new T.MeshBasicMaterial({color:this.joint.bond==='dry'?0x2685b3:0xd3a12c,side:T.DoubleSide,transparent:true,opacity:.88,depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3});
              contactMesh=new T.Mesh(contactGeometry,contactMaterial);group.add(contactMesh);
              const cropContactGeometry=clippedGeometry(T,contactGeometry,this._partCropBounds(name));
              if(cropContactGeometry){cropContactMesh=new T.Mesh(cropContactGeometry,contactMaterial);group.add(cropContactMesh);}
            }
          }
          this.parts.push({name,mesh,solidMaterial:material,fieldMaterial:null,edges,triangleWire,cropTriangleWire,cropMesh,cropEdges,contactMesh,cropContactMesh,jointMember,group,center,size,triangles:indices.length/3,grain:part.grain||null,baseColor:part.color||null});
          triangles+=indices.length/3;
        }
        if(fullBox.isEmpty())throw new Error('This stored assembly has no geometry.');
        this.modelId=id;
        this.size=fullBox.getSize(new T.Vector3());this.diagonal=Math.max(this.size.length(),.001);
        this.modelCenter=fullBox.getCenter(new T.Vector3());
        this.assembly.position.set(-this.modelCenter.x,-this.modelCenter.y,-fullBox.min.z);
        this.target=new T.Vector3(0,0,this.size.z/2);
        this._makeFloor();
        if(this.joint){
          const names=this.joint.partNames||[];
          if(names.length<2||names.some(name=>!this.parts.some(p=>p.name===name)))throw new Error('The stored mating parts for this joint could not be found.');
          if(!this.joint.bounds||this.parts.filter(p=>p.jointMember).some(p=>!p.cropMesh))throw new Error('The stored joint inspection box contains no viewable mating surface.');
          this.jointBounds=new T.Box3(new T.Vector3(...this.joint.bounds[0]),new T.Vector3(...this.joint.bounds[1]));
        }
        this.partSelect.innerHTML='<option value="">All parts</option>'+this.parts.map((part,i)=>(!this.joint||part.jointMember)?`<option value="${i}">${escapeHTML(readerLabel(part.name))}</option>`:'').join('');
        this.container.querySelector('.av-model-summary').textContent=`${this.parts.length} parts · ${[this.size.x,this.size.y,this.size.z].map(n=>(n*1000).toFixed(0)).join(' × ')} mm`;
        this.canvas.setAttribute('aria-label',`Interactive assembly, ${this.parts.length} parts. Drag to rotate, scroll to zoom, right-drag to move the view. Arrow keys rotate, plus and minus zoom, Home resets the view.`);
        this.canvas.removeAttribute('aria-hidden');this.message.hidden=true;
        this.reset();
        this.setAnimation(this.animationEnabled);
        this.cameraView('perspective');
        this._updateSummary();
        await this._loadPhysics(generation);
        if(this.disposed||generation!==this.generation)return this;
        if(this.options.onLoad)this.options.onLoad({id,parts:this.parts.length,triangles});
      }catch(error){if(!this.disposed&&generation===this.generation){this._clearGeometry();this._error(error.message||'The stored assembly could not be displayed.');if(this.options.onError)this.options.onError(error);}}
      return this;
    }
    _makeFloor(){
      const T=this.T;if(this.floor){this.scene.remove(this.floor);this.floor.geometry.dispose();this.floor.material.dispose();}
      const size=Math.max(.25,this.diagonal*1.8),divisions=20;
      this.floor=new T.GridHelper(size,divisions,0xc9d0c3,0xe2e6dc);this.floor.rotation.x=Math.PI/2;this.floor.position.z=-.001;
      this.floor.material.transparent=true;this.floor.material.opacity=.18;this.scene.add(this.floor);
    }
    _clearGeometry(){
      this.selected=null;this.animationPlaying=false;this.animationOrigin=null;
      this._clearBoundaryConditions();
      this._clearConnections();
      this.paperView?.dispose();this.paperView=null;
      this.physics=null;this.scenarioId=null;this.field='solid';
      const checks=this.container?.querySelector('.av-design-checks');if(checks){checks.hidden=true;checks.innerHTML='';}
      for(const part of this.parts){this.assembly?.remove(part.group);part.mesh.geometry.dispose();part.solidMaterial?.dispose();part.fieldMaterial?.dispose();if(!part.solidMaterial)part.mesh.material.dispose();part.edges.geometry.dispose();part.edges.material.dispose();part.triangleWire?.geometry.dispose();part.triangleWire?.material.dispose();part.cropTriangleWire?.geometry.dispose();part.cropMesh?.geometry.dispose();part.cropEdges?.geometry.dispose();part.contactMesh?.geometry.dispose();part.contactMesh?.material.dispose();part.cropContactMesh?.geometry.dispose();}
      this.parts=[];this.selection.textContent='';this.selection.hidden=true;
      this.partSelect.innerHTML='<option value="">All parts</option>';
      this.container.querySelector('.av-model-summary').textContent='';
    }
    _appearance(){
      const T=this.T;if(!T)return;
      const field=this._currentField(),paperMode=this.field==='paper';
      for(let i=0;i<this.parts.length;i++){
        const part=this.parts[i],selected=i===this.selected,context=(this.selected!==null&&!selected)||(this.joint&&!part.jointMember);
        const value=field?.kind==='part'?field.values?.[part.name]:null;
        const spatial=field?.kind==='part'&&this._applySpatialField(part,field);
        const base=this.options.partColors?.[part.name]||this.presentation?.partColors?.[part.name]||part.baseColor||this.options.baseColor||this.presentation?.baseColor||[.89,.79,.64];
        const color=spatial?'#ffffff':field?.kind==='part'?(Number.isFinite(value)?this._scalarColor(value,field):'#b8c0bc'):this._renderColor(base);
        const material=field?.kind==='part'?(part.fieldMaterial||=new T.MeshBasicMaterial({side:T.DoubleSide,toneMapped:false,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})):(part.solidMaterial||part.mesh.material);
        part.mesh.material=material;if(part.cropMesh)part.cropMesh.material=material;
        material.color.set(color);
        material.vertexColors=!!spatial;
        material.emissive?.set(0x000000);if('emissiveIntensity' in material)material.emissiveIntensity=0;
        material.transparent=!!context;material.opacity=context?.12:1;
        material.depthWrite=!context;material.needsUpdate=true;
        const cropped=this.joint&&part.jointMember&&this.jointView==='detail';
        part.mesh.visible=!paperMode&&!cropped;part.edges.visible=!paperMode&&!cropped&&this.edgesVisible;
        if(part.cropMesh)part.cropMesh.visible=!paperMode&&!!cropped;
        if(part.cropEdges)part.cropEdges.visible=!paperMode&&!!cropped&&this.edgesVisible;
        if(part.triangleWire){part.triangleWire.visible=!cropped&&!!spatial;part.triangleWire.material.opacity=context?.045:selected?.32:.22;}
        if(part.cropTriangleWire)part.cropTriangleWire.visible=!!cropped&&!!spatial;
        if(part.paperEntry){
          const entry=part.paperEntry;entry.mesh.visible=paperMode;entry.wire.visible=paperMode;
          if(paperMode){if(part.paperColorKey!==this.scaleMode){entry.update(value=>this._scalarColor(value,field));part.paperColorKey=this.scaleMode;}entry.mesh.material.transparent=!!context;entry.mesh.material.opacity=context?.12:1;entry.mesh.material.depthWrite=!context;entry.mesh.material.needsUpdate=true;entry.wire.material.opacity=context?.045:selected?.32:.22;}
        }
        if(part.contactMesh)part.contactMesh.visible=!cropped&&this.contactsVisible&&this.field==='solid';
        if(part.cropContactMesh)part.cropContactMesh.visible=!!cropped&&this.contactsVisible&&this.field==='solid';
        part.edges.material.color.set(selected?0x275a40:context?0x8b9b8c:0x67543c);part.edges.material.opacity=selected?.9:context?.14:.4;
        part.group.visible=!this.joint||part.jointMember||this.jointView==='assembly';
      }
      const name=this.selected!==null?this.parts[this.selected]?.name:null;
      for(const item of this.connectionMeshes||[]){
        const related=!name||item.connection.partNames.includes(name);
        const inScope=!this.joint||this.jointView==='assembly'||(item.connection.partNames.every(n=>this.joint.partNames.includes(n))&&(!this.joint.contactIds||this.joint.contactIds.includes(item.connection.id)));
        const visible=field?.kind!=='part'&&field?.kind!=='paper'&&related&&inScope&&(this.jointsVisible||this.field==='utilization')&&(!this.joint||this.contactsVisible);
        const cropped=this.joint&&this.jointView==='detail';
        item.mesh.visible=visible&&!cropped;
        if(item.cropMesh)item.cropMesh.visible=visible&&!!cropped;
        const value=field?.kind==='joint'?field.values?.[item.connection.id]:null;
        item.mesh.material.color.set(field?.kind==='joint'?(Number.isFinite(value)?this._scalarColor(value,field):'#b8c0bc'):(item.connection.bond==='dry'?'#2685b3':'#d3a12c'));
      }
      if(this.floor)this.floor.visible=!this.joint||this.jointView==='assembly';
      const jointsButton=this.container.querySelector('[data-av="joints"]'),contactToggle=this.container.querySelector('[data-av-contacts]');
      jointsButton?.setAttribute('aria-pressed',String(field?.kind!=='part'&&field?.kind!=='paper'&&(this.jointsVisible||this.field==='utilization')));
      for(const control of [jointsButton,contactToggle])if(control){control.disabled=field?.kind==='part'||field?.kind==='paper';control.title=control.disabled?'Choose Solid or Joint score to highlight the faces where parts meet. Point-by-point fields show the surface triangles.':'';}
      this._updateBoundaryVisibility();
    }
    async _loadPhysics(generation){
      const data=await loadPhysics(this.modelId);
      if(this.disposed||generation!==this.generation)return;
      this.physics=data;
      const recorded=window.RESULTS?.designs?.[this.modelId]||window.RESULTS?.edits?.[this.modelId];
      this.scenarios=data?.scenarios||recorded?.scenarios||[];
      this.scenarios=this.scenarios.map(s=>({...s,id:String(s.id||s.code||s.name)}));
      const fallback=Object.entries(window.JOINT_DETAILS||{}).filter(([,j])=>j.modelId===this.modelId).map(([id,j])=>({...j,id,faces:j.contactFaces}));
      this._makeConnections(data?.joints||fallback);
      const chooser=this.container.querySelector('[data-av="scenario"]');
      chooser.disabled=!this.scenarios.length;
      chooser.innerHTML=this.scenarios.length?this.scenarios.map(s=>{const label=readerLabel(s.label||s.id);return `<option value="${escapeHTML(s.id)}">${escapeHTML(s.kind==='own-test'||label.startsWith(s.id)?label:`${s.id} · ${label}`)}</option>`;}).join(''):'<option value="">No load cases available</option>';
      const wanted=this.options.scenario;
      this.scenarioId=this.scenarios.find(s=>s.id===wanted)?.id||this.scenarios.find(s=>s.id==='S02')?.id||(this.scenarios.find(s=>s.qualified!==false&&s.status!=='NOT EVALUABLE')||this.scenarios[0])?.id||null;
      await this._loadPaperDiagnostic(generation);if(this.disposed||generation!==this.generation)return;
      this.field=this.options.field||'solid';
      if(this.field==='paper'&&this.jointView!=='detail')this.field='solid';
      if(this.scenarioId)chooser.value=this.scenarioId;
      this._updatePhysicsUI();
      this._setBoundaryConditions();
      this._appearance();
    }
    async _loadPaperDiagnostic(generation){
      const descriptor=this.joint?.paperField;if(!descriptor||!window.BUILD_PAPER_UTILIZATION)return;
      const cache=await loadPaperField(descriptor);if(!cache||this.disposed||generation!==this.generation)return;
      const built=window.BUILD_PAPER_UTILIZATION(this.T,cache,this.joint,{clipGeometry:(geometry,name)=>clippedGeometry(this.T,geometry,this._partCropBounds(name))});
      if(!built?.field||!this.joint.partNames.every(name=>built.byPart[name])){built?.dispose();return;}
      this.paperView=built;
      for(const [name,entry] of Object.entries(built.byPart)){const part=this.parts.find(p=>p.name===name);if(!part)continue;part.paperEntry=entry;entry.mesh.userData.partIndex=this.parts.indexOf(part);part.group.add(entry.mesh,entry.wire);entry.mesh.visible=false;entry.wire.visible=false;}
    }
    _clearConnections(){
      for(const item of this.connectionMeshes||[]){
        item.mesh.parent?.remove(item.mesh);item.mesh.geometry.dispose();item.mesh.material.dispose();
        if(item.cropMesh){item.cropMesh.parent?.remove(item.cropMesh);item.cropMesh.geometry.dispose();}
      }
      this.connectionMeshes=[];this.connections=[];
    }
    _makeConnections(records){
      this._clearConnections();
      const T=this.T;
      this.connections=(records||[]).filter(j=>Array.isArray(j.partNames)&&j.partNames.length>=2&&j.partNames.every(name=>this.parts.some(p=>p.name===name)));
      for(const connection of this.connections){
        for(const [name,faces] of Object.entries(connection.faces||{})){
          const part=this.parts.find(p=>p.name===name);if(!part)continue;
          let vertices;
          if(faces?.encoding==='f32-triangles-base64')vertices=decode(faces.data,Float32Array);
          else if(Array.isArray(faces)){vertices=[];for(const face of faces){const polygon=face.p||face;if(!Array.isArray(polygon)||polygon.length<3||!Array.isArray(polygon[0]))continue;for(let i=1;i+1<polygon.length;i++)vertices.push(...polygon[0],...polygon[i],...polygon[i+1]);}}
          else continue;
          if(!vertices.length)continue;
          const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geometry.setIndex(Array.from({length:vertices.length/3},(_,i)=>i));geometry.computeVertexNormals();
          const material=new T.MeshBasicMaterial({color:connection.bond==='dry'?0x2685b3:0xd3a12c,side:T.DoubleSide,transparent:true,opacity:.9,depthWrite:false,depthTest:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
          const mesh=new T.Mesh(geometry,material);mesh.renderOrder=4;part.group.add(mesh);
          let cropMesh=null;
          if(this.joint?.bounds){const crop=clippedGeometry(T,geometry,this._partCropBounds(name));if(crop){cropMesh=new T.Mesh(crop,material);cropMesh.renderOrder=4;part.group.add(cropMesh);}}
          this.connectionMeshes.push({connection,mesh,cropMesh});
        }
      }
    }
    _currentField(){return this.field==='solid'?null:this.field==='paper'?this.paperView?.field||null:this.physics?.fields?.[this.scenarioId]?.[this.field]||null;}
    _renderColor(value){
      return Array.isArray(value)?new this.T.Color().setRGB(value[0],value[1],value[2],this.T.SRGBColorSpace):value;
    }
    _applySpatialField(part,field){
      const spatial=field.spatial?.parts?.[part.name];
      if(!spatial?.data)return false;
      const key=`${this.scenarioId}:${this.field}:${this.scaleMode}`;
      if(part.spatialKey===key)return true;
      const values=decode(spatial.data,Float32Array),geometry=part.mesh.geometry,count=geometry.getAttribute('position').count;
      if(values.length!==count)return false;
      let attribute=geometry.getAttribute('color');
      if(!attribute){attribute=new this.T.BufferAttribute(new Float32Array(count*3),3);geometry.setAttribute('color',attribute);}
      const gray=new this.T.Color('#b8c0bc');
      for(let i=0;i<count;i++){const color=Number.isFinite(values[i])?this._scalarColor(values[i],field):gray;attribute.setXYZ(i,color.r,color.g,color.b);}
      attribute.needsUpdate=true;
      if(part.cropMesh&&this.joint?.bounds){const cropped=clippedGeometry(this.T,geometry,this._partCropBounds(part.name));if(cropped){part.cropMesh.geometry.dispose();part.cropMesh.geometry=cropped;}}
      part.spatialKey=key;
      return true;
    }
    _fieldAvailable(name){
      if(name==='solid')return true;
      if(name==='paper')return !!this.joint?.paperField&&!!this.paperView?.field?.available&&this.scenarioId===(this.joint.paperField.scenario||'M01')&&this.scenarios?.find(s=>s.id===this.scenarioId)?.qualified!==false;
      const scenario=this.scenarios?.find(s=>s.id===this.scenarioId),field=this.physics?.fields?.[this.scenarioId]?.[name];
      if(scenario?.qualified===false||!field||field.available===false)return false;
      const names=field.kind==='joint'?(this.connections||[]).map(j=>j.id):this.parts.map(p=>p.name);
      return names.some(id=>Number.isFinite(field.values?.[id]));
    }
    _fieldStatistics(field){
      let stats=scalarScales.get(field);if(stats)return stats;
      const values=[];
      if(field.spatial?.available!==false)for(const part of Object.values(field.spatial?.parts||{}))if(part.data)for(const value of decode(part.data,Float32Array))if(Number.isFinite(value))values.push(value);
      const spatial=values.length>0;
      if(!spatial)for(const value of Object.values(field.values||{}))if(Number.isFinite(value))values.push(value);
      values.sort((a,b)=>a-b);
      const rank=Math.max(0,(values.length-1)*.99),lo=Math.floor(rank),hi=Math.ceil(rank);
      const p99=values.length?values[lo]+(values[hi]-values[lo])*(rank-lo):0;
      let maximum=values.at(-1)||0;
      for(const value of Object.values(field.values||{}))if(Number.isFinite(value))maximum=Math.max(maximum,value);
      stats={p99,maximum,minimum:values[0]||0,count:values.length,spatial,colors:['#285fb4','#21a5bb','#92c96c','#f1ca53','#ce483b'].map(c=>new this.T.Color(c)),color:new this.T.Color()};
      scalarScales.set(field,stats);return stats;
    }
    _fieldAllowance(field){
      if(field.metric==='scored-ec5'||field.metric==='nodal-ec5'||field.metric==='paper-utilization'||field.kind==='joint')return {available:true,value:1,unit:'η',source:field.metric==='nodal-ec5'?'1 is the local strength reference. Wood score assesses how much wood is affected before deciding pass or fail.':'η is the fraction of capacity used; 1 is the limit.'};
      if(this.field==='stress')return {available:false,unit:field.unit,reason:'Stress has no single allowable limit: wood strength depends on grain direction and loading type. Use Wood score for the strength check.'};
      if(this.field==='displacement')return {available:false,unit:field.unit,reason:'Total movement has no single benchmark limit. Shelf movement relative to supports and sideways drift are checked separately. Design-test requirements are listed under Design criteria.'};
      const recorded=this.scenarios?.find(s=>s.id===this.scenarioId)?.limits?.[this.field]||field.allowable;
      if(recorded)return recorded.available&&Number.isFinite(recorded.value)&&recorded.value>0?recorded:{...recorded,available:false};
      if(field.kind==='joint')return {available:true,value:1,unit:'η',source:'Recorded joint capacity utilization'};
      return {available:false,unit:field.unit,reason:this.field==='stress'?'Stress has no single allowable limit because wood strength depends on grain direction and loading type.':'Total movement has no single limit. The checks assess shelf movement relative to supports and sideways drift separately.'};
    }
    _scalarColor(value,field){
      const stats=this._fieldStatistics(field),allowable=stats.allowance||this._fieldAllowance(field);
      const maximum=Math.max(Number.EPSILON,this.scaleMode==='allowable'&&allowable.available?allowable.value:stats.p99);
      const fraction=Math.max(0,Math.min(1,value/maximum)),position=fraction*(stats.colors.length-1),index=Math.min(stats.colors.length-2,Math.floor(position));
      return stats.color.copy(stats.colors[index]).lerp(stats.colors[index+1],position-index);
    }
    setScaleMode(mode){
      const field=this._currentField();if(!field||!['p99','allowable'].includes(mode)||mode==='allowable'&&!this._fieldAllowance(field).available)return;
      this.scaleMode=mode;this._updatePhysicsUI();this._appearance();
    }
    _clearBoundaryConditions(){
      for(const item of this.boundaryObjects||[]){item.label?.remove();item.object.parent?.remove(item.object);item.object.traverse(child=>{child.geometry?.dispose();if(Array.isArray(child.material))child.material.forEach(m=>m.dispose());else child.material?.dispose();});}
      this.boundaryObjects=[];this.boundaryConditions=null;
      const legend=this.container?.querySelector('.av-boundary-legend');if(legend)legend.hidden=true;
    }
    _renderLoadRecords(load){
      if(load.componentsVerified!==true||!Array.isArray(load.components)||!load.components.length)return [load];
      const components=load.components,patches=load.footprint?.patches;
      if(components.some(c=>!this.parts.some(p=>p.name===c.partName)||!Array.isArray(c.forceN)||c.forceN.length!==3||!c.forceN.every(Number.isFinite)||!Array.isArray(c.position)||c.position.length!==3||!c.position.every(Number.isFinite)))return [load];
      const sum=components.reduce((v,c)=>v.add(new this.T.Vector3(...c.forceN)),new this.T.Vector3()),total=new this.T.Vector3(...(load.forceN||[0,0,0]));
      if(sum.distanceTo(total)>1e-6*Math.max(1,total.length()))return [load];
      const perPartFootprints=Array.isArray(patches)&&components.every(c=>patches.some(p=>p.partName===c.partName&&p.triangles));
      return components.map((c,index)=>{
        const ownPatches=perPartFootprints?patches.filter(p=>p.partName===c.partName):[],area=ownPatches.reduce((value,p)=>value+(Number(p.areaM2)||0),0);
        const areaM2=Number.isFinite(c.areaM2)?c.areaM2:area>0?area:undefined;
        const footprint=perPartFootprints?{...load.footprint,partName:c.partName,partNames:[c.partName],patches:ownPatches,areaM2}:undefined;
        return {...load,...c,partNames:[c.partName],magnitudeN:Math.hypot(...c.forceN),areaM2,source:load.componentSource||c.source,footprint,sharedFootprint:!perPartFootprints&&index===0?load:undefined,components:undefined,componentsVerified:undefined};
      });
    }
    _setBoundaryConditions(){
      this._clearBoundaryConditions();
      if(!this.T||!this.assembly)return;
      const T=this.T,scenario=this.scenarios?.find(s=>s.id===this.scenarioId),bc=scenario?.boundaryConditions;
      this.boundaryConditions=bc||null;
      if(!bc||bc.available===false){this._updateBoundaryVisibility();return;}
      const length=Math.max(.025,Math.min(.22,(this.joint&&this.jointView==='detail'?this.jointBounds?.getSize(new T.Vector3()).length():this.diagonal||1)*.16));
      const attach=(kind,record,object)=>{
        const names=[...new Set([record.partName,...(record.partNames||[])].filter(name=>this.parts.some(p=>p.name===name)))];
        const part=names.length===1?this.parts.find(p=>p.name===names[0]):null;
        (part?.group||this.assembly).add(object);object.userData.boundaryCondition={kind,record};
        object.traverse(child=>{child.renderOrder=6;if(child.material&&!child.userData.loadFootprint){child.material.depthTest=false;child.material.depthWrite=false;}});
        const item={kind,object,record,partName:part?.name||null,followPartNames:part?[]:names};this.boundaryObjects.push(item);return item;
      };
      for(const support of bc.supports||[]){
        if(!Array.isArray(support.position)||support.position.length!==3)continue;
        const object=new T.Group(),normal=new T.Vector3(...(support.normal||[0,0,1])).normalize(),point=new T.Vector3(...support.position);
        const radius=Math.max(.004,Math.min(length*.2,Math.sqrt(Math.max(support.areaM2||0,0)/Math.PI)||length*.1));
        const marker=new T.Mesh(new T.RingGeometry(radius*.65,radius,24),new T.MeshBasicMaterial({color:0x27866b,side:T.DoubleSide,transparent:true,opacity:.95}));
        marker.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),normal);marker.position.copy(point).addScaledVector(normal,.0003);object.add(marker);
        if(support.bounds?.length===2){const box=new T.Box3(new T.Vector3(...support.bounds[0]),new T.Vector3(...support.bounds[1]));object.add(new T.Box3Helper(box,0x27866b));}
        attach('support',support,object);
      }
      for(const load of (bc.loads||[]).flatMap(record=>this._renderLoadRecords(record))){
        if(!Array.isArray(load.position)||load.position.length!==3)continue;
        const vector=new T.Vector3(...(Array.isArray(load.forceN)?load.forceN:load.direction||[0,0,-1]));
        if(vector.lengthSq()<1e-20)continue;
        const magnitude=Number.isFinite(load.magnitudeN)?load.magnitudeN:vector.length();
        const direction=vector.normalize(),end=new T.Vector3(...load.position),origin=end.clone().addScaledVector(direction,-length),object=new T.Group();
        const arrow=new T.ArrowHelper(direction,origin,length,0xc84c3e,length*.25,length*.13);object.add(arrow);
        const item=attach('load',load,object);item.arrow=arrow;item.magnitudeN=magnitude;item.labelAnchor=origin.clone().addScaledVector(direction,-length*.12);
        const footprintLoads=[load,...(load.sharedFootprint?[load.sharedFootprint]:[])];
        const pieces=footprintLoads.flatMap(sourceLoad=>(window.CREATE_LOAD_FOOTPRINT_GEOMETRIES?.(T,sourceLoad,{detail:!!this.joint&&this.jointView==='detail',cropBoundsForPart:name=>this._partCropBounds(name),clipGeometry:(geometry,name)=>clippedGeometry(T,geometry,this._partCropBounds(name))})||[]).map(piece=>({...piece,sourceLoad,shared:sourceLoad!==load})));
        item.footprints=[];
        for(const piece of pieces){
          if(!piece.geometry)continue;
          const group=new T.Group();
          const material=new T.MeshBasicMaterial({color:0xc84c3e,side:T.DoubleSide,transparent:true,opacity:piece.equivalent?.12:.24,depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-5,polygonOffsetUnits:-5});
          const mesh=new T.Mesh(piece.geometry,material);mesh.userData.loadFootprint=true;group.add(mesh);
          const edges=new T.LineSegments(new T.EdgesGeometry(piece.geometry,25),new T.LineBasicMaterial({color:0xbb3c30,transparent:true,opacity:.8,depthWrite:false}));edges.userData.loadFootprint=true;group.add(edges);
          const record={...piece.sourceLoad,partName:piece.partName||piece.sourceLoad.partName,partNames:piece.partName?[piece.partName]:(piece.partNames||piece.sourceLoad.partNames)};
          const footprint=attach('footprint',record,group);footprint.exact=piece.exact;footprint.equivalent=piece.equivalent;footprint.shared=piece.shared;footprint.source=piece.source;footprint.sourceBounds=piece.geometry.boundingBox?.clone();item.footprints.push(footprint);
          if(piece.shared&&piece.equivalent){
            const host=this.container.querySelector('.av-load-labels');if(host){const label=document.createElement('span');label.className='av-load-label av-load-area-label';const force=Number.isFinite(piece.sourceLoad.magnitudeN)?piece.sourceLoad.magnitudeN:Math.hypot(...piece.sourceLoad.forceN);label.textContent=`${force.toFixed(1)} N total · combined area`;label.title='This illustrative area represents the combined load. Each part’s force comes from the calculation, but separate loaded areas are not known.';host.appendChild(label);footprint.label=label;footprint.labelAnchor=piece.geometry.boundingBox.getCenter(new T.Vector3());}
          }
        }
        const labelHost=this.container.querySelector('.av-load-labels');
        if(labelHost){
          const label=document.createElement('span');label.className='av-load-label';
          const approximate=item.footprints.some(p=>p.equivalent&&!p.shared),resultant=item.followPartNames.length>1;
          label.textContent=`${magnitude<.1?magnitude.toPrecision(2):magnitude.toFixed(1)} N${resultant?' total':''}${approximate?' · illustrative area':''}`;
          label.title=`Force in newtons (N). ${resultant?'Combined force; follows the average movement of the loaded parts. ':''}${Number.isFinite(load.areaM2)?`Loaded area: ${(load.areaM2*1e6).toFixed(0)} mm². `:''}${approximate?'The area is correct, but its illustrated shape is approximate.':''}`;
          labelHost.appendChild(label);item.label=label;
        }
      }
      if(bc.gravity?.enabled){
        const record={...bc.gravity,position:[this.modelCenter.x,this.modelCenter.y,this.modelCenter.z+this.size.z*.35]},direction=new T.Vector3(...(bc.gravity.direction||[0,0,-1])).normalize();
        const arrow=new T.ArrowHelper(direction,new T.Vector3(...record.position).addScaledVector(direction,-length),length,0xb77a2e,length*.22,length*.12);attach('gravity',record,arrow);
      }
      this._updateBoundaryTransforms();this._updateBoundaryVisibility();
    }
    _updateBoundaryTransforms(){
      if(!this.T)return;
      for(const item of this.boundaryObjects||[])if(item.followPartNames?.length){
        const shift=new this.T.Vector3();let count=0;
        for(const name of item.followPartNames){const part=this.parts.find(p=>p.name===name);if(part){shift.add(part.group.position);count++;}}
        if(count)item.object.position.copy(shift.divideScalar(count));
      }
    }
    _updateBoundaryLabels(){
      if(!this.camera||!this.stage)return;
      this.assembly?.updateMatrixWorld(true);this.camera.updateMatrixWorld();
      for(const item of this.boundaryObjects||[]){
        if(!item.label)continue;
        if(!item.object.visible){item.label.hidden=true;continue;}
        const point=item.object.localToWorld(item.labelAnchor.clone()).project(this.camera);
        item.label.hidden=point.z< -1||point.z>1||Math.abs(point.x)>1||Math.abs(point.y)>1;
        if(!item.label.hidden){item.label.style.left=`${(point.x+1)*this.stage.clientWidth/2}px`;item.label.style.top=`${(1-point.y)*this.stage.clientHeight/2}px`;}
      }
    }
    _updateBoundaryVisibility(){
      const button=this.container?.querySelector('[data-av="boundary"]');button?.setAttribute('aria-pressed',String(this.boundaryVisible));
      let visible=0;
      for(const item of this.boundaryObjects||[]){
        let within=true;
        if(this.joint&&this.jointView==='detail'){
          if(item.sourceBounds)within=!!this.jointBounds?.intersectsBox(item.sourceBounds);
          else{const p=item.record.position,bounds=this._partCropBounds(item.partName);within=!!p&&!!bounds&&p.every((n,i)=>n>=bounds[0][i]&&n<=bounds[1][i]);}
        }
        const part=item.partName?this.parts.find(p=>p.name===item.partName):null;
        const related=!item.followPartNames?.length||item.followPartNames.some(name=>this.parts.find(p=>p.name===name)?.group.visible);
        item.object.visible=this.boundaryVisible&&within&&related&&(!part||part.group.visible);if(item.object.visible)visible++;
        if(item.label)item.label.hidden=!item.object.visible;
      }
      const legend=this.container?.querySelector('.av-boundary-legend');if(!legend)return;
      const bc=this.boundaryConditions;
      legend.title=bc?explanation(bc.note,'Supports and loads are shown where they act on the furniture.'):'';
      legend.hidden=!this.boundaryVisible||!bc;
      if(!this.boundaryVisible||!bc)return;
      if(bc.available===false){legend.textContent=explanation(bc.note,'Loads and supports are unavailable for this load case.');return;}
      if(!visible&&this.joint&&this.jointView!=='assembly'){legend.textContent='Loads and supports are outside this view. Choose Assembly context to see them.';return;}
      const loadCount=(bc.loads||[]).length,fixedCount=(bc.supports||[]).filter(s=>s.type==='fixed').length,contactCount=(bc.supports||[]).length-fixedCount;
      const magnitudes=(bc.loads||[]).map(load=>Number.isFinite(load.magnitudeN)?load.magnitudeN:Array.isArray(load.forceN)?Math.hypot(...load.forceN):0),sum=magnitudes.reduce((a,b)=>a+b,0);
      const gravity=bc.gravity?.enabled?`<span class="av-bc-gravity">↓ Self-weight · ${Number(bc.gravity.accelerationMps2||9.81).toFixed(2)} m/s²</span>`:'';
      const equivalent=(this.boundaryObjects||[]).filter(item=>item.kind==='load'&&item.footprints?.some(p=>p.equivalent)).length;
      legend.innerHTML=`<strong>Loads &amp; supports</strong><span class="av-bc-support">○ ${contactCount} contact support${contactCount===1?'':'s'}${fixedCount?` · ${fixedCount} fixed regions`:''}</span><span class="av-bc-load">→ ${loadCount} applied load${loadCount===1?'':'s'}${sum?` · total force magnitudes ${sum.toFixed(1)} N`:''}</span>${gravity}${loadCount?`<small>Red: loaded area · force labels in newtons (N)${equivalent?` · ${equivalent} approximate shape${equivalent===1?'':'s'} with the correct area`:''}</small>`:''}`;
      this._updateBoundaryLabels();
    }
    _updatePhysicsUI(){
      if(!this._fieldAvailable(this.field))this.field='solid';
      const fieldTitles={solid:'Solid parts and their connections',stress:'Stress in megapascals (MPa): 1 MPa equals 1 N/mm²',woodNodal:'Point-by-point wood strength values; use Wood score for the pass/fail assessment',wood:'Wood strength score, accounting for the amount of affected wood',displacement:'Total movement in millimeters (mm)',utilization:'One capacity score for each connection; 1 is the limit',paper:'Paper figure values: local wood and connection strength on the calculated surface'};
      for(const button of this.container.querySelectorAll('[data-av-field]')){const name=button.dataset.avField,f=name==='paper'?this.paperView?.field:this.physics?.fields?.[this.scenarioId]?.[name];button.disabled=!this._fieldAvailable(name);button.setAttribute('aria-pressed',String(name===this.field));button.title=name==='paper'&&this.scenarioId!==(this.joint?.paperField?.scenario||'M01')?'The paper figure shows load case M01. Select M01 or choose another field.':f?.available===false?explanation(f.reason,'No reliable values are available for this field.'):fieldTitles[name]||'Choose this view';}
      for(const control of this.container.querySelectorAll('[data-av-joint]')){control.disabled=this.field==='paper'&&control.dataset.avJoint!=='detail';control.title=control.disabled?'The paper values cover only this close-up. Choose another field to see full parts or the assembly.':'';}
      const scenario=this.scenarios?.find(s=>s.id===this.scenarioId),summary=this.container.querySelector('.av-physics-summary');
      summary.hidden=!scenario;
      const outcome=String(scenario?.status||'').trim().toUpperCase();
      summary.dataset.outcome=outcome==='FAIL'?'fail':outcome==='PASS'&&scenario?.qualified!==false?'pass':scenario?.qualified===false||outcome==='NOT EVALUABLE'?'unqualified':'neutral';
      if(scenario){
        const metric=(value,label)=>Number.isFinite(value)?`${label} ${Number(value).toFixed(2)}`:null;
        const status=scenario.status==='NOT EVALUABLE'?'Simulation not validated':scenario.status||'';
        const metrics=[status,metric(scenario.wood,'Wood η'),metric(scenario.glue,'Glue η'),metric(scenario.contact,'Contact η'),Number.isFinite(scenario.disp_mm)?`Displacement ${scenario.disp_mm.toFixed(3)} mm`:null].filter(Boolean);
        summary.textContent=metrics.join(' · ');
        if(scenario.qualified===false){const reason=Object.values(this.physics?.fields?.[this.scenarioId]||{}).find(f=>f.available===false&&f.reason)?.reason;summary.textContent=`Reported result: ${summary.textContent} · ${explanation(reason,'The simulation has not been validated for this design.')}`;}
        else if(!this.physics?.fields?.[this.scenarioId])summary.textContent+=' · Point-by-point results are unavailable for this load case';
      }
      const checks=this.container.querySelector('.av-design-checks');
      if(checks){const open=Array.from(checks.querySelectorAll('details')).map(detail=>detail.open);checks.hidden=!scenario?.checks||!window.RENDER_ACCEPTANCE_CHECKS;checks.innerHTML=checks.hidden?'':window.RENDER_ACCEPTANCE_CHECKS(scenario.checks);Array.from(checks.querySelectorAll('details')).forEach((detail,i)=>{if(open[i])detail.open=true;});}
      const legend=this.container.querySelector('.av-field-legend'),field=this._currentField();
      legend.hidden=!field;
      if(field){
        const spatial=field.spatial?.available!==false&&Object.keys(field.spatial?.parts||{}).length>0;
        const stats=this._fieldStatistics(field),allowable=this._fieldAllowance(field);stats.allowance=allowable;
        if(this.scaleMode==='allowable'&&!allowable.available)this.scaleMode='p99';
        const format=value=>!Number.isFinite(value)?'—':value===0?'0':Math.abs(value)<.01?value.toExponential(2):value.toFixed(2);
        const titles={wood:'Wood strength score',woodNodal:'Point-by-point wood strength',paper:'Paper figure: combined strength values',utilization:'Connection strength score',displacement:spatial?'Total movement':'Maximum movement by part'};
        const label=titles[this.field]||readerLabel(spatial?(field.spatial.metricLabel||(field.label||'').replace(/^Part maximum absolute/i,'Absolute').replace(/^Part maximum principal/i,'Maximum principal')):field.label||'Maximum stress by part');
        const description=field.metric==='paper-utilization'?'Shows the paper’s combined wood-and-connection strength values on the calculated surface. Figure data are rounded; these local colors do not replace Wood score or Joint score.':field.metric==='nodal-ec5'?'Each color shows local wood strength demand relative to capacity. A small hotspot above 1 does not alone fail the design: Wood score also accounts for how much wood is affected.':field.metric==='scored-ec5'?`One strength score per part: the highest η reached by ${Number.isFinite(field.minStressedVolumeM3)?`at least ${format(field.minStressedVolumeM3*1e6)} cm³ of wood`:'the assessed volume of wood'}; smaller parts use a volume-weighted mean. Point-by-point peaks are shown separately.`:field.kind==='joint'?'One score per connection, accounting for the stressed contact area and the whole connection. These colors do not imply a point-by-point field. A score above 1 exceeds capacity.':spatial?'Colors blend across surface triangles using the nearest calculated point on the same part.':'Each part is colored by its recorded maximum.';
        const unit=field.unit==='ratio'?'η':field.unit||'',unitNote=allowable.available?'η is the fraction of capacity used; 1 is the reference limit. ':unit==='MPa'?'MPa measures stress: 1 MPa = 1 N/mm². ':unit==='mm'?'mm means millimeters. ':'';
        const range=(mode,title,value,available,reason='')=>`<button type="button" class="av-scale-card" data-av-scale="${mode}" aria-pressed="${this.scaleMode===mode}" ${available?'':'disabled'} title="${escapeHTML(explanation(reason,'Use this color range'))}"><span class="av-scale-title">${title}</span><span class="av-legend-gradient"></span><span class="av-legend-values"><span>0</span><span>${available?`${format(Math.max(0,value))} ${escapeHTML(unit)}`:'No single allowable limit'}</span></span></button>`;
        legend.innerHTML=`<strong>${escapeHTML(label)}${allowable.available?' <span class="av-capacity-badge">η limit 1</span>':''}</strong><div class="av-scale-bars">${range('p99','0 → 99th percentile',stats.p99,true,'This upper end covers 99% of values in the load case; higher values share the top color.')}${range('allowable','0 → allowable limit',allowable.value,allowable.available,allowable.reason||allowable.source)}</div><small>Observed maximum: ${format(stats.maximum)} ${escapeHTML(unit)}. ${escapeHTML(unitNote+description)} Values above the active range use the highest color. ${stats.minimum<0?'Negative values use the zero color. ':''}Gray: no matching calculated value.</small>`;
        legend.title=field.spatial?.available===false?explanation(field.spatial.reason,'Point-by-point results are unavailable; the part maximum is shown instead.'):'';
      }
      if(this.joint)this._updateSummary();
    }
    setScenario(id){
      if(!this.scenarios?.some(s=>s.id===id))return;
      this.scenarioId=id;this.container.querySelector('[data-av="scenario"]').value=id;
      this._updatePhysicsUI();this._setBoundaryConditions();this._appearance();
    }
    setField(name){
      if(!['solid','stress','wood','woodNodal','displacement','utilization','paper'].includes(name)||!this._fieldAvailable(name))return;
      this.field=name;if(name==='utilization')this.jointsVisible=true;
      if(name==='wood'||name==='woodNodal'||name==='utilization'||name==='paper')this.scaleMode='allowable';
      if(name==='paper'&&this.jointView!=='detail')this.setJointView('detail');
      this._updatePhysicsUI();this._appearance();
    }
    pauseAnimation(){this.setAnimation(false);}
    setAnimation(playing){
      this.animationEnabled=!!playing&&this._motionAvailable();
      this.animationPlaying=this.animationEnabled&&this.parts.length>0;
      this.animationOrigin=null;
      const button=this.container?.querySelector('[data-av="animation"]');
      if(button){button.textContent='Toggle animate';button.disabled=!this._motionAvailable();button.title=!this._motionAvailable()?motionExplanation(this.joint):(this.animationEnabled?'Pause the parts moving apart':'Animate the parts moving apart');button.setAttribute('aria-pressed',String(this.animationEnabled));}
      const slider=this.container?.querySelector('[data-av="explode"]');if(slider){slider.disabled=!this._motionAvailable();slider.title=this._motionAvailable()?'Move parts apart for inspection; this pauses animation.':motionExplanation(this.joint);}
    }
    _animateExplosion(timestamp){
      if(!this.animationPlaying||!this.parts.length)return;
      if(this.animationOrigin===null||this.animationOrigin===undefined){const phase=Math.acos(1-2*(this.explosion||0));this.animationOrigin=timestamp-phase*10000/(2*Math.PI);}
      const phase=(timestamp-this.animationOrigin)*2*Math.PI/10000;
      this.setExplode((1-Math.cos(phase))/2);
    }
    _updateSummary(){
      if(!this.parts.length)return;
      if(this.joint){
        const count=this.parts.filter(p=>p.jointMember).length;
        this.container.querySelector('.av-model-summary').textContent=this.jointView==='assembly'?`${count} connected parts highlighted · ${this.parts.length} parts in assembly`:`${count} connected parts · ${this.jointView==='detail'?'close-up':'complete parts'}`;
        const note=this.container.querySelector('.av-joint-note');if(note){const fieldKind=this._currentField()?.kind;const contact=fieldKind==='joint'?'colors show joint utilization':['part','paper'].includes(fieldKind)?'surface colors shown · connection scores hidden':this.joint.bond==='dry'?'blue: unglued contact':'gold: glued faces';const scope=this.jointView==='detail'?`Close-up · open cut edges mark the crop · ${contact}`:this.jointView==='assembly'?'Connected parts highlighted · other parts are see-through':'Complete shapes of the connected parts';note.textContent=this._motionAvailable()?scope:`${motionExplanation(this.joint)} · ${scope}`;}
        const scopes={detail:'connection close-up',parts:'complete connected parts',assembly:'whole assembly'};
        this.canvas.setAttribute('aria-label',`Interactive connection, ${count} parts. Drag to rotate, scroll to zoom, select a part to inspect it. Showing the ${scopes[this.jointView]}.`);
      }
    }
    setJointView(view){
      if(!this.joint||!['detail','parts','assembly'].includes(view)||this.field==='paper'&&view!=='detail')return;
      this.jointView=view;this.selectPart(null);
      this.container.querySelectorAll('[data-av-joint]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.avJoint===view)));
      this._setBoundaryConditions();this._appearance();this._updateSummary();this.cameraView('perspective');
    }
    selectPart(index){
      this.selected=index!==null&&this.parts[index]?index:null;
      if(this.selected!==null)this.jointsVisible=true;
      this.partSelect.value=this.selected===null?'':String(this.selected);
      const part=this.selected!==null?this.parts[this.selected]:null;
      this.selection.hidden=!part;
      if(part){const grain=part.grain?' · grain direction included in strength checks':'';const count=(this.connections||[]).filter(j=>j.partNames.includes(part.name)).length;this.selection.textContent=`${readerLabel(part.name)} · ${[part.size.x,part.size.y,part.size.z].map(v=>(v*1000).toFixed(1)).join(' × ')} mm · ${count} connections${grain}`;}
      this._appearance();
      this.cameraView('perspective');
      if(this.options.onSelect)this.options.onSelect(part?{index:this.selected,name:part.name}:null);
    }
    _pick(event){
      if(!this.raycaster||!this.parts.length)return;
      const rect=this.canvas.getBoundingClientRect();this.pointer.set((event.clientX-rect.left)/rect.width*2-1,-((event.clientY-rect.top)/rect.height)*2+1);this.raycaster.setFromCamera(this.pointer,this.camera);
      const hit=this.raycaster.intersectObjects(this.parts.filter(p=>p.group.visible&&(!this.joint||p.jointMember)).map(p=>this.joint&&this.jointView==='detail'?(this.field==='paper'?p.paperEntry?.mesh:p.cropMesh):p.mesh).filter(Boolean),false)[0];this.selectPart(hit?hit.object.userData.partIndex:null);
    }
    setExplode(factor){
      this.explosion=this._motionAvailable()?Math.max(0,Math.min(1,Number(factor)||0)):0;
      this.container.querySelector('[data-av="explode"]').value=Math.round(this.explosion*100);this.container.querySelector('[data-av="explode-value"]').textContent=`${Math.round(this.explosion*100)}%`;
      if(!this.modelCenter)return;
      const focused=this.selected!==null?this.parts[this.selected]:null,previous=focused?.group.position.clone();
      for(const part of this.parts){
        if(this.joint){const vector=this.joint.explodeVectors?.[part.name]||[0,0,0];part.group.position.set(...vector).multiplyScalar(this.explosion);}
        else{const direction=part.center.clone().sub(this.modelCenter);if(direction.lengthSq()>.000000001)direction.normalize();part.group.position.copy(direction).multiplyScalar(this.diagonal*.22*this.explosion);}
      }
      if(previous&&this.camera&&this.controls){const shift=focused.group.position.clone().sub(previous);this.controls.target.add(shift);this.camera.position.add(shift);}
      this._updateBoundaryTransforms();
    }
    cameraView(view='perspective'){
      if(!this.camera||!this.target||!this.parts.length)return;
      const T=this.T,part=this.selected!==null?this.parts[this.selected]:null;
      let size=part?part.size:this.size,target=part?part.center.clone().add(this.assembly.position).add(part.group.position):this.target;
      if(!this.joint&&!part&&this.animationEnabled){const box=new T.Box3();for(const record of this.parts){box.union(record.mesh.geometry.boundingBox);const direction=record.center.clone().sub(this.modelCenter);if(direction.lengthSq()>1e-9)direction.normalize();box.union(record.mesh.geometry.boundingBox.clone().translate(direction.multiplyScalar(this.diagonal*.22)));}if(!box.isEmpty()){size=box.getSize(new T.Vector3());target=box.getCenter(new T.Vector3()).add(this.assembly.position);}}
      if(this.joint&&this.jointView!=='assembly'){
        const box=new T.Box3();
        for(const record of this.parts.filter(p=>p.jointMember&&(!part||p===part))){const geometry=this.jointView==='detail'?(this.field==='paper'?record.paperEntry?.mesh.geometry:record.cropMesh?.geometry):record.mesh.geometry;if(geometry?.boundingBox){box.union(geometry.boundingBox.clone().translate(record.group.position));if(this.animationPlaying&&!part){box.union(geometry.boundingBox);box.union(geometry.boundingBox.clone().translate(new T.Vector3(...(this.joint.explodeVectors?.[record.name]||[0,0,0]))));}}}
        if(!box.isEmpty()){size=box.getSize(new T.Vector3());target=box.getCenter(new T.Vector3()).add(this.assembly.position);}
      }
      const diagonal=Math.max(size.length(),.001);
      const maxDimension=Math.max(size.x,size.y,size.z,.01);
      const fitHeight=maxDimension/(2*Math.tan(this.camera.fov*Math.PI/360));
      const distance=fitHeight*(this.joint&&this.jointView==='detail'?1.07:1.3)/Math.min(1,this.camera.aspect);
      const direction=(view==='perspective'&&(this.joint?.viewDirection||this.options.viewDirection||this.presentation?.viewDirection))||{front:[0,1,.08],back:[0,-1,.08],side:[1,0,.08],top:[0,.001,1],perspective:[.38,1,.36]}[view]||[.38,1,.36];
      const configuredTarget=this.options.cameraTarget||this.presentation?.cameraTarget;if(!part&&!this.joint&&Array.isArray(configuredTarget))target=new T.Vector3(...configuredTarget).add(this.assembly.position);
      this.camera.position.copy(target).add(new T.Vector3(...direction).normalize().multiplyScalar(distance));
      this.camera.near=Math.max(.00001,diagonal/10000);this.camera.far=Math.max(100,this.diagonal*100);this.camera.updateProjectionMatrix();
      this.controls.target.copy(target);this.controls.minDistance=diagonal*.025;this.controls.maxDistance=this.diagonal*20;this.controls.update();
    }
    reset(){this.selectPart(null);this.setExplode(this.joint?Number(this.joint.defaultExplode??0):0);if(this.joint)this.setJointView('detail');else this.cameraView('perspective');}
    dispose(){
      if(this.disposed)return;
      this.disposed=true;this.generation++;
      this.resizeObserver?.disconnect();this.visibilityObserver?.disconnect();this._listeners.forEach(fn=>fn());this._listeners=[];
      this.controls?.dispose();this.renderer?.setAnimationLoop(null);this._clearGeometry();
      if(this.floor){this.scene?.remove(this.floor);this.floor.geometry.dispose();this.floor.material.dispose();}
      this.renderer?.dispose();this.renderer?.forceContextLoss();this.scene?.clear();
      instances.delete(this.container);this.container.innerHTML='';this.container.classList.remove('assembly-viewer','av-joint-viewer');
    }
    destroy(){this.dispose();}
  }
  window.AssemblyViewer=AssemblyViewer;
})();
