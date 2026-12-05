'use strict';
(() => {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const label=value=>String(value??'').replace(/_/g,' ').replace(/\s*\|\s*/g,' · ').replace(/\bown[ -]tests?\b/gi,match=>/tests$/i.test(match)?'design tests':'design test').replace(/\s+/g,' ').trim();
  function explanation(value,fallback='This result is unavailable for the displayed design.'){
    let text=String(value??'').trim();if(!text)return fallback;
    if(/(?:cannot|not|does not).*(?:match|verif)|ownership|mismatch/i.test(text))return /(?:loads?|self.weight|boundary)/i.test(text)?'Loads and self-weight cannot be verified for these parts. Only verified floor and wall contacts are shown.':'The calculation cannot be verified for the displayed parts.';
    if(/nodal.*(?:not bundled|requires|unavailable)|not bundled.*nodal/i.test(text))return 'Point-by-point wood strength values are not available for this design. Wood score shows the strength check used to assess it.';
    if(/(?:own|design) tests?.*(?:do not record|not.*benchmark)/i.test(text))return /horizontal|drift/i.test(text)?'These design tests do not include the benchmark horizontal-drift measurement.':'These design tests do not include the benchmark shelf-relative movement measurement.';
    if(/unqualified|incomplete qualified/i.test(text))return 'This calculation did not produce a reliable strength prediction for the displayed design.';
    if(/unilateral environment contacts/i.test(text))text=text.replace(/Measured unilateral environment contacts; these markers are not fixed clamps\./i,'Supports show floor or wall contact; they do not clamp the furniture in place.').replace(/Loads use the matching stored FE boundary summary\./i,'Loads match the evaluated case.').replace(/Loads use the declared benchmark variant; no matching FE boundary summary is stored\./i,'Loads follow the specified case; a matching calculation record is unavailable.');
    text=text.replace(/\bdeflection\.absolute\b/g,'total movement').replace(/\bdeflection\.span_ratio\b/g,'span-to-movement ratio').replace(/\b(?:pipeline[ -]?)?own[ -]tests?\b/gi,match=>/tests$/i.test(match)?'design tests':'design test').replace(/\bFEA\b/g,'finite-element calculation').replace(/\bsolver\b/gi,'calculation').replace(/\bstored\b/gi,'recorded').replace(/\braw nodal\b/gi,'point-by-point');
    return label(text);
  }
  window.READABLE_VIEWER_COPY={label,explanation};
  const finite=value=>typeof value==='number'&&Number.isFinite(value);
  const number=value=>!finite(value)?'—':value===0?'0':Math.abs(value)<.001?value.toExponential(2):value.toFixed(3).replace(/\.?0+$/,'');
  const cell=(value,unit='')=>`<span class="av-check-value"${finite(value)?` title="Recorded value: ${esc(value)}${unit?' '+esc(unit):''}"`:''}>${esc(number(value))}${finite(value)&&unit?' '+esc(unit):''}</span>`;
  const mm=value=>cell(value,'mm');
  const eta=value=>`<span class="av-check-value ${finite(value)?value>1?'av-check-over':'av-check-within':''}"${finite(value)?` title="Recorded utilization: ${esc(value)}"`:''}>${finite(value)&&value>1&&value<1.0005?'&gt;1.000':esc(number(value))}</span>`;
  const maximum=values=>{const actual=Object.values(values||{}).filter(finite);return actual.length?actual.reduce((a,b)=>Math.max(a,b)):null;};
  const usable=record=>record?.available!==false&&record?.qualified!==false&&record?.sourceMatchesModel!==false;
  const result=(passed,record)=>!usable(record)?'<span class="av-check-result av-check-unrecorded">Unavailable</span>':passed===true?'<span class="av-check-result av-check-passed">Pass</span>':passed===false?'<span class="av-check-result av-check-failed">Fail</span>':'<span class="av-check-result av-check-unrecorded">Not recorded</span>';
  function reason(record,fallback){
    return explanation(record?.reason,record?.sourceMatchesModel===false?'The strength result cannot be verified for the displayed parts.':record?.qualified===false?'This calculation did not produce a reliable strength prediction.':fallback);
  }
  const unavailable=(record,fallback)=>`<p class="av-check-note av-check-unrecorded">${esc(reason(record,fallback))}</p>`;
  const source=text=>`<p class="av-check-source">${esc(text)}</p>`;
  const partLabel=names=>Array.isArray(names)?names.filter(n=>typeof n==='string').map(label).join(', '):'';
  const strengthChecks={shear_along_grain:'Shear along grain',across_grain_tension:'Tension across grain',along_grain_compression:'Compression along grain',across_grain_compression:'Compression across grain',rolling_shear:'Rolling shear across grain',along_grain_tension:'Tension along grain',through_thickness_tension:'Tension through panel thickness',planar_shear:'Shear between panel layers'};

  function woodSection(wood,allowed){
    const title='<h4>Wood utilization</h4>';
    const names=Object.keys(wood?.values||{}).filter(name=>finite(wood.values[name]));
    if(!allowed||!usable(wood)||!wood?.available||!names.length)return `<section class="av-check-section">${title}${unavailable(wood,'No reliable wood strength score is available for this load case.')}</section>`;
    const scored=maximum(wood.values),raw=maximum(wood.peakValues);
    const volume=finite(wood.minStressedVolumeM3)?number(wood.minStressedVolumeM3*1e6):null;
    const rule=volume!==null?`For each strength check, the score is the highest η reached by at least ${volume} cm³ of wood. Smaller parts use a volume-weighted mean.`:'The strength score accounts for the volume of affected wood; its volume threshold is unavailable.';
    const rows=names.map(name=>`<tr><th scope="row">${esc(label(name))}</th><td>${eta(wood.values[name])}</td><td>${cell(wood.peakValues?.[name])}</td><td>${esc(strengthChecks[wood.governingChecks?.[name]]||label(wood.governingChecks?.[name]||'Not recorded'))}</td></tr>`).join('');
    return `<section class="av-check-section">${title}<p class="av-check-values">Wood strength score η ${eta(scored)} <span class="av-check-limit">· limit 1</span></p><p class="av-check-note">Highest point value η ${cell(raw)} · helps locate weak spots; it is not the pass score.</p><p class="av-check-note">${esc(rule)}</p><details class="av-check-parts"><summary>Values by part (${names.length})</summary><div class="av-check-table-wrap"><table class="av-check-table"><thead><tr><th scope="col">Part</th><th scope="col">Strength score η</th><th scope="col">Highest point value η</th><th scope="col">Limiting strength check</th></tr></thead><tbody>${rows}</tbody></table></div></details>${source('η is the fraction of strength capacity used; 1 is the limit. The wood checks account for grain direction and loading type.')}</section>`;
  }

  function driftSection(drift,allowed){
    const title='<h4>Horizontal drift</h4>';
    if(!allowed||!usable(drift)||!drift?.available)return `<section class="av-check-section">${title}${unavailable(drift,'No reliable sideways-movement check is available for this load case.')}</section>`;
    const height=finite(drift.targetHeightM)?` Furniture height: ${number(drift.targetHeightM*1000)} mm.`:'';
    return `<section class="av-check-section">${title}<p class="av-check-values">${mm(drift.valueMm)} <span class="av-check-limit">/ ${mm(drift.limitMm)} limit</span> · ratio ${cell(drift.ratio)} · ${result(drift.passed,drift)}</p><p class="av-check-note">Maximum sideways movement of the assembly. For these benchmark checks, the limit is furniture height divided by 200.${esc(height)}</p>${source('The ratio is movement divided by its limit. A ratio at or below 1 passes this check.')}</section>`;
  }

  function shelfSection(shelf,allowed){
    const title='<h4>Shelf movement relative to supports</h4>';
    if(!allowed||!usable(shelf)||!shelf?.available)return `<section class="av-check-section">${title}${unavailable(shelf,'No saved shelf-relative deflection criterion for this scenario.')}</section>`;
    const regions=Array.isArray(shelf.regions)?shelf.regions:[];
    if(!regions.length)return `<section class="av-check-section">${title}${unavailable(shelf,'No saved shelf regions for this scenario.')}</section>`;
    const rows=regions.map((region,index)=>{
      const supports=partLabel(region.supportReference?.parts);
      const ref=supports?`Supports: ${supports}`:'';
      const regionLabel=`Shelf region ${index+1}${region.partName?`<span class="av-check-region-part">${esc(label(region.partName))}</span>`:''}${ref?`<small class="av-check-supports">${esc(ref)}</small>`:''}`;
      if(!usable(region)||region.available===false)return `<tr><th scope="row">${regionLabel}</th><td colspan="5" class="av-check-unrecorded">${esc(reason(region,'No reliable shelf-movement measurement is available for this region.'))}</td></tr>`;
      return `<tr><th scope="row">${regionLabel}</th><td>${finite(region.freeSpanM)?mm(region.freeSpanM*1000):'—'}</td><td>${mm(region.valueMm)}</td><td>${mm(region.limitMm)}</td><td>${cell(region.ratio)}</td><td>${result(region.passed,region)}</td></tr>`;
    }).join('');
    return `<section class="av-check-section">${title}<p class="av-check-note">Vertical shelf movement after removing movement of its supports. Each region has its own unsupported span and limit.</p><div class="av-check-table-wrap"><table class="av-check-table"><thead><tr><th scope="col">Region / part</th><th scope="col">Free span</th><th scope="col">Relative movement</th><th scope="col">Limit</th><th scope="col">Ratio</th><th scope="col">Result</th></tr></thead><tbody>${rows}</tbody></table></div>${source('For these benchmark checks, each limit is the smaller of span ÷ 200 and 3 mm. Millimeters (mm) measure movement; a movement-to-limit ratio at or below 1 passes.')}</section>`;
  }

  function ownSection(criteria,allowed){
    if(!Array.isArray(criteria)||!criteria.length)return '';
    const rows=criteria.map(record=>{
      const measured=finite(record.measured)?record.measured:record.value;
      const isAbsolute=record.metric==='total-displacement-magnitude'||record.name==='deflection.absolute';
      const scale=record.unit==='m'?1000:1,unit=record.unit==='m'?'mm':record.unit==='ratio'?'':record.unit||'';
      const comparison=record.comparison||(isAbsolute?'<':record.metric==='span-over-total-displacement'?'>=':'');
      const metric=isAbsolute?'Total movement':record.metric==='span-over-total-displacement'?'Span divided by total movement':'Design-test movement check';
      const note=!allowed?'This design-test result cannot be verified for the displayed parts.':!usable(record)?reason(record,'No reliable design-test result is available.'):record.note?explanation(record.note,'') :'';
      return `<tr><th scope="row">${esc(metric)}${note?`<small class="av-check-note">${esc(note)}</small>`:''}</th><td>${cell(finite(measured)?measured*scale:measured,unit)}</td><td>${esc(comparison)} ${cell(finite(record.limit)?record.limit*scale:record.limit,unit)}</td><td>${cell(record.ratio)}</td><td>${result(record.passed,allowed?record:{...record,qualified:false})}</td></tr>`;
    }).join('');
    return `<section class="av-check-section av-check-own"><h4>Design-test criteria</h4><p class="av-check-note">These loads were tested while creating or editing the design. Their movement requirements are separate from the hidden benchmark checks and do not define a single limit for the total-movement color view.</p><div class="av-check-table-wrap"><table class="av-check-table"><thead><tr><th scope="col">Design-test check</th><th scope="col">Measured value</th><th scope="col">Requirement</th><th scope="col">Ratio</th><th scope="col">Result</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }

  window.RENDER_ACCEPTANCE_CHECKS = checks => {
    const scopes={'reported-benchmark':'Strength and movement checks under hidden benchmark loads','pipeline-own-test':'Strength and movement checks from the design tests'};
    const scope=scopes[checks?.scope]||'Strength and movement checks for this load case';
    const summary=`<summary title="${esc(scope)}">Design criteria</summary>`;
    if(!checks)return `<details class="av-checks">${summary}${unavailable(null,'No saved acceptance-check records for this scenario.')}</details>`;
    const allowed=checks.qualified!==false&&checks.sourceMatchesModel!==false;
    const qualification=allowed?'':unavailable(checks,'No qualified acceptance records matched to this model.');
    return `<details class="av-checks">${summary}<div class="av-check-body">${qualification}${woodSection(checks.wood,allowed)}${driftSection(checks.drift,allowed)}${shelfSection(checks.shelfDeflection,allowed)}${ownSection(checks.ownCriteria,allowed)}</div></details>`;
  };
})();
