/* Combine independent runs on a continuous virtual clock. Each source retains its current offset. */
'use strict';
window.RTCMultiSeed=(()=>{
  function bounds(source){let start=Infinity,end=-Infinity;for(const t of source.history.trains)for(const e of t.events){start=Math.min(start,e.arrival);end=Math.max(end,e.departure,Number.isFinite(e.tailDeparture)?e.tailDeparture:e.departure)}return {start:Math.floor(start),end:Math.ceil(end)}}
  function compatible(a,b){
    if(a.nodes.list.length!==b.nodes.list.length||a.links.links.length!==b.links.links.length)return false;
    for(let i=0;i<a.nodes.list.length;i++){const x=a.nodes.list[i],y=b.nodes.list[i];if(x.id!==y.id||x.x!==y.x||x.y!==y.y||x.subdivision!==y.subdivision||x.name!==y.name||x.fieldMarker!==y.fieldMarker)return false}
    for(let i=0;i<a.links.links.length;i++){const x=a.links.links[i],y=b.links.links[i];if(x.a!==y.a||x.b!==y.b||x.d!==y.d||x.type!==y.type||x.subdivision!==y.subdivision)return false}
    return true;
  }
  function combine(sources,warmup,cooldown){
    if(!sources.length)throw Error('Select at least one seed.');const first=sources[0].model;
    for(const source of sources.slice(1))if(!compatible(first,source.model))throw Error('The selected seeds have different NODE or LINK data. Load them separately.');
    let cursor=null;const windows=[],trains=[],history={trains,rows:0,checked:0,missingLinks:0,warnings:[]};
    for(const source of sources){const raw=source.model,observed=bounds(raw),priorShift=source.shift||0;observed.start-=priorShift;observed.end-=priorShift;const period=RTCPeriod.derive(raw.periodSources,raw.clockVotes,observed.start),range=period?RTCPeriod.range(period,warmup,cooldown):observed;
      const start=cursor===null?range.start:cursor,shift=start-range.start,end=start+range.end-range.start;cursor=end;
      const window={id:source.id,label:source.label,start,end,shift,period,originalStart:range.start,originalEnd:range.end};windows.push(window);
      const delta=shift-priorShift;
      for(const train of raw.history.trains){const original=train.displaySymbol||train.symbol;train.displaySymbol=original;train.symbol=sources.length>1?source.id+'\u241f'+original:original;train.seed=window;train.definitions=raw.trainDefinitions;
        if(delta){for(const e of train.events){e.arrival+=delta;e.departure+=delta;if(Number.isFinite(e.tailDeparture))e.tailDeparture+=delta}for(const interval of train.intervals){interval.start+=delta;interval.end+=delta}}
        if(!source.prepared)RTCTrainBody.prepare(train);trains.push(train)
      }
      source.shift=shift;source.prepared=true;
      history.rows+=raw.history.rows;history.checked+=raw.history.checked;history.missingLinks+=raw.history.missingLinks;history.warnings.push(...raw.history.warnings.map(w=>({...w,seed:source.label})));
    }
    return {...first,name:sources.length===1?first.name:sources.length+' seeds',history,windows,trainBySymbol:new Map(trains.map(t=>[t.symbol,t]))};
  }
  return {bounds,compatible,combine};
})();
