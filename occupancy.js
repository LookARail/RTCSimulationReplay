"use strict";
/* Track occupancy pane: one row per siding section, one bar per train occupancy.
   Shares the model, replay clock, train filter, selection and hover with the map and stringline. */
const Occupancy=(()=>{
  const pane=$('#occupancy'),scroll=$('#occScroll'),grid=$('#occGrid'),meta=$('#occMeta'),summary=$('#occSummary'),button=$('#occupancyBtn');
  const LEFT=200,RIGHT=62,HEAD=31,ROW=34,MAX_ZOOM=512,finite=Number.isFinite;
  const STEPS=[60,120,300,600,900,1800,3600,7200,10800,21600,43200,86400,172800,345600];
  let open=false,allSections=[],sections=[],subdivisions=[],selectedSubs=new Set(),zoom=2,selectedSection=null,rows=[],bars=[],plotWidth=1,sortKey='label',sortDirection=1;
  let frame=0,pendingAnchor=null,lastSel,lastHover,cursor=null;
  const span=()=>Math.max(1,tMax-tMin),available=()=>Math.max(100,scroll.clientWidth-LEFT-RIGHT);
  const fmtMP=m=>String(Number(m.toFixed(2)));
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
  function scopeIntervals(section){return section.intervals.filter(item=>scope==='all'||(scope==='via')===item.via)}

  /* Row names read straight from the NODE file: the section's end-node names and field markers.
     Where a node has no name, its ID is used; nothing is looked up from other nodes. */
  function describe(section){
    const ids=(section.ends.length?section.ends:[section.nodes[0]]).map(id=>({id,n:nodeOf(id)}));
    if(ids.length===2&&ids.every(x=>finite(x.n?.fieldMarker)))ids.sort((a,b)=>a.n.fieldMarker-b.n.fieldMarker);
    const names=[...new Set(ids.map(x=>x.n?.name||x.id))];
    const marks=[...new Set(ids.map(x=>x.n?.fieldMarker).filter(finite).map(fmtMP))];
    return {name:names.join(' – ')+(section.ends.length?'':' · '+section.nodes.length+' nodes'),mp:marks.length?'MP '+marks.join('–'):'',ids:section.label};
  }

  /* ---------- statistics and sorting ---------- */
  function sortRows(){
    const sorted=rows.slice().sort((a,b)=>{const name=a.section.info.name.localeCompare(b.section.info.name,undefined,{numeric:true});return sortKey==='occupied'?(sortDirection*(a.value-b.value)||name):sortDirection*name});
    if(sorted.some((row,i)=>row!==rows[i])){const top=scroll.scrollTop;for(const row of sorted)grid.append(row.element);rows=sorted;scroll.scrollTop=top}
  }
  function updateStatistics(){
    if(!open)return;meta.textContent=sections.length+(sections.length===1?' siding':' sidings');
    if(!sections.length){summary.textContent='No sidings in the selected subdivisions';return}
    const start=tMin,end=tMax,duration=end-start;let total=0;
    for(const row of rows){const v=duration>0?RTCOccupancyData.occupied(scopeIntervals(row.section),start,end)/duration:0;row.value=v;row.util.textContent=(v*100).toFixed(1)+'%';row.util.title='Occupied time over the full simulation period';total+=v}
    sortRows();summary.textContent='Average '+(total/sections.length*100).toFixed(1)+'%';
  }
  function setSort(key){if(sortKey===key)sortDirection=-sortDirection;else{sortKey=key;sortDirection=key==='occupied'?-1:1}draw()}

  /* ---------- subdivision picker ---------- */
  function updatePicker(){
    const list=$('#occSubList');list.replaceChildren();
    for(const sub of subdivisions){const label=el('label'),input=document.createElement('input');input.type='checkbox';input.checked=selectedSubs.has(sub);input.addEventListener('change',()=>{if(input.checked)selectedSubs.add(sub);else selectedSubs.delete(sub);applySubdivisions(true)});label.append(input,el('span',null,sub||'Unspecified'));list.append(label)}
    const chosen=[...selectedSubs].map(s=>s||'Unspecified');
    $('#occSubSummary').textContent=!chosen.length?'None':chosen.length===subdivisions.length?'All subdivisions':chosen.length<=2?chosen.join(', '):chosen.length+' selected';
  }
  function applySubdivisions(save){
    sections=allSections.filter(section=>section.subdivisions.some(sub=>selectedSubs.has(sub)));
    if(save)try{localStorage.setItem('rtc-occupancy-subdivisions',JSON.stringify([...selectedSubs]))}catch(_){}
    if(selectedSection&&!sections.includes(selectedSection)){selectedSection=null;corridorLayer.replaceChildren()}
    updatePicker();if(open){scroll.scrollTop=0;drawHits();draw()}
  }

  /* ---------- map ---------- */
  function focus(section,zoomMap=true){
    selectedSection=section;for(const row of rows)row.label.classList.toggle('active',row.section===section);
    corridorLayer.replaceChildren();for(const link of section.links){const a=nodeOf(link.a),b=nodeOf(link.b);corridorLayer.append(svg('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y}))}
    if(!zoomMap)return;let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(const id of section.nodes){const n=nodeOf(id);if(!n)continue;minX=Math.min(minX,n.x);maxX=Math.max(maxX,n.x);minY=Math.min(minY,n.y);maxY=Math.max(maxY,n.y)}
    if(!finite(minX))return;const margin=Math.max(maxX-minX,maxY-minY)*.12;follow=false;syncFollow();fitBounds(minX-margin,maxX+margin,minY-margin,maxY+margin,fitUpp*80);updateView();render();
  }
  function drawHits(){occupancyHitLayer.replaceChildren();if(!open)return;for(let i=0;i<sections.length;i++)for(const link of sections[i].links){const a=nodeOf(link.a),b=nodeOf(link.b),c={x1:a.x,y1:a.y,x2:b.x,y2:b.y};occupancyHitLayer.append(svg('line',{...c,class:'occ-map-visible'}),svg('line',{...c,class:'occ-map-hit','data-occ-section':i}))}}
  function reveal(index){
    if(!open||!sections[index])return;const section=sections[index];focus(section,false);const row=rows.find(item=>item.section===section);if(!row)return;
    const top=row.element.offsetTop,height=row.element.offsetHeight;
    if(top<scroll.scrollTop+HEAD)scroll.scrollTop=Math.max(0,top-HEAD);else if(top+height>scroll.scrollTop+scroll.clientHeight)scroll.scrollTop=top+height-scroll.clientHeight;
  }

  /* ---------- chart ---------- */
  // Time grid on the displayed (Eastern) clock, labelled like the stringline: HH:MM, with "Day N" at midnight.
  function ticks(){
    const pxPerSec=plotWidth/span(),step=STEPS.find(s=>s*pxPerSec>=72)||STEPS[STEPS.length-1],out=[];
    for(let k=Math.ceil((tMin+TZ_OFFSET)/step)*step;k-TZ_OFFSET<=tMax;k+=step){const t=k-TZ_OFFSET,c=clockParts(t),day=mod(k,86400)===0;out.push({x:(t-tMin)/span()*100,label:day?'Day '+c.day:c.hms.slice(0,5),day})}
    return out;
  }
  function draw(){
    if(!open||!model)return;const oldLeft=scroll.scrollLeft,oldTop=scroll.scrollTop;
    plotWidth=Math.max(available(),available()*zoom);grid.style.setProperty('--occ-width',plotWidth+'px');grid.replaceChildren();rows=[];bars=[];
    const head=el('div','occ-row occ-head'),corner=el('div','occ-label'),timeline=el('div','occ-time'),unit=el('div','occ-util');
    const nameSort=el('button','occ-sort','Siding'+(sortKey==='label'?(sortDirection>0?' ▲':' ▼'):''));nameSort.type='button';nameSort.addEventListener('click',()=>setSort('label'));corner.append(nameSort);
    const pctSort=el('button','occ-sort','Occupied'+(sortKey==='occupied'?(sortDirection>0?' ▲':' ▼'):''));pctSort.type='button';pctSort.addEventListener('click',()=>setSort('occupied'));unit.append(pctSort);
    const marks=ticks();for(const m of marks){const tick=el('span','occ-tick'+(m.day?' day':''),m.label);tick.style.left=m.x+'%';timeline.append(tick)}
    head.append(corner,timeline,unit);grid.append(head);
    for(const section of sections){
      const row=el('div','occ-row'),label=el('button','occ-label occ-section'),area=el('div','occ-time occ-track'),util=el('div','occ-util');
      label.type='button';label.title=section.info.ids;label.classList.toggle('active',selectedSection===section);label.addEventListener('click',()=>focus(section));
      label.append(el('span','occ-name',section.info.name));if(section.info.mp)label.append(el('span','occ-mp',section.info.mp));
      area.addEventListener('click',e=>{if(e.target.closest('.occ-bar'))return;const r=area.getBoundingClientRect();if(r.width)setTime(tMin+clamp((e.clientX-r.left)/r.width,0,1)*span())});
      for(const m of marks){const line=el('i','occ-gridline'+(m.day?' day':''));line.style.left=m.x+'%';area.append(line)}
      // overlapping occupancies share the fixed row height in lanes
      const items=scopeIntervals(section).slice().sort((a,b)=>a.start-b.start||a.end-b.end),ends=[],lanes=[];
      for(const item of items){let lane=ends.findIndex(end=>end<=item.start);if(lane<0)lane=ends.length;ends[lane]=item.end;lanes.push(lane)}
      const n=Math.max(1,ends.length),h=n===1?12:Math.max(3,(ROW-8-(n-1)*2)/n);
      items.forEach((item,i)=>{
        const bar=el('button','occ-bar '+(item.via?'via':'frt'));bar.type='button';bar.dataset.train=item.symbol;bar.dataset.i=bars.length;
        bar.style.left=((item.start-tMin)/span()*100)+'%';bar.style.width=Math.max(.02,(item.end-item.start)/span()*100)+'%';
        bar.style.height=h+'px';bar.style.top=(n===1?(ROW-h)/2:4+lanes[i]*(h+2))+'px';bar.setAttribute('aria-label',item.displaySymbol+' '+formatTime(item.start)+' – '+formatTime(item.end));
        area.append(bar);bars.push({el:bar,item});
      });
      row.append(label,area,util);grid.append(row);rows.push({section,label,util,element:row,value:0});
    }
    // one cursor over all rows: moving it each frame touches a single element
    cursor=el('i','occ-cursor');cursor.style.left=LEFT+'px';grid.append(cursor);
    scroll.scrollLeft=oldLeft;scroll.scrollTop=oldTop;lastSel=lastHover=undefined;sync(currentTime());updateStatistics();
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();if(pendingAnchor){scroll.scrollLeft=pendingAnchor.t*plotWidth-pendingAnchor.x;pendingAnchor=null;updateStatistics()}})}
  /* Zoom time around a point x (px from the left edge of the visible timeline). */
  function zoomAt(x,factor){
    if(!pendingAnchor)pendingAnchor={x,t:(scroll.scrollLeft+x)/plotWidth};
    zoom=clamp(zoom*factor,1,MAX_ZOOM);schedule();
  }
  function paint(){
    grid.classList.toggle('has-sel',bars.some(b=>b.item.symbol===selected));
    for(const b of bars){b.el.classList.toggle('sel',b.item.symbol===selected);b.el.classList.toggle('hover',b.item.symbol===hovered)}
  }
  function sync(time){
    if(!open||!model)return;if(cursor)cursor.style.transform='translateX('+((time-tMin)/span()*plotWidth)+'px)';
    if(selected!==lastSel||hovered!==lastHover){lastSel=selected;lastHover=hovered;paint()}
  }
  function setOpen(value){
    if(value&&Stringline.open)Stringline.close();if(value&&typeof Stops!=='undefined'&&Stops.open)Stops.close();open=!!value&&!!model&&allSections.length>0;pane.hidden=!open;document.body.classList.toggle('sl-open',open||Stringline.open||(typeof Stops!=='undefined'&&Stops.open));
    button.setAttribute('aria-pressed',String(open));button.setAttribute('aria-label',open?'Hide track occupancy':'Show track occupancy');drawHits();
    if(!open){selectedSection=null;$('#occSubPicker').open=false;tip.hidden=true;if(!Stringline.open)corridorLayer.replaceChildren();return}
    draw();
  }
  function onModel(){
    allSections=RTCOccupancyData.sections(model);for(const s of allSections)s.info=describe(s);zoom=2;selectedSection=null;
    const primary=RTCOccupancyData.defaultSubdivision(model);subdivisions=[...new Set(allSections.flatMap(section=>section.subdivisions))];
    if(primary&&!subdivisions.includes(primary))subdivisions.push(primary);subdivisions.sort((a,b)=>a.localeCompare(b));
    let saved=null;try{const value=JSON.parse(localStorage.getItem('rtc-occupancy-subdivisions'));if(Array.isArray(value)&&value.every(item=>typeof item==='string'))saved=value}catch(_){}
    const matching=saved?.filter(item=>subdivisions.includes(item));selectedSubs=new Set(saved&&(!saved.length||matching.length)?matching:(primary?[primary]:subdivisions.length?[subdivisions[0]]:[]));
    button.disabled=!allSections.length;button.title=allSections.length?'Track occupancy':'No siding sections';if(!allSections.length)setOpen(false);
    // movements without usable tail timing are listed with the other data checks
    const incomplete=allSections.reduce((n,s)=>n+s.incomplete,0);
    if(incomplete){const li=el('li','warn',incomplete+(incomplete===1?' siding movement':' siding movements')+' without tail timing');$('#checks').append(li)}
    applySubdivisions(false);if(open){scroll.scrollLeft=0;scroll.scrollTop=0;draw()}
  }

  /* ---------- interaction ---------- */
  button.addEventListener('click',()=>setOpen(!open));$('#occClose').addEventListener('click',()=>setOpen(false));
  $('#occExpand').addEventListener('click',()=>{const expanded=pane.classList.toggle('sl-expanded'),b=$('#occExpand');b.setAttribute('aria-pressed',String(expanded));b.setAttribute('aria-label',expanded?'Restore occupancy view':'Expand occupancy view');b.title=expanded?'Restore size':'Expand';requestAnimationFrame(draw)});
  $('#occSubAll').addEventListener('click',()=>{selectedSubs=new Set(subdivisions);applySubdivisions(true)});$('#occSubClear').addEventListener('click',()=>{selectedSubs.clear();applySubdivisions(true)});
  document.addEventListener('pointerdown',e=>{const p=$('#occSubPicker');if(p.open&&!p.contains(e.target))p.open=false});
  $('#occZoomIn').addEventListener('click',()=>zoomAt(available()/2,2));$('#occZoomOut').addEventListener('click',()=>zoomAt(available()/2,.5));
  $('#occFit').addEventListener('click',()=>{zoom=1;scroll.scrollLeft=0;draw()});scroll.addEventListener('scroll',updateStatistics,{passive:true});
  // The wheel zooms time around the pointer; a sideways trackpad swipe scrolls time.
  scroll.addEventListener('wheel',e=>{
    e.preventDefault();const unit=e.deltaMode===1?16:e.deltaMode===2?scroll.clientWidth:1;
    if(Math.abs(e.deltaX)>Math.abs(e.deltaY)){scroll.scrollLeft+=e.deltaX*unit;return}
    const r=scroll.getBoundingClientRect();zoomAt(clamp(e.clientX-r.left-LEFT,0,available()),Math.exp(-clamp(e.deltaY*unit,-300,300)*.0025));
  },{passive:false});
  // Bars share the app's tooltip and hover state, so the map and stringline highlight the same train.
  grid.addEventListener('pointerover',e=>{
    const b=e.target.closest?.('.occ-bar');if(!b)return;const item=bars[b.dataset.i]?.item;if(!item)return;setHover(item.symbol);
    tip.innerHTML='<b></b><span></span>';tip.firstChild.textContent=item.displaySymbol;tip.lastChild.textContent=formatTime(item.start)+' – '+clockParts(item.end).hms;
    tip.hidden=false;const r=b.getBoundingClientRect();tip.style.left=Math.min(r.left,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=(r.bottom+8)+'px';
  });
  grid.addEventListener('pointerout',e=>{if(e.target.closest?.('.occ-bar')&&!e.relatedTarget?.closest?.('.occ-bar')){tip.hidden=true;setHover(null)}});
  grid.addEventListener('click',e=>{const b=e.target.closest?.('.occ-bar');if(!b)return;const item=bars[b.dataset.i]?.item;if(!item)return;e.stopPropagation();if(selected!==item.symbol)select(item.symbol);setTime(item.start)});
  let pan=null,suppressClick=false;
  scroll.addEventListener('pointerdown',e=>{if(e.button!==0||!e.target.closest?.('.occ-track'))return;pan={id:e.pointerId,x:e.clientX,left:scroll.scrollLeft,moved:false}});
  scroll.addEventListener('pointermove',e=>{if(!pan||e.pointerId!==pan.id)return;const dx=e.clientX-pan.x;if(!pan.moved&&Math.abs(dx)<4)return;if(!pan.moved){pan.moved=true;scroll.setPointerCapture(e.pointerId);scroll.classList.add('occ-dragging');tip.hidden=true}e.preventDefault();scroll.scrollLeft=pan.left-dx});
  function endPan(e){if(!pan||e.pointerId!==pan.id)return;if(pan.moved){suppressClick=true;setTimeout(()=>{suppressClick=false},0);scroll.classList.remove('occ-dragging');if(scroll.hasPointerCapture(e.pointerId))scroll.releasePointerCapture(e.pointerId)}pan=null}
  scroll.addEventListener('pointerup',endPan);scroll.addEventListener('pointercancel',endPan);scroll.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopPropagation();suppressClick=false}},true);
  new ResizeObserver(()=>{if(open)schedule()}).observe(scroll);
  return {onModel,sync,refresh:draw,reveal,close:()=>setOpen(false),get open(){return open}};
})();
