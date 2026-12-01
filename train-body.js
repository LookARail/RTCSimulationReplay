/* Interpolate recorded tail-clearance times along the train's retained path. */
"use strict";
(() => {
  function prepare(train){
    const events=train.events;let start=0,section=0;
    for(let i=0;i<=events.length;i++)if(i===events.length||(i>0&&events[i].breakBefore)){
      let valid=true,previous=-Infinity;
      for(let j=start;j<i;j++){const e=events[j];if(!Number.isFinite(e.tailDeparture)||e.tailDeparture<e.departure||e.tailDeparture<previous)valid=false;previous=e.tailDeparture;}
      for(let j=start;j<i;j++){events[j].bodyStart=start;events[j].bodyEnd=i-1;events[j].bodyValid=valid;}
      if(valid&&train.intervals?.[section])train.intervals[section].end=Math.max(train.intervals[section].end,Math.min(events[i-1].tailDeparture,train.intervals[section+1]?.start??Infinity));
      section++;
      start=i;
    }
  }
  function body(train,head,time,model){
    const events=train.events,headIndex=head.index,event=events[headIndex];if(!event?.bodyValid)return null;
    const start=event.bodyStart;
    // A stopped train is rigid: keep the estimated tail fixed throughout its dwell.
    const t=!head.next&&time>=event.arrival&&time<=event.departure?event.arrival:time;
    let lo=start,hi=headIndex+1;while(lo<hi){const mid=(lo+hi)>>1;if(events[mid].tailDeparture<=t)lo=mid+1;else hi=mid}
    const index=Math.max(start,lo-1),a=model.nodes.byId.get(events[index].id);if(!a)return null;
    let x=a.x,y=a.y;
    const next=events[index+1];
    if(t>=events[index].tailDeparture&&next&&!next.breakBefore&&(index<headIndex||head.next)){
      if(!model.links.graph.get(events[index].id)?.has(next.id))return null;
      const b=model.nodes.byId.get(next.id),dt=next.tailDeparture-events[index].tailDeparture;
      if(!b||dt<0)return null;
      let f=dt?Math.max(0,Math.min(1,(t-events[index].tailDeparture)/dt)):1;
      if(index===headIndex){const hdt=next.arrival-event.departure,headFraction=hdt?Math.max(0,Math.min(1,(time-event.departure)/hdt)):0;f=Math.min(f,headFraction)}
      x=a.x+(b.x-a.x)*f;y=a.y+(b.y-a.y)*f;
    }
    let d='M'+x+' '+y;
    for(let i=index+1;i<=headIndex;i++){
      if(events[i].breakBefore||!model.links.graph.get(events[i-1].id)?.has(events[i].id))return null;
      const n=model.nodes.byId.get(events[i].id);if(!n)return null;d+='L'+n.x+' '+n.y;
    }
    d+='L'+head.x+' '+head.y;
    return {path:d,tail:{x,y}};
  }
  window.RTCTrainBody={prepare,body};
})();
