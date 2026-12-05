'use strict';
(() => {
  const C = window.CONTENT, R = window.RESULTS, J = window.JOINT_DETAILS || {};
  const comparisons = window.QUALITATIVE_COMPARISONS;
  const $ = (selector) => document.querySelector(selector);
  const taskNumber = (id) => String(C.tasks.findIndex(task => task.id === id) + 1).padStart(2, '0');
  const displayStatus = (value) => value === 'NOT EVALUABLE' ? 'Simulation not validated' : value;
  const displayText = (value) => String(value ?? '')
    .replace(/not[\s_-]+evaluable|unqualified solve/gi, 'Simulation not validated')
    .replace(/\b(?:the pipeline(?:'s)?\s+)?own(?: physics)? tests\b/gi, 'design tests')
    .replace(/\bown-test(s)?\b/gi, 'design test$1')
    .replace(/hidden reference payload P=/g, 'benchmark reference payload: ')
    .replace(/\bP recomputed\b/g, 'Reference payload recalculated')
    .replace(/\bretains (\d+) inherited tests\b/g, 'keeps $1 existing design tests');
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const esc = (value) => escapeHTML(displayText(value));
  const asset = (path) => escapeHTML(path);
  const methodNames = {
    ours_sol:'WoodCrafter · GPT-Sol 6.1 (high)',
    ours_rev:'WoodCrafter · earlier design',
    ours_heart1110:'WoodCrafter · benchmark Heart',
    viga:'VIGA · GPT-Sol 6.1 (high)',
    articraft:'Articraft · GPT-Sol 6.1 (high)',
    procedura:'Procedura · GPT-Sol 6.1 (high)',
    b2:'GPT-Sol 6.1 · prompt',
    b3v2:'GPT-Sol 6.1 · simulator',
    sol_r1:'GPT-Sol 6.1 · prompt + simulator · first delivery',
    sol_tm:'GPT-Sol 6.1 · token-matched',
    astra_max:'GPT-Astra 6 (max) · prompt + simulator',
    astra_ultra:'GPT-Astra 6 (ultra) · prompt + simulator',
    opus:'Claude Opus 5.5 (high) · prompt + simulator · first delivery',
    opus_tm:'Claude Opus 5.5 (high) · token-matched',
    mid_sol:'GPT-Sol 6.1 · prompt + simulator · refinement',
    mid_opus:'Claude Opus 5.5 · refinement',
    beam:'WoodCrafter · beam theory',
    hand:'WoodCrafter · hand calculation'
  };
  const methodName = design => methodNames[design.method] || 'Design method';
  const designName = design => {
    const taskName=C.tasks.find(task => task.id === design.case)?.name || design.task;
    if(design.id==='articraft__case09')return `${taskName} · original connections`;
    if(design.id==='articraft__case09_linkglue')return `${taskName} · glued link pieces`;
    return design.variant === 'case06_plywood_drawing' ? 'Plywood Heart' : design.id === 'ours_sol__case06' ? 'Heart · first design' : design.method === 'ours_heart1110' ? 'Heart · benchmark design' : taskName;
  };
  const partLabel = value => String(value ?? '').replace(/_/g,' ').replace(/\s*\|\s*/g,' · ').replace(/\s+/g,' ').trim().replace(/^./,c=>c.toUpperCase());
  function readableBrief(task) {
    const requirements=String(task.task_brief || '').split(/\n## Tools and inputs\b/)[0]
      .replace(/^# Case \d+/,`${task.name} — design brief`)
      .replace(/`environment\.obj` is/g,'The room has')
      .replace(/It contains one open surface, `floor`\./g,'The floor is an open surface.')
      .replace(/`floor`/g,'floor').replace(/`rear_wall`/g,'rear wall').replace(/`right_wall`/g,'right wall')
      .replace(/Declare glued joints in `scene\.blend` as described under Required outputs\./g,'Identify every glued connection explicitly.')
      .replace(/Do not modify the environment\./g,'Keep the floor and walls unchanged.');
    const assembly='\n\nAssembly requirements\n\n- Use millimeters for dimensions.\n- Keep the floor and walls unchanged and exclude them from wood volume.\n- Make every physical part a separate closed solid in its final position.\n- Each part has one straight grain direction. In boards, the grain runs along the face, not through the thickness.\n- Explicitly identify glued connections on both mating parts. All other connections are dry.';
    return displayText(requirements+assembly).replace(/^#{1,3}\s+/gm,'').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/`([^`]+)`/g,'$1').trim();
  }
  const methodReferences = {viga:'ref-viga',articraft:'ref-articraft',procedura:'ref-procedura'};
  const methodLabel = (label, id) => methodReferences[id] ? `<a class="citation-link" href="#${methodReferences[id]}">${esc(label)}</a>` : esc(label);
  const statusClass = (value) => value === 'PASS' ? 'pass' : value === 'FAIL' ? 'fail' : 'ne';
  const image = (src, caption, className = '') => `<button class="image-button ${className}" data-zoom="${asset(src)}" data-caption="${esc(caption)}" aria-label="Enlarge: ${esc(caption)}"><img src="${asset(src)}" alt="${esc(caption)}" loading="lazy"></button>`;
  const modelAttrs = (id, options = {}) => `data-model-id="${escapeHTML(id)}"${options.scenario ? ` data-model-scenario="${escapeHTML(options.scenario)}"` : ''}${options.field ? ` data-model-field="${escapeHTML(options.field)}"` : ''}${options.viewDirection ? ` data-model-view-direction="${options.viewDirection.map(Number).join(',')}"` : ''}`;
  const preview = (src, caption, attrs, className = '', extra = '') => `<div class="figure-frame"><button class="image-button ${className}" ${attrs} aria-label="Open 3D viewer: ${esc(caption)}"><img src="${asset(src)}" alt="${esc(caption)}" loading="lazy"></button><div class="figure-overlay-actions"><button class="model-link figure-overlay" ${attrs}>3D viewer <span aria-hidden="true">↗</span></button>${extra}</div></div>`;
  const modelImage = (src, caption, id, options = {}, className = '') => {
    const jointAction = options.jointId
      ? `<button class="model-link utilization-overlay" data-joint-id="${escapeHTML(options.jointId)}" aria-label="${esc(caption + ': inspect joint utilization')}">Utilization</button>`
      : '';
    return preview(src, caption, modelAttrs(id, options), `model-image ${className}`, jointAction);
  };
  const jointImage = (src, caption, key, className = '') => preview(src,caption,`data-joint-id="${escapeHTML(key)}"`,className);
  function jointCard(j, taskName) {
    const parsed=(j.image || '').match(/(case\d+|teaser_e3)_tile_(\d+)/);
    const key=j.id || (parsed?`${parsed[1]}_${parsed[2]}`:'');
    const detail=J[key],type=j.type || detail?.type || detail?.label || 'Joint',bond=j.bond || detail?.bond || 'dry',count=j.instances ?? detail?.count ?? j.count ?? 1,roles=j.roles || detail?.roles || '';
    const src=j.image || detail?.image,locator=j.locator || j.location || detail?.location;
    const caption=`${taskName}: ${type}, ${bond}, ${roles}`;
    return `<figure class="joint-card">${jointImage(src,caption,key,'joint-model-preview')}<figcaption class="joint-card-caption"><img src="${asset(locator)}" alt="Location of the illustrated joint in the assembly" loading="lazy"><div><h4><span class="joint-type ${bond==='dry'?'dry':''}"></span>${esc(type)} <span class="muted">×${count}</span></h4><p>${esc(bond)} · ${esc(roles)}</p></div></figcaption></figure>`;
  }
  const dots = (statuses) => `<div class="scenario-strip" aria-label="Hidden scenario outcomes: ${esc(Object.entries(statuses).map(([k,v])=>`${k} ${displayStatus(v)}`).join(', '))}">${Object.entries(statuses).map(([k,v])=>`<span class="scenario-dot ${statusClass(v)}" title="${esc(k)}: ${esc(displayStatus(v))}"></span>`).join('')}</div>`;
  const legend = `<div class="scenario-legend"><span><i class="scenario-dot pass"></i>Pass</span><span><i class="scenario-dot fail"></i>Fail</span><span><i class="scenario-dot ne"></i>Simulation not validated</span></div>`;
  let galleryViewer = null, dialogViewer = null;
  let currentTask = C.tasks[0].id, compareTask = 'case04';
  const teaserRevisions=C.teaser.edit.stages.map(stage=>({...stage,modelId:stage.revision===8?'edit__case06_E3':`edit_rev__case06_E3__r${stage.revision}`,image:stage.revision===8?'assets/teaser/edit_e3.png':`assets/teaser-revisions/e3_r${String(stage.revision).padStart(2,'0')}.png`}));

  $('#teaser-insets').innerHTML = [['fe_viga.png','VIGA · overloaded','teaser_stress_viga'],['fe_astra.png','GPT-Astra · overloaded','teaser_stress_astra'],['fe_ours.png','WoodCrafter · lower connection','teaser_stress_ours_lower'],['fe_ours_up.png','WoodCrafter · upper connection','teaser_stress_ours_upper']].map(([file,label,key])=>`<figure>${jointImage(`assets/teaser/${file}`,label,key)}<figcaption>${methodLabel(label,key==='teaser_stress_viga'?'viga':null)}<br><span class="muted">M01 · every shelf full</span></figcaption></figure>`).join('');
  const teaserDetails = document.createElement('div');
  teaserDetails.className='teaser-inline-edit';
  teaserDetails.innerHTML=`<div class="subsection-heading"><p class="eyebrow">Sketch-guided editing</p><h3>Repair under the new loads.</h3></div><div class="teaser-edit-detail"><div class="teaser-edit-inputs"><figure>${modelImage(C.teaser.edit.views.before,'Original plywood heart design before the sketch-guided edit','ours_sol__case06plyhand',{viewDirection:[.38,1,.30]})}<figcaption>Original design</figcaption></figure><figure>${image(C.teaser.edit.views.sketch,'User sketch specifying changes to the original plywood heart design')}<figcaption>User sketch</figcaption></figure></div><div class="teaser-revisions">${teaserRevisions.map(stage=>`<figure class="teaser-revision">${modelImage(stage.image,`Heart edit, revision ${stage.revision}`,stage.modelId,{viewDirection:[.38,1,.30]})}<figcaption><h4>Revision ${stage.revision}</h4><strong class="${stage.tests[0]===stage.tests[1]?'pass-text':'fail-text'}">${stage.tests[0]} / ${stage.tests[1]} design tests</strong><p>${esc(stage.description)}</p></figcaption></figure>`).join('')}</div><p class="fine">${esc(C.teaser.edit.description)} Final revision: ${C.teaser.edit.parts} parts, ${C.teaser.edit.joint_pairs.total} touching part pairs (${C.teaser.edit.joint_pairs.glued} glued, ${C.teaser.edit.joint_pairs.dry} dry).</p><div class="teaser-joint-heading"><h4>Explore the connections</h4><p>Each illustrated group opens its actual mating parts, focused on the joint.</p></div><div class="joint-grid teaser-joint-grid">${Object.values(J).filter(j=>j.modelId==='edit__case06_E3').map(j=>jointCard(j,'Sketch-guided Heart edit')).join('')}</div></div>`;
  $('#teaser .note').before(teaserDetails);

  function renderTask() {
    const t = C.tasks.find(t=>t.id===currentTask);
    if (galleryViewer) { galleryViewer.dispose(); galleryViewer = null; }
    $('#task-strip').innerHTML=C.tasks.map(t=>`<button class="task-tab ${t.id===currentTask?'active':''}" data-task="${t.id}" aria-pressed="${t.id===currentTask}"><img src="${asset(t.views.front)}" alt="" loading="lazy"><span>${esc(t.name)}</span></button>`).join('');
    $('#task-detail').innerHTML=`<div class="task-detail-header"><h3><span class="case-number">TASK ${taskNumber(t.id)}</span>${esc(t.name)}</h3></div><div class="task-body has-model"><figure class="stage-figure reference">${image(t.views.input,`${t.name}: input reference`)}<figcaption>Input reference</figcaption></figure><div class="gallery-model"><div id="gallery-viewer" class="gallery-viewer"></div></div><div class="task-specs"><dl class="specs-list"><div><dt>Parts</dt><dd>${t.parts}</dd></div><div><dt>Wood volume</dt><dd>${t.wood_dm3.toFixed(1)} <small>dm³</small></dd></div><div><dt>Joint pairs</dt><dd>${t.joint_pairs.total}</dd></div><div><dt>Design tests</dt><dd>${t.own_tests.join(' / ')}</dd></div></dl><div class="benchmark-count"><strong>${t.benchmark.pass} / 15</strong><small>hidden benchmark scenarios passed</small>${dots(t.benchmark.scenario_statuses)}${legend}</div><p class="task-brief">${esc(t.input_summary.replace(/^reference image and brief; /,''))}</p></div></div><details class="task-input"><summary>Read the design brief</summary><pre>${esc(readableBrief(t))}</pre></details>`;
    galleryViewer = mountModel($('#gallery-viewer'), t.design_id);
    $('#joint-count').textContent=`${t.joint_tiles.length} groups illustrated · ${t.joint_pairs.glued} glued / ${t.joint_pairs.dry} dry pairs`;
    $('#joint-grid').innerHTML=t.joint_tiles.map(j=>jointCard(j,t.name)).join('');
  }
  $('#task-strip').addEventListener('click',e=>{const b=e.target.closest('[data-task]');if(b){currentTask=b.dataset.task;renderTask();$('#task-strip').querySelector(`[data-task="${currentTask}"]`).focus({preventScroll:true});}});
  renderTask();

  const compareMethods = [
    ['viga', 'VIGA'], ['articraft', 'Articraft'], ['procedura', 'Procedura'],
    ['sol_tm', 'GPT-Sol · token-matched'], ['astra_ultra', 'GPT-Astra 6 · ultra'], ['ours_sol', 'WoodCrafter']
  ];
  const comparisonJointId = (task, method) => `comparison-${task}-${method}`;
  const comparisonJoints = new Map();
  for (const task of C.tasks) {
    for (const [method, label] of compareMethods) {
      const joint = comparisons[task.id][method].joint;
      if (joint) comparisonJoints.set(comparisonJointId(task.id, method), { joint, title: `${task.name} · ${label}` });
    }
  }
  function renderComparison() {
    const jointView = $('#compare-view').value === 'utilization';
    const task = C.tasks.find(task => task.id === compareTask);
    $('#compare-tasks').innerHTML = C.tasks.map(({ id, name }) =>
      `<button type="button" data-compare-task="${id}" class="${compareTask === id ? 'active' : ''}" aria-pressed="${compareTask === id}">${esc(name)}</button>`
    ).join('');
    $('#comparison-grid').innerHTML = compareMethods.map(([method, label]) => {
      const row = comparisons[compareTask][method];
      const { modelId, scenario, joint, image: deliveredImage } = row;
      const { counts } = R.designs[modelId];
      const caption = `${task.name} · ${label}`;
      const jointId = joint ? comparisonJointId(task.id, method) : null;
      const figure = jointView && joint
        ? jointImage(joint.image, `${caption} · highest joint utilization`, jointId)
        : modelImage(deliveredImage, `${caption} · delivered design`, modelId, {
            scenario, viewDirection: [.6, 1, .58], jointId,
          });
      const jointScore = !jointView ? '' : joint
        ? `<p class="${joint.value > 1 ? 'over-limit' : 'muted'}" title="Recorded utilization: ${joint.value}">Joint utilization ${formatUtilization(joint.value)}</p>`
        : '<p class="unavailable-note">No validated joint result for this load. Showing the delivered design.</p>';
      const unvalidated = counts['NOT EVALUABLE'];
      return `<article class="compare-card ${method === 'ours_sol' ? 'ours' : ''}">
        ${figure}<h4>${methodLabel(label, method)}</h4>${jointScore}
        <span class="badge ${counts.PASS >= 10 ? 'pass' : unvalidated === 15 ? 'ne' : 'fail'}">${counts.PASS} / 15 pass</span>
        <p>${counts.FAIL} fail${unvalidated ? ` · ${unvalidated} ${unvalidated === 1 ? 'simulation' : 'simulations'} not validated` : ''}</p>
      </article>`;
    }).join('');
  }
  function formatUtilization(value) {
    return value > 1 && value < 1.005 ? '&gt;1.00' : value.toFixed(2);
  }
  $('#compare-tasks').addEventListener('click',e=>{const b=e.target.closest('[data-compare-task]');if(b){compareTask=b.dataset.compareTask;renderComparison();$('#compare-tasks').querySelector(`[data-compare-task="${compareTask}"]`).focus({preventScroll:true});}});
  $('#compare-view').addEventListener('change',renderComparison);renderComparison();
  $('#revision-grid').innerHTML=[['case01','Tree','05','4 / 12','13 / 13','Widen the spine feet to resist the governing loads.'],['case11','Tree on a cabinet','06','2 / 12','13 / 13','Thicken and dovetail the cabinet connections.'],['case03','Grid','08','5 / 12','16 / 16','Add a knee brace to repair the overhang.']].map(([id,name,last,firstTests,lastTests,description])=>`<article class="revision-card"><h4>${name}</h4><div class="revision-pair"><figure>${modelImage(`assets/results_revisions/${id}_r01_full1c.png`,`${name}, revision 1`,`ours_rev__${id}__r1`)}<figcaption>Revision 1 · ${firstTests} design tests</figcaption></figure><figure>${modelImage(`assets/results_revisions/${id}_r${last}_full1c.png`,`${name}, revision ${Number(last)}`,`ours_sol__${id}`)}<figcaption>Revision ${Number(last)} · ${lastTests} design tests</figcaption></figure></div><p>${description}</p></article>`).join('');

  function editCard(e){
    const request=e.request || e.intended_reading,baseModel=C.tasks.find(t=>t.id===e.case)?.design_id;
    return `<article class="edit-card" id="edit-${escapeHTML(e.id)}"><div class="edit-card-heading"><div><p class="edit-modality">${esc(e.mode)} · Task ${taskNumber(e.case)}</p><h3>${esc(e.task)}: ${esc(e.title)}</h3></div><span class="badge ${e.tests[0]===e.tests[1]?'pass':'fail'}">${e.tests.join(' / ')} design tests</span></div><div class="edit-card-request ${e.assets.sketch?'has-sketch':''}">${e.assets.sketch?`<figure>${image(e.assets.sketch,`${e.task}: ${e.mode.toLowerCase()} request`)}<figcaption>User sketch</figcaption></figure>`:''}<p>${!e.request?'<span class="muted">Sketch interpretation: </span>':''}${esc(request)}</p></div><div class="edit-card-figures"><figure>${modelImage(e.assets.before,`${e.task}: before edit`,baseModel,{viewDirection:e.id==='case02_B'?[-.38,1,.36]:[.38,1,.36]})}<figcaption>Before · revision ${e.base_revision}</figcaption></figure><figure>${modelImage(e.assets.after,`${e.task}: delivered edit, changed parts in blue`,`edit__${e.id}`)}<figcaption>Delivered · revision ${e.delivered_revision}</figcaption></figure></div><p class="edit-card-tests">${esc(e.id==='case08_C'?'Return ≤ 1200 mm from the corner. Earlier tests on removed bays are retired; full-load and racking checks apply to the shorter design. Design tests could not be completed because an existing load region could not be matched.':e.id==='case02_B'?'The proposed lifting test could not be completed: the simulation represents furniture supported on the floor. Lifting by the handholds would change the joint loads.':e.test_description || e.summary)}</p></article>`;
  }
  const taskOrder=new Map(C.tasks.map((task,index)=>[task.id,index]));
  $('#edit-gallery').innerHTML=[...C.edits].sort((a,b)=>(taskOrder.get(a.case)-taskOrder.get(b.case))||a.request_letter.localeCompare(b.request_letter)).map(editCard).join('');

  const number=(x,places=1)=>x==null?'—':Number(x).toFixed(places);
  function table(rows,{visual=true,compact=false}={}){
    const header=compact?['Method','Physics ↑','Tokens ↓','USD ↓']:['Method','Geom. ↑','Rigid ↑','Physics ↑','Tokens ↓','USD ↓','Wood dm³ ↓',...(visual?['Visual ↑']:[])];
    return `<table><thead><tr>${header.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr class="${r.id==='ours_sol'?'ours':''}"><th scope="row">${methodLabel(r.method.replace(/\bsim\./g,'simulator').replace(/\bOurs\b/g,'WoodCrafter').replace(/\(ours\)/g,'(WoodCrafter)'),r.id)}</th>${compact?'':`<td>${number(r.geometry)}%</td><td>${number(r.rigid)}%</td>`}<td>${number(r.physics)}%</td><td>${esc((r.tokens || '—').replace(/\*/g,''))}${r.id==='articraft'?'*':''}</td><td>${number(r.usd,2)}${r.id==='articraft'?'*':''}</td>${compact?'':`<td>${number(r.wood)}</td>${visual?`<td>${number(r.visual)}</td>`:''}`}</tr>`).join('')}</tbody></table>`;
  }
  $('#main-table').innerHTML=table(C.main_results);
  $('#ablation-table').innerHTML=table(C.ablation,{visual:false});
  $('#additional-table').innerHTML=table(C.additional_baselines);
  const barLabels={'viga':'VIGA','articraft':'Articraft','procedura':'Procedura','b2':'+ prompt','b3v2':'+ simulator','sol_r1':'+ prompt + simulator','sol_tm':'+ token-matched','astra_ultra':'GPT-Astra 6','ours_sol':'WoodCrafter'};
  $('#physics-bars').innerHTML=`<p>Hidden-scenario pass rate · all 150 scenarios</p>${C.main_results.map(r=>`<div class="bar-row ${r.id==='ours_sol'?'ours':''}"><span>${methodLabel(barLabels[r.id],r.id)}</span><div class="bar-track"><i style="width:${r.physics}%"></i></div><strong>${r.physics.toFixed(1)}%</strong></div>`).join('')}`;
  $('#difficulty-table').innerHTML='<table><thead><tr><th scope="col">Method</th><th scope="col">Simple</th><th scope="col">Medium</th><th scope="col">Difficult</th></tr></thead><tbody>'+C.main_results.map(r=>`<tr class="${r.id==='ours_sol'?'ours':''}"><th scope="row">${methodLabel(barLabels[r.id],r.id)}</th>${['S','M','D'].map(l=>`<td>${number(R.levels[r.id][l].pct)}%</td>`).join('')}</tr>`).join('')+'</tbody></table>';
  const modelDialog=$('#model-dialog');
  function mountModel(host, id, options = {}) {
    if (!window.AssemblyViewer) { host.innerHTML='<p class="viewer-unavailable">The 3D viewer could not load. Reload this page to try again.</p>'; return null; }
    try { return window.AssemblyViewer.mount(host,id,{modelBase:'models/',...options}); }
    catch (error) { host.innerHTML='<p class="viewer-unavailable">The 3D view is unavailable in this browser. Design images remain available in the gallery.</p>'; return null; }
  }
  function openModel(id, options = {}) {
    const design=R.designs[id],edit=R.edits[id],caption=C.edits.find(e=>'edit__'+e.id===id),teaserRevision=teaserRevisions.find(stage=>stage.modelId===id);
    const title=teaserRevision?'Teaser Heart · plant ledge edit':design ? `${designName(design)} · ${methodName(design)}` : caption ? `${caption.task} · ${caption.title}` : id==='edit__case06_E3' ? 'Teaser Heart · plant ledge edit' : edit ? `${edit.task} · edited design` : 'Wooden assembly';
    $('#model-dialog-eyebrow').textContent='Interactive assembly';
    $('#joint-dialog-reference').hidden=true;
    $('#joint-dialog-reference').replaceChildren();
    $('#model-dialog-note').textContent='Inspect each board and its joint cuts. Exploded views separate parts for inspection; the physical results use the assembled design.';
    $('#model-dialog-title').textContent=displayText(title);
    $('#model-dialog-description').textContent=teaserRevision?`Revision ${teaserRevision.revision} · ${teaserRevision.tests.join('/')} design tests`:design ? `${design.variant==='case06_plywood_drawing'?'Plywood drawing task · ':''}${design.revision!=null?`Revision ${design.revision}`:'Delivered design'} · ${design.counts.PASS}/15 hidden scenarios passed` : id==='edit__case06_E3' ? 'Revision 8 · 19/19 design tests' : caption ? `Revision ${caption.delivered_revision} · ${caption.tests.join('/')} design tests` : edit ? `Revision ${edit.delivered_revision} · ${edit.own_tests_passed_of.join('/')} design tests` : 'Edited design';
    if(dialogViewer){dialogViewer.dispose();dialogViewer=null;}
    if(!modelDialog.open)modelDialog.showModal();
    dialogViewer=mountModel($('#model-dialog-viewer'),id,options);
  }
  function openJoint(key) {
    const comparison = comparisonJoints.get(key);
    const detail = comparison?.joint || J[key];
    if(!detail) return;
    const taskName=detail.taskName || (detail.id?.startsWith('teaser_stress_')?detail.label:detail.modelId==='edit__case06_E3'?'Sketch-guided Heart edit':C.tasks.find(t=>t.design_id===detail.modelId)?.name || 'Assembly');
    const jointType=detail.type || detail.label || 'Joint';
    $('#model-dialog-eyebrow').textContent=comparison?'Joint utilization · reference load (M01)':'Interactive joint detail';
    $('#model-dialog-title').textContent=comparison?.title || `${taskName} · ${jointType}`;
    $('#model-dialog-description').textContent=`${detail.bond==='glued'?'Glued connection':'Dry connection'} · ${detail.partNames.map(partLabel).join(' ↔ ')}`;
    const reference = $('#joint-dialog-reference');
    if (comparison) {
      reference.hidden = true;
      reference.replaceChildren();
      $('#model-dialog-note').textContent='The colored faces show the joint’s utilization in the assembled design. A value of 1 is the strength limit. Use Toggle animate to pause or resume the exploded view, or use the slider to set the separation.';
    } else {
      const motionNote=detail.motion?.available===false?'This connection is mechanically interlocked. It is shown assembled; rotate it to inspect.':'Rotate to inspect both mating surfaces. Use the separation slider to see how the parts fit. Show full parts or the complete design for context.';
      reference.innerHTML=`<figure><img src="${asset(detail.location)}" alt="Joint location in the assembly"><figcaption>${esc(detail.locationLabel || 'Location')}</figcaption></figure><figure><button class="joint-reference-image" data-joint-id="${escapeHTML(key)}" aria-label="Open 3D viewer: ${esc(jointType)}"><img src="${asset(detail.image)}" alt="Corresponding paper joint close-up"></button><figcaption>Paper close-up</figcaption></figure><div><strong>${esc(detail.roles)}</strong><p>${esc(motionNote)}</p></div>`;
      reference.hidden=false;
      $('#model-dialog-note').textContent=detail.id==='failure_heart_slot'?'The image shows wood utilization relative to capacity. This view shows principal stress in MPa; these are different quantities.':'This close-up shows the actual parts where they meet. Separation is a viewing aid; the design is evaluated assembled.';
    }
    if(dialogViewer){dialogViewer.dispose();dialogViewer=null;}
    if(!modelDialog.open)modelDialog.showModal();
    dialogViewer=mountModel($('#model-dialog-viewer'),detail.modelId,{joint:detail,...(detail.scenario?{scenario:detail.scenario}:{}),...(detail.field?{field:detail.field}:{})});
  }
  $('#model-dialog-close').addEventListener('click',()=>modelDialog.close());
  modelDialog.addEventListener('close',()=>{if(dialogViewer){dialogViewer.dispose();dialogViewer=null;}$('#model-dialog-viewer').replaceChildren();});
  modelDialog.addEventListener('click',e=>{if(e.target===modelDialog){const r=modelDialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modelDialog.close();}});
  const lightbox=$('#lightbox');
  document.addEventListener('click',e=>{
    const joint=e.target.closest('[data-joint-id]');
    if(joint){openJoint(joint.dataset.jointId);return;}
    const model=e.target.closest('[data-model-id]');
    if(model){openModel(model.dataset.modelId,{...(model.dataset.modelScenario?{scenario:model.dataset.modelScenario}:{}),...(model.dataset.modelField?{field:model.dataset.modelField}:{}),...(model.dataset.modelViewDirection?{viewDirection:model.dataset.modelViewDirection.split(',').map(Number)}:{})});return;}
    const zoom=e.target.closest('[data-zoom]');
    if(zoom){$('#lightbox-image').src=zoom.dataset.zoom;$('#lightbox-image').alt=zoom.dataset.caption || 'Enlarged result';$('#lightbox-caption').textContent=displayText(zoom.dataset.caption || '');lightbox.showModal();}
    const jump=e.target.closest('[data-jump-task]');if(jump){currentTask=jump.dataset.jumpTask;renderTask();}
  });
  $('#lightbox-close').addEventListener('click',()=>lightbox.close());
  lightbox.addEventListener('click',e=>{if(e.target===lightbox){const r=lightbox.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)lightbox.close();}});
  lightbox.addEventListener('close',()=>{$('#lightbox-image').removeAttribute('src');});
  if('IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>{entries.forEach(entry=>{if(entry.isIntersecting){document.querySelectorAll('.site-header nav a').forEach(a=>a.classList.toggle('active',a.hash===`#${entry.target.id}`));}});},{rootMargin:'-15% 0px -65% 0px'});document.querySelectorAll('main>section[id]').forEach(section=>observer.observe(section));}
})();
