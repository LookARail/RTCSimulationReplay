"use strict";
/* Train stops pane: one row per trip (runs grouped only by a unique TRAIN match), showing when each run was
   moving, dwelling and delayed. Shares the model, clock, filter, selection and hover with the map. */
const Stops=(()=>{
  const pane=$('#stops'),scroll=$('#stopsScroll'),grid=$('#stopsGrid'),meta=$('#stopsMeta'),summary=$('#stopsSummary'),button=$('#stopsBtn');
  const LEFT=150,RIGHT=308,ROW=34,LANE=16,MAX_ZOOM=512;
  const STEPS=[60,120,300,600,900,1800,3600,7200,10800,21600,43200,86400,172800,345600];
  let open=false,data={groups:[],invalidEvents:[]},subdivisions=[],selectedSubs=new Set(),rows=[],bars=[],zoom=2,plotWidth=1,sortKey='name',sortDir=1,percentile=85,percentileClick=null;
  let frame=0,pendingAnchor=null,lastSel,lastHover,dirty=true,lastAvailable=0,cursor=null,axis=null,lines=null,barsByTrain=new Map();
  const span=()=>Math.max(1,tMax-tMin),available=()=>Math.max(100,scroll.clientWidth-LEFT-RIGHT);
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
  const inFilter=train=>scope==='all'||(scope==='via')===train.via;
  // 9h 05m · 40m · 35s
  function dur(seconds){seconds=Math.max(0,Math.round(seconds));const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60);return h?h+'h '+pad2(m)+'m':m?m+'m':seconds?seconds+'s':'0'}

  /* ---------- statistics and sorting ---------- */
  function updateStatistics(){
    if(!open)return;let total=0,totalMax=0;
    for(const row of rows){const v=RTCStopData.averageMetrics(row.view,undefined,percentile);row.values=v;row.stop.textContent=dur(v.stop)+(v.stopMax>v.stop?'–'+dur(v.stopMax):'');row.pct.textContent=v.ratio==null?'—':(v.ratio*100).toFixed(1)+(v.ratioMax>v.ratio?'–'+(v.ratioMax*100).toFixed(1):'')+'%';row.stop.title=row.pct.title=v.stopMax>v.stop?'Range: the period boundary cuts through a mixed delay and dwell interval.':'';row.trip.textContent=dur(v.trip);row.percentile.textContent=v.tripPercentile==null?'—':dur(v.tripPercentile);total+=v.totalStop;totalMax+=v.totalStopMax}
    sortRows();summary.textContent=rows.length?'Total stop delay '+dur(total)+(totalMax>total?'–'+dur(totalMax):''):'No trips in the selected subdivisions';
  }
  function sortRows(){
    const sorted=rows.slice().sort((a,b)=>{const name=a.group.symbol.localeCompare(b.group.symbol,undefined,{numeric:true});if(sortKey==='name')return sortDir*name;const x=a.values[sortKey],y=b.values[sortKey];if(x==null||y==null)return x==null?(y==null?name:1):-1;return sortDir*(x-y)||name});
    if(sorted.some((r,i)=>r!==rows[i])){const top=scroll.scrollTop;for(const row of sorted)grid.append(row.element);rows=sorted;scroll.scrollTop=top}
  }
  function setSort(key){if(sortKey===key)sortDir=-sortDir;else{sortKey=key;sortDir=key==='name'?1:-1}draw()}

  /* ---------- subdivision picker ---------- */
  function updatePicker(){
    const list=$('#stopsSubList');list.replaceChildren();
    for(const sub of subdivisions){const label=el('label'),input=document.createElement('input');input.type='checkbox';input.checked=selectedSubs.has(sub);input.addEventListener('change',()=>{if(input.checked)selectedSubs.add(sub);else selectedSubs.delete(sub);applySubdivisions(true)});label.append(input,el('span',null,sub||'Unspecified'));list.append(label)}
    const chosen=[...selectedSubs].map(s=>s||'Unspecified');
    $('#stopsSubSummary').textContent=!chosen.length?'None':chosen.length===subdivisions.length?'All subdivisions':chosen.length<=2?chosen.join(', '):chosen.length+' selected';
  }
  function applySubdivisions(save){if(save)try{localStorage.setItem('rtc-stops-subdivisions',JSON.stringify([...selectedSubs]))}catch(_){}updatePicker();dirty=true;if(open){scroll.scrollTop=0;draw()}}

  /* ---------- chart ---------- */
  // Same time grid as the occupancy pane: HH:MM on the Eastern clock, "Day N" at midnight.
  function ticks(){
    const pxPerSec=plotWidth/span(),step=STEPS.find(s=>s*pxPerSec>=72)||STEPS[STEPS.length-1],out=[];
    for(let k=Math.ceil((tMin+TZ_OFFSET)/step)*step;k-TZ_OFFSET<=tMax;k+=step){const t=k-TZ_OFFSET,c=clockParts(t),day=mod(k,86400)===0;out.push({x:(t-tMin)/span()*100,label:day?'Day '+c.day:c.hms.slice(0,5),day})}
    return out;
  }
  function sortButton(key,text){const b=el('button','occ-sort',text+(sortKey===key?(sortDir>0?' ▲':' ▼'):''));b.type='button';b.addEventListener('click',()=>setSort(key));return b}
  function percentileButton(){
    const b=el('button','occ-sort stops-percentile','Runtime P'+percentile+(sortKey==='tripPercentile'?(sortDir>0?' ▲':' ▼'):'')+' ✎');
    b.type='button';b.title='Click to sort; double-click or press F2 to change percentile';b.setAttribute('aria-label','Runtime percentile '+percentile+'. Click to sort; press F2 to edit.');
    const edit=()=>{
      clearTimeout(percentileClick);percentileClick=null;const parent=b.parentElement;if(!parent)return;const input=el('input','stops-percentile-input');input.type='number';input.min='1';input.max='100';input.step='1';input.value=percentile;input.setAttribute('aria-label','Runtime percentile, 1 to 100');input.title='Enter a whole number from 1 to 100';parent.replaceChildren(input);input.focus();input.select();let finished=false;
      const cancel=()=>{if(finished)return;finished=true;if(input.isConnected){parent.replaceChildren(b);b.focus()}};
      input.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();cancel()}else if(e.key==='Enter'){e.preventDefault();const value=input.valueAsNumber;if(!Number.isInteger(value)||value<1||value>100){input.setCustomValidity('Enter a whole number from 1 to 100.');input.reportValidity();return}input.setCustomValidity('');finished=true;percentile=value;draw();}});
      input.addEventListener('input',()=>input.setCustomValidity(''));input.addEventListener('blur',cancel);
    };
    b.addEventListener('click',e=>{if(e.detail===0){setSort('tripPercentile');return}if(e.detail>1)return;clearTimeout(percentileClick);percentileClick=setTimeout(()=>{percentileClick=null;if(b.isConnected)setSort('tripPercentile')},500)});
    b.addEventListener('dblclick',e=>{e.preventDefault();edit()});b.addEventListener('keydown',e=>{if(e.key==='F2'){e.preventDefault();edit()}});return b;
  }
  function draw(){
    if(!open||!model)return;const oldLeft=scroll.scrollLeft,oldTop=scroll.scrollTop;
    rows=[];bars=[];barsByTrain=new Map();const fragment=document.createDocumentFragment();
    const head=el('div','occ-row occ-head'),corner=el('div','occ-label'),timeline=el('div','occ-time');corner.append(sortButton('name','Train'));axis=timeline;
    const cell=(cls,b)=>{const c=el('div','occ-util '+cls);if(b)c.append(b);return c};
    head.append(corner,timeline,cell('stops-stop',sortButton('stop','Stop')),cell('stops-pct',sortButton('ratio','Stop %')),cell('stops-trip',sortButton('trip','Runtime')),cell('stops-p85',percentileButton()));fragment.append(head);
    for(const group of data.groups){
      const view=RTCStopData.filtered(group,selectedSubs,inFilter,tMin,tMax),runs=view.runs;if(!runs.length)continue;
      const row=el('div','occ-row'),label=el('div','occ-label stops-name',group.symbol),area=el('div','occ-time occ-track');
      area.addEventListener('click',e=>{if(e.target.closest('.stops-bar'))return;const r=area.getBoundingClientRect();if(r.width)setTime(tMin+clamp((e.clientX-r.left)/r.width,0,1)*span())});
      // runs of one trip that overlap in time get their own lane
      const ends=[],lane=new Map();
      for(const train of runs.slice().sort((a,b)=>a.events[0].arrival-b.events[0].arrival)){const start=train.events[0].arrival;let i=ends.findIndex(end=>end<=start);if(i<0)i=ends.length;ends[i]=train.events[train.events.length-1].departure;lane.set(train,i)}
      const height=Math.max(ROW,ends.length*LANE+10),add=(start,end,train,cls,info)=>{
        start=Math.max(start,tMin,train.seed?.start??-Infinity);end=Math.min(end,tMax,train.seed?.end??Infinity);if(end<=start)return;const b=el('button','stops-bar '+cls+' '+(train.via?'via':'frt'));b.type='button';b.dataset.i=bars.length;
        b.style.left=((start-tMin)/span()*100)+'%';b.style.width=Math.max(.02,(end-start)/span()*100)+'%';
        b.style.top=(ends.length===1?(height-12)/2:5+lane.get(train)*LANE)+'px';b.setAttribute('aria-label',displaySymbol(train));
        area.append(b);const item={el:b,train,start,end,info};bars.push(item);if(!barsByTrain.has(train.symbol))barsByTrain.set(train.symbol,[]);barsByTrain.get(train.symbol).push(item);
      };
      for(const a of view.active)add(a.start,a.end,a.train,'stops-active',null);
      for(const s of view.nodeIntervals){const split=s.start+s.dwellSeconds;if(s.dwellSeconds>0)add(s.start,split,s.train,'stops-dwell',s);if(s.seconds>0)add(split,s.end,s.train,'stops-delay',s)}
      row.style.height=height+'px';
      const stop=el('div','occ-util stops-stop'),pct=el('div','occ-util stops-pct'),trip=el('div','occ-util stops-trip'),percentileCell=el('div','occ-util stops-p85');
      percentileCell.title='Runtime percentile across included runs';row.append(label,area,stop,pct,trip,percentileCell);fragment.append(row);rows.push({group,view,element:row,stop,pct,trip,percentile:percentileCell,values:{stop:0,trip:0,ratio:null}});
    }
    lines=el('div','stops-lines');cursor=el('i','occ-cursor');fragment.append(lines,cursor);grid.replaceChildren(fragment);dirty=false;layout();
    meta.textContent=rows.length+(rows.length===1?' trip':' trips');$('#stopsExport').disabled=!rows.length;
    scroll.scrollLeft=oldLeft;scroll.scrollTop=oldTop;lastSel=lastHover=undefined;sync(currentTime());updateStatistics();
  }
  /* Zoom and resize only change the plot width and the time grid: bars are placed in percentages,
     so rows are not rebuilt. The grid width is set directly rather than through an inherited variable,
     which would restyle every bar. */
  function layout(){
    if(!axis)return;lastAvailable=available();plotWidth=Math.max(lastAvailable,lastAvailable*zoom);grid.style.width=(LEFT+plotWidth+RIGHT)+'px';lines.style.width=plotWidth+'px';
    const marks=ticks(),labels=document.createDocumentFragment(),rules=document.createDocumentFragment();
    for(const m of marks){const tick=el('span','occ-tick'+(m.day?' day':''),m.label),line=el('i','occ-gridline'+(m.day?' day':''));tick.style.left=line.style.left=m.x+'%';labels.append(tick);rules.append(line)}
    axis.replaceChildren(labels);lines.replaceChildren(rules);if(cursor)cursor.style.transform='translateX('+((currentTime()-tMin)/span()*plotWidth)+'px)';
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(dirty)draw();else layout();if(pendingAnchor){scroll.scrollLeft=pendingAnchor.t*plotWidth-pendingAnchor.x;pendingAnchor=null}})}
  function zoomAt(x,factor){if(!pendingAnchor)pendingAnchor={x,t:(scroll.scrollLeft+x)/plotWidth};zoom=clamp(zoom*factor,1,MAX_ZOOM);schedule()}
  function paint(){
    grid.classList.toggle('has-sel',barsByTrain.has(selected));
    for(const symbol of new Set([lastSel,selected,lastHover,hovered]))for(const b of barsByTrain.get(symbol)||[]){b.el.classList.toggle('sel',symbol===selected);b.el.classList.toggle('hover',symbol===hovered)}
  }
  function sync(time){
    if(!open||!model)return;if(cursor)cursor.style.transform='translateX('+((time-tMin)/span()*plotWidth)+'px)';
    if(selected!==lastSel||hovered!==lastHover){paint();lastSel=selected;lastHover=hovered}
  }
  function setOpen(value){
    if(value&&Stringline.open)Stringline.close();if(value&&Occupancy.open)Occupancy.close();
    open=!!value&&!!model&&data.groups.length>0;pane.hidden=!open;document.body.classList.toggle('sl-open',open||Stringline.open||Occupancy.open);
    button.setAttribute('aria-pressed',String(open));button.setAttribute('aria-label',open?'Hide train stops':'Show train stops');
    if(open){if(dirty||!cursor)draw();else{if(Math.abs(lastAvailable-available())>.5)layout();sync(currentTime())}}else{$('#stopsSubPicker').open=false;tip.hidden=true}
  }
  // Stop events whose timing components do not add up are listed with the other data checks, by trip.
  function listIssues(){
    $('#checks').querySelector('.stops-check')?.remove();const events=data.invalidEvents||[];if(!events.length)return;
    const symbols=[...new Set(events.map(r=>displaySymbol(r.train)))],li=el('li','warn stops-check'),more=el('details'),list=el('ul');
    more.append(el('summary',null,events.length+(events.length===1?' stop event':' stop events')+' with incomplete timing'),list);
    list.append(...symbols.map(s=>{const item=el('li');item.append(el('b',null,s));return item}));li.append(more);$('#checks').append(li);
  }
  function onModel(){
    data=RTCStopData.build(model);dirty=true;pendingAnchor=null;zoom=2;listIssues();
    const primary=RTCOccupancyData.defaultSubdivision(model);
    subdivisions=[...new Set(data.groups.flatMap(g=>[...g.visits.map(v=>v.subdivision),...g.parts.map(p=>p.subdivision)]))];
    if(primary&&!subdivisions.includes(primary))subdivisions.push(primary);subdivisions.sort((a,b)=>a.localeCompare(b));
    let saved=null;try{const value=JSON.parse(localStorage.getItem('rtc-stops-subdivisions'));if(Array.isArray(value)&&value.every(s=>typeof s==='string'))saved=value}catch(_){}
    const matching=saved?.filter(s=>subdivisions.includes(s));selectedSubs=new Set(saved&&(!saved.length||matching.length)?matching:(primary?[primary]:subdivisions.length?[subdivisions[0]]:[]));
    updatePicker();button.disabled=!data.groups.length;button.title=data.groups.length?'Train stops':'No train runs';if(!data.groups.length)setOpen(false);
    if(open){scroll.scrollLeft=0;scroll.scrollTop=0;draw()}
  }

  /* ---------- interaction ---------- */
  button.addEventListener('click',()=>setOpen(!open));$('#stopsClose').addEventListener('click',()=>setOpen(false));
  $('#stopsExpand').addEventListener('click',()=>{const expanded=pane.classList.toggle('sl-expanded'),b=$('#stopsExpand');b.setAttribute('aria-pressed',String(expanded));b.setAttribute('aria-label',expanded?'Restore train stops':'Expand train stops');b.title=expanded?'Restore size':'Expand';schedule()});
  $('#stopsSubAll').addEventListener('click',()=>{selectedSubs=new Set(subdivisions);applySubdivisions(true)});$('#stopsSubClear').addEventListener('click',()=>{selectedSubs.clear();applySubdivisions(true)});
  document.addEventListener('pointerdown',e=>{const p=$('#stopsSubPicker');if(p.open&&!p.contains(e.target))p.open=false});
  $('#stopsZoomIn').addEventListener('click',()=>zoomAt(available()/2,2));$('#stopsZoomOut').addEventListener('click',()=>zoomAt(available()/2,.5));
  $('#stopsExport').addEventListener('click',()=>{if(!rows.length)return;const csv=RTCStopExport.make(rows,percentile),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='train-stop-statistics.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
  $('#stopsFit').addEventListener('click',()=>{zoom=1;pendingAnchor=null;layout();scroll.scrollLeft=0});
  // The wheel zooms time around the pointer; a sideways trackpad swipe scrolls time.
  scroll.addEventListener('wheel',e=>{
    e.preventDefault();const unit=e.deltaMode===1?16:e.deltaMode===2?scroll.clientWidth:1;
    if(Math.abs(e.deltaX)>Math.abs(e.deltaY)){scroll.scrollLeft+=e.deltaX*unit;return}
    const r=scroll.getBoundingClientRect();zoomAt(clamp(e.clientX-r.left-LEFT,0,available()),Math.exp(-clamp(e.deltaY*unit,-300,300)*.0025));
  },{passive:false});
  // Shared tooltip and hover: the trip, then where and how long it stood.
  grid.addEventListener('pointerover',e=>{
    const b=e.target.closest?.('.stops-bar');if(!b)return;const bar=bars[b.dataset.i];if(!bar)return;setHover(bar.train.symbol);
    const s=bar.info,text=s?nodeName(s.event.id)+' · '+[s.dwellSeconds&&'dwell '+dur(s.dwellSeconds),s.seconds&&'delay '+dur(s.seconds)].filter(Boolean).join(', '):formatTime(bar.start)+' – '+clockParts(bar.end).hms;
    tip.innerHTML='<b></b><span></span>';tip.firstChild.textContent=displaySymbol(bar.train);tip.lastChild.textContent=text;
    tip.hidden=false;const r=b.getBoundingClientRect();tip.style.left=Math.min(e.clientX,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=(r.bottom+8)+'px';
  });
  grid.addEventListener('pointerout',e=>{if(e.target.closest?.('.stops-bar')&&!e.relatedTarget?.closest?.('.stops-bar')){tip.hidden=true;setHover(null)}});
  // Clicking a bar selects the run and moves the replay to the clicked time, as in the stringline.
  grid.addEventListener('click',e=>{const b=e.target.closest?.('.stops-bar');if(!b)return;const bar=bars[b.dataset.i];if(!bar)return;e.stopPropagation();const r=b.getBoundingClientRect(),f=r.width?clamp((e.clientX-r.left)/r.width,0,1):0,changed=selected!==bar.train.symbol;if(changed)select(bar.train.symbol,false);setTime(bar.start+(bar.end-bar.start)*f);if(changed)scrollSelectedIntoView()});
  let pan=null,suppressClick=false;
  scroll.addEventListener('pointerdown',e=>{if(e.button!==0||!e.target.closest?.('.occ-track'))return;pan={id:e.pointerId,x:e.clientX,left:scroll.scrollLeft,moved:false}});
  scroll.addEventListener('pointermove',e=>{if(!pan||e.pointerId!==pan.id)return;const dx=e.clientX-pan.x;if(!pan.moved&&Math.abs(dx)<4)return;if(!pan.moved){pan.moved=true;scroll.setPointerCapture(e.pointerId);scroll.classList.add('occ-dragging');tip.hidden=true}e.preventDefault();scroll.scrollLeft=pan.left-dx});
  function endPan(e){if(!pan||e.pointerId!==pan.id)return;if(pan.moved){suppressClick=true;setTimeout(()=>{suppressClick=false},0);scroll.classList.remove('occ-dragging');if(scroll.hasPointerCapture(e.pointerId))scroll.releasePointerCapture(e.pointerId)}pan=null}
  scroll.addEventListener('pointerup',endPan);scroll.addEventListener('pointercancel',endPan);scroll.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopPropagation();suppressClick=false}},true);
  new ResizeObserver(()=>{if(open&&Math.abs(lastAvailable-available())>.5)schedule()}).observe(scroll);
  function refresh(){dirty=true;if(open)draw()}
  return {onModel,sync,refresh,close:()=>setOpen(false),get open(){return open}};
})();
