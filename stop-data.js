/* Group only against TRAIN definitions and retain recorded event categories. */
"use strict";
(() => {
  function groupSymbol(symbol,definitions){if(!definitions?.size)return symbol;const parent=symbol.replace(/-\d+$/,''),matches=[...new Set([symbol,parent])].filter(s=>definitions.has(s));return matches.length===1?matches[0]:symbol}
  function build(model){
    const groups=new Map(),invalidEvents=[];let invalid=0,unmatched=0;
    for(const train of model.history.trains){const key=groupSymbol(train.symbol,model.trainDefinitions);if(model.trainDefinitions?.size){const parent=train.symbol.replace(/-\d+$/,''),matches=[...new Set([train.symbol,parent])].filter(s=>model.trainDefinitions.has(s));if(matches.length!==1)unmatched++}
      if(!groups.has(key))groups.set(key,{symbol:key,runs:[],active:[],parts:[],visits:[],stops:[],nodeIntervals:[]});const group=groups.get(key);group.runs.push(train);let active=null;
      const finish=()=>{if(active){group.active.push(active);active=null}};
      for(let i=0;i<train.events.length;i++){const e=train.events[i],prior=train.events[i-1],connected=prior&&!e.breakBefore&&model.links.graph.get(prior.id)?.has(e.id);
        if(!active||!connected){finish();active={start:e.arrival,end:e.departure,train}}else active.end=e.departure;
        const sub=model.nodes.byId.get(e.id)?.subdivision||'';group.visits.push({train,subdivision:sub});if(e.departure>e.arrival)group.parts.push({start:e.arrival,end:e.departure,train,subdivision:sub});
        const next=train.events[i+1];if(next&&!next.breakBefore){const link=model.links.graph.get(e.id)?.get(next.id);if(link&&next.arrival>e.departure)group.parts.push({start:e.departure,end:next.arrival,train,subdivision:link.subdivision||''})}
        if((!next||next.breakBefore)&&e.bodyValid&&Number.isFinite(e.tailDeparture)){const tail=Math.max(e.departure,Math.min(e.tailDeparture,next?.arrival??Infinity));active.end=Math.max(active.end,tail);if(tail>e.departure)group.parts.push({start:e.departure,end:tail,train,subdivision:sub})}
        const parts=[e.dwell,e.waitSchedule,e.stopDelay,e.switchDelay,e.walkDelay],duration=e.departure-e.arrival;
        if(!parts.every(n=>Number.isFinite(n)&&n>=0)||parts.reduce((a,b)=>a+b,0)!==duration){if(duration>0){invalid++;invalidEvents.push({train,event:e,subdivision:sub})}continue}
        const seconds=e.stopDelay+e.switchDelay+e.walkDelay,dwellSeconds=e.dwell+e.waitSchedule;if(duration>0){const interval={start:e.arrival,end:e.departure,seconds,dwellSeconds,train,event:e,subdivision:sub,mixed:seconds>0&&dwellSeconds>0};group.nodeIntervals.push(interval);if(seconds>0)group.stops.push(interval)}
      }finish();
    }
    return {groups:[...groups.values()].sort((a,b)=>a.symbol.localeCompare(b.symbol,undefined,{numeric:true})),invalid,invalidEvents,unmatched};
  }
  function filtered(group,selected,include=()=>true){const visits=group.visits.filter(v=>include(v.train)&&selected.has(v.subdivision)),parts=group.parts.filter(p=>include(p.train)&&selected.has(p.subdivision)),events=group.nodeIntervals.filter(e=>include(e.train)&&selected.has(e.subdivision)),trains=new Set([...visits.map(v=>v.train),...parts.map(p=>p.train)]),active=[];for(const part of parts){const last=active[active.length-1];if(last&&last.train===part.train&&last.end===part.start)last.end=part.end;else active.push({...part})}return {runs:group.runs.filter(t=>trains.has(t)),active,nodeIntervals:events,stops:events.filter(e=>e.seconds>0)}}
  function metrics(group,include=()=>true){const stop=group.stops.filter(s=>include(s.train)).reduce((n,s)=>n+s.seconds,0),trip=group.active.filter(a=>include(a.train)).reduce((n,a)=>n+Math.max(0,a.end-a.start),0);return {stop,trip,ratio:trip>0?stop/trip:null}}
  function averageMetrics(group,include=()=>true){const count=group.runs.filter(include).length,total=metrics(group,include),stop=count?total.stop/count:0,trip=count?total.trip/count:0;return {stop,trip,ratio:trip>0?stop/trip:null,count,totalStop:total.stop}}
  window.RTCStopData={groupSymbol,build,filtered,metrics,averageMetrics};
})();
