/* RTC 78D fixed-width model and history loader. All data stays in the browser. */
"use strict";
(() => {
  const required=['NODE','LINK','HISTORY','ROUTE'];
  function findCandidates(files){
    const groups=new Map();
    for(const file of files){const m=file.name.match(/^(.*)\.(NODE|LINK|HISTORY|ROUTE|LABEL|TRAIN|SUMMARY|OPTION)$/i);if(!m)continue;const base=m[1].toUpperCase(),ext=m[2].toUpperCase();if(!groups.has(base))groups.set(base,new Map());const group=groups.get(base);if(group.has(ext))throw Error('More than one '+ext+' file has the model name '+m[1]+'. Choose one model folder.');group.set(ext,file)}
    const candidates=[];
    for(const [base,group] of groups){
      if(!group.has('HISTORY')||!group.has('ROUTE'))continue;
      const seed=base.match(/^(.*)-R(\d+)$/),shared=seed?groups.get(seed[1]):null;
      const node=group.get('NODE')||shared?.get('NODE'),link=group.get('LINK')||shared?.get('LINK');
      if(!node||!link)continue;
      const files=new Map([['NODE',node],['LINK',link],['HISTORY',group.get('HISTORY')],['ROUTE',group.get('ROUTE')]]);for(const ext of ['LABEL','TRAIN','SUMMARY','OPTION']){const optional=group.get(ext)||shared?.get(ext);if(optional)files.set(ext,optional)}
      candidates.push({id:base,name:base,label:seed?'R'+seed[2]:base,files});
    }
    return candidates.sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true,sensitivity:'base'}));
  }
  function selectFiles(files) {
    const groups=new Map();
    for(const file of files){const match=file.name.match(/^(.*)\.(NODE|LINK|HISTORY|ROUTE)$/i);if(!match)continue;const key=match[1].toUpperCase(),ext=match[2].toUpperCase();if(!groups.has(key))groups.set(key,new Map());const group=groups.get(key);if(group.has(ext))throw Error('More than one '+ext+' file has the model name '+match[1]+'. Choose the four files for one model.');group.set(ext,file);}
    const complete=[...groups].filter(([,g])=>required.every(x=>g.has(x)));
    if(complete.length!==1)throw Error(complete.length?'More than one complete model was found. Choose the four files for one model.':'No matching set found. Select NODE, LINK, HISTORY and ROUTE files with the same base filename.');
    return {name:complete[0][0],files:complete[0][1]};
  }
  function parseNodes(text){
    const list=[],byId=new Map();
    for(const line of text.split(/\r?\n/)){
      const id=line.slice(2,14).trim();if(!/^[A-Z0-9]+\d/.test(id))continue;
      if(byId.has(id))throw Error('Duplicate NODE identifier: '+id);
      const a=line.slice(241,251).trim(),b=line.slice(252,262).trim(),x=Number(a),y=-Number(b);
      if(!a||!b||!Number.isFinite(x)||!Number.isFinite(y))throw Error('Missing or invalid schematic coordinates for node '+id+'.');
      const markerText=line.slice(79,89).trim(), marker=markerText!==''&&Number.isFinite(Number(markerText))?Number(markerText):null;
      const n={id,name:line.slice(16,32).trim(),subdivision:line.slice(674,694).trim(),fieldMarker:marker,x,y};list.push(n);byId.set(id,n);
    }
    if(!list.length)throw Error('No NODE records found. This prototype expects the RTC fixed-width NODE format.');return {list,byId};
  }
  function parseLabelGraphics(text){
    const graphics=[];for(const line of text.split(/\r?\n/)){const f=line.slice(0,110).trim().split(/\s+/);if(f.length<16||!/^\d+$/.test(f[0])||!/^[YN]$/.test(f[7])||!/^[HV]$/.test(f[9])||line.slice(210,530).trim())continue;const color=Number(f[11]),c=f.slice(12,16).map(Number);if(!/^\d+$/.test(f[11])||color>16||c.length!==4||c.some(n=>!Number.isFinite(n))||c[0]===c[2]||c[1]===c[3])continue;const layer=(line.match(/\b(OVER|UNDER)\s+\S\s+\d+\s*$/i)||[])[1];graphics.push({x:Math.min(c[0],c[2]),y:-Math.max(c[1],c[3]),width:Math.abs(c[2]-c[0]),height:Math.abs(c[3]-c[1]),color,under:layer?.toUpperCase()==='UNDER'})}return graphics;
  }
  function parseTrainDefinitions(text){const symbols=new Set();for(const line of text.split(/\r?\n/)){const m=line.match(/^\s*Train symbol:\s*(\S+)/i);if(m)symbols.add(m[1].toUpperCase())}return symbols}
  function parseLinks(text,byId){
    const links=[],graph=new Map();let invalid=0;
    for(const line of text.split(/\r?\n/)){const a=line.slice(2,14).trim(),b=line.slice(17,29).trim();if(!/^[A-Z0-9]+\d/.test(a)||!/^[A-Z0-9]+\d/.test(b))continue;
      if(!byId.has(a)||!byId.has(b)){invalid++;continue;}if(line[32]!=='Y')continue;
      const raw=line.slice(70,80).trim(),distance=Number(raw);if(!raw||!Number.isFinite(distance)||distance<0)throw Error('Invalid LINK distance between '+a+' and '+b+'.');
      const link={a,b,d:distance,type:line.slice(48,68).trim(),subdivision:line.slice(355,375).trim()};links.push(link);if(!graph.has(a))graph.set(a,new Map());graph.get(a).set(b,link);
    }
    if(invalid)throw Error(invalid+' LINK records reference nodes missing from the NODE file. Check that the files belong together.');if(!links.length)throw Error('No enabled LINK records found.');return {links,graph};
  }
  function csv(line){let fields=[],v='',quoted=false;for(let i=0;i<line.length;i++){let c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){v+='"';i++}else quoted=!quoted}else if(c===','&&!quoted){fields.push(v);v=''}else v+=c}fields.push(v);return fields;}
  function parseRoute(text){
    const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);let pos=lines.findIndex(l=>/^\s*Route index\s*,/i.test(l));if(pos<0)throw Error('ROUTE column header was not found.');
    const h=csv(lines[pos]).map(s=>s.trim().toLowerCase()),col=s=>h.indexOf(s),ix=col('route index'),symbol=col('train symbol'),node=col('node number'),arr=col('head-end arrival'),dep=col('head-end departure');
    if([ix,symbol,node,arr,dep].some(i=>i<0))throw Error('ROUTE is missing required train, node, index or time columns.');
    const lookup=new Map(),clockVotes=[];const requested=col('requested dep without day');for(const line of lines.slice(pos+1)){const a=csv(line);if(a.length<=Math.max(ix,symbol,node,arr,dep))continue;const train=a[symbol].trim().toUpperCase(),index=Number(a[ix]),id=a[node].trim(),arrival=Number(a[arr]),departure=Number(a[dep]);if(!train||!id||!Number.isInteger(index)||!Number.isFinite(arrival)||!Number.isFinite(departure))continue;if(requested>=0){const m=(a[requested]||'').trim().match(/^(Su|Mo|Tu|We|Th|Fr|Sa):(\d+):(\d+)(?::(\d+))?/i);if(m){const names=['su','mo','tu','we','th','fr','sa'],local=departure-18000,day=Math.floor(local/86400),tod=local-day*86400,scheduled=+m[2]*3600+ +m[3]*60+ +(m[4]||0),adjust=tod-scheduled>43200?1:tod-scheduled< -43200?-1:0;clockVotes.push((names.indexOf(m[1].toLowerCase())-day+adjust+700000)%7)}}let key=train+'|'+index;if(lookup.has(key)){const prior=lookup.get(key);if(prior.id!==id||prior.arrival!==arrival||prior.departure!==departure)throw Error('Conflicting ROUTE rows for '+key+'.');}lookup.set(key,{id,arrival,departure});}
    if(!lookup.size)throw Error('No valid ROUTE records found.');lookup.clockVotes=clockVotes;return lookup;
  }
  async function forEachLine(file,callback){
    if(typeof file.stream!=='function'){for(const l of (await file.text()).split(/\r?\n/))callback(l);return;}
    const reader=file.stream().getReader(),decoder=new TextDecoder();let pending='';for(;;){const part=await reader.read();if(part.done)break;pending+=decoder.decode(part.value,{stream:true});const last=pending.lastIndexOf('\n');if(last>=0){for(const line of pending.slice(0,last).split('\n'))callback(line.replace(/\r$/,''));pending=pending.slice(last+1);}}pending+=decoder.decode();if(pending)callback(pending.replace(/\r$/,''));
  }
  // Prefer the longest internally ordered stretches; never connect separate stretches.
  function retainOrderedSections(train,graph){
    const fragments=[];let fragment=[];
    for(const event of train.events){const last=fragment[fragment.length-1];if(last&&event.arrival<last.departure){fragments.push(fragment);fragment=[];}fragment.push(event)}
    if(fragment.length)fragments.push(fragment);
    const accepted=[],occupied=[];
    for(const candidate of fragments.map((events,index)=>({events,index})).sort((a,b)=>b.events.length-a.events.length||a.index-b.index)){
      let part=[];const flush=()=>{if(part.length){accepted.push(part);occupied.push([part[0].arrival,part[part.length-1].departure]);part=[]}};
      for(const event of candidate.events){if(occupied.some(([start,end])=>event.arrival<=end&&event.departure>=start))flush();else part.push(event)}flush();
    }
    accepted.sort((a,b)=>a[0].arrival-b[0].arrival);
    const originalCount=train.events.length;train.events=[];train.intervals=[];train.missingLinks=0;
    for(const part of accepted){
      if(train.events.length)part[0].breakBefore=true;
      train.intervals.push({start:part[0].arrival,end:part[part.length-1].departure});
      for(let i=0;i<part.length;i++){if(i&& !graph.get(part[i-1].id)?.has(part[i].id))train.missingLinks++;train.events.push(part[i]);}
    }
    if(train.timeWarning)train.timeWarning.skippedEvents=originalCount-train.events.length;
  }
  async function parseHistory(file,nodeList,route,graph){
    const trains=[],seen=new Set();let current=null,rows=0,checked=0,mismatches=[];
    await forEachLine(file,line=>{
      const header=line.match(/^\s*Run-time train:\s*(\S+)/i);if(header){const symbol=header[1].toUpperCase();if(seen.has(symbol))throw Error('Duplicate HISTORY run-time train symbol: '+symbol);seen.add(symbol);current={symbol,via:/^VIA-/i.test(symbol),events:[],missingLinks:0,timeWarning:null};trains.push(current);return;}
      if(!current)return;const a=line.trim().split(/\s+/);if(a.length<=15||!/^\d+$/.test(a[0])||!/^\d+$/.test(a[1])||!/^[YN]$/.test(a[2]))return;
      const index=Number(a[0]),nodeNumber=Number(a[1]),node=nodeList[nodeNumber-1],speedMps=Number(a[7]),arrival=Number(a[8]),departure=Number(a[10]),tailDeparture=Number(a[11]),dwell=Number(a[13]),waitSchedule=Number(a[14]),stopDelay=Number(a[15]),switchDelay=Number(a[16]),walkDelay=Number(a[17]);
      if(!node)throw Error('HISTORY node index '+nodeNumber+' is outside the supplied NODE file.');if(!Number.isFinite(arrival)||!Number.isFinite(departure)||departure<arrival)throw Error('Invalid HISTORY time for '+current.symbol+' at route index '+index+'.');
      const last=current.events[current.events.length-1];if(last){if(arrival<last.departure&&!current.timeWarning)current.timeWarning={symbol:current.symbol,index,previousNode:last.id,node:node.id,previousDeparture:last.departure,arrival};if(!graph.get(last.id)?.has(node.id))current.missingLinks++;}
      const expected=route.get(current.symbol+'|'+index);if(expected){checked++;if(expected.id!==node.id||expected.arrival!==arrival||expected.departure!==departure){if(mismatches.length<5)mismatches.push(current.symbol+' #'+index+': NODE '+node.id+' / ROUTE '+expected.id+', HISTORY '+arrival+'/'+departure+' / ROUTE '+expected.arrival+'/'+expected.departure);}}
      current.events.push({id:node.id,nodeNumber,index,arrival,departure,tailDeparture,dwell,waitSchedule,stopDelay,switchDelay,walkDelay,speedMps:Number.isFinite(speedMps)&&speedMps>=0?speedMps:null});rows++;
    });
    for(const train of trains)if(train.events.length)retainOrderedSections(train,graph);
    const usable=trains.filter(t=>t.events.length),warnings=trains.filter(t=>t.timeWarning).map(t=>t.timeWarning);
    if(!rows)throw Error('No run-time train records found in HISTORY.');if(!checked)throw Error('No HISTORY records could be checked against ROUTE. Check that both files belong to the same run.');if(mismatches.length)throw Error('HISTORY/NODE/ROUTE validation failed: '+mismatches.join('; '));if(!usable.length)throw Error('No train runs have a valid chronological history.');
    return {trains:usable,rows:usable.reduce((sum,t)=>sum+t.events.length,0),checked,missingLinks:usable.reduce((sum,t)=>sum+t.missingLinks,0),warnings};
  }
  async function discover(files,progress=()=>{}){
    const zips=files.filter(file=>/\.zip$/i.test(file.name));
    if(zips.length){
      if(zips.length!==1||files.length!==1)throw Error('Choose one ZIP file, or choose the four model files separately.');
      if(typeof JSZip==='undefined')throw Error('The ZIP reader could not be loaded.');
      progress('Reading ZIP…');let archive;try{archive=await JSZip.loadAsync(await zips[0].arrayBuffer())}catch(_){throw Error('Could not read this ZIP file. Use a valid, unencrypted ZIP archive.')}
      const entries=Object.values(archive.files).filter(entry=>!entry.dir&&/\.(NODE|LINK|HISTORY|ROUTE|LABEL|TRAIN|SUMMARY|OPTION)$/i.test(entry.name)).map(entry=>({name:entry.name.split('/').pop(),entry}));
      files=entries;
    }
    const candidates=findCandidates(files);if(!candidates.length)throw Error('No matching set found. Select NODE, LINK, HISTORY and ROUTE files for the same model and run.');
    return {candidates};
  }
  async function loadCandidate(candidate,progress=()=>{}){
    const f=new Map();for(const ext of [...required,...['LABEL','TRAIN','SUMMARY','OPTION'].filter(ext=>candidate.files.has(ext))]){const item=candidate.files.get(ext);if(item.entry){progress('Extracting '+ext+'…');try{f.set(ext,new File([await item.entry.async('uint8array')],item.name))}catch(_){throw Error('Could not extract '+item.name+' from the ZIP. Encrypted entries are not supported.')}}else f.set(ext,item)}
    progress('Reading NODE…');const nodes=parseNodes(await f.get('NODE').text());progress('Reading LINK…');const links=parseLinks(await f.get('LINK').text(),nodes.byId);const graphics=f.has('LABEL')?parseLabelGraphics(await f.get('LABEL').text()):[],trainDefinitions=f.has('TRAIN')?parseTrainDefinitions(await f.get('TRAIN').text()):null;progress('Reading ROUTE…');const route=parseRoute(await f.get('ROUTE').text());progress('Reading and validating HISTORY…');const history=await parseHistory(f.get('HISTORY'),nodes.list,route,links.graph);const periodSources={summary:f.has('SUMMARY')?await f.get('SUMMARY').text():'',option:f.has('OPTION')?await f.get('OPTION').text():''};return {name:candidate.name,nodes,links,history,graphics,trainDefinitions,clockVotes:route.clockVotes,periodSources};
  }
  async function load(files,progress=()=>{}){
    const catalog=await discover(files,progress);if(catalog.candidates.length!==1)throw Error('More than one run was found. Choose a seed.');return loadCandidate(catalog.candidates[0],progress);
  }
  window.RTCModelLoader={selectFiles,findCandidates,discover,loadCandidate,parseNodes,parseLinks,parseLabelGraphics,parseTrainDefinitions,parseRoute,parseHistory,load};
})();
