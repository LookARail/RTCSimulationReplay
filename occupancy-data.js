/* Siding sections and observed head-to-tail occupancy. */
"use strict";
(() => {
  const edgeKey=(a,b)=>a<b?a+'|'+b:b+'|'+a;
  function sections(model){
    const graph=new Map(),edges=new Map();
    for(const link of model.links.links){if(!/^(?:controlled siding|siding)$/i.test(link.type))continue;const key=edgeKey(link.a,link.b);if(edges.has(key))continue;edges.set(key,link);for(const [a,b] of [[link.a,link.b],[link.b,link.a]]){if(!graph.has(a))graph.set(a,new Set());graph.get(a).add(b)}}
    const seen=new Set(),result=[],byEdge=new Map();
    for(const first of graph.keys()){if(seen.has(first))continue;const nodes=[],todo=[first];seen.add(first);while(todo.length){const id=todo.pop();nodes.push(id);for(const next of graph.get(id))if(!seen.has(next)){seen.add(next);todo.push(next)}}
      nodes.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));const ends=nodes.filter(id=>graph.get(id).size===1),label=(ends.length===2?ends:nodes).slice(0,ends.length===2?2:1).join(' – ')+(ends.length===2?'':' · '+nodes.length+' nodes');const subdivisions=[...new Set(nodes.map(id=>model.nodes.byId.get(id)?.subdivision||''))];const index=result.length,section={label,nodes,ends:ends.length===2?ends:[],subdivisions,links:[],intervals:[],incomplete:0};result.push(section);for(const id of nodes)for(const other of graph.get(id)){const key=edgeKey(id,other);if(!byEdge.has(key)){byEdge.set(key,index);section.links.push(edges.get(key))}}
    }
    for(const train of model.history.trains){let active=null;const flush=()=>{if(active){result[active.index].intervals.push(active);active=null}};const events=train.events;
      for(let i=0;i+1<events.length;i++){const a=events[i],b=events[i+1],index=!b.breakBefore?byEdge.get(edgeKey(a.id,b.id)):undefined;
        if(index===undefined||!model.links.graph.get(a.id)?.has(b.id)||!Number.isFinite(a.departure)||!Number.isFinite(b.arrival)||!Number.isFinite(b.tailDeparture)||b.arrival<a.departure||b.tailDeparture<b.departure){if(index!==undefined)result[index].incomplete++;flush();continue}
        const start=Math.max(a.departure,train.seed?.start??-Infinity),end=Math.min(b.tailDeparture,train.seed?.end??Infinity);if(end<=start){flush();continue}if(active&&active.index===index&&start<=active.end){active.end=Math.max(active.end,end)}else{flush();active={index,start,end,symbol:train.symbol,displaySymbol:train.displaySymbol||train.symbol,via:train.via}};
      }flush();
    }
    return result.sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
  }
  function occupied(intervals,start,end){if(!(end>start))return 0;const clipped=intervals.map(x=>[Math.max(start,x.start),Math.min(end,x.end)]).filter(x=>x[1]>x[0]).sort((a,b)=>a[0]-b[0]);let total=0,left=null,right=null;for(const [a,b] of clipped){if(left===null){left=a;right=b}else if(a<=right)right=Math.max(right,b);else{total+=right-left;left=a;right=b}}return left===null?0:total+right-left}
  function defaultSubdivision(model){const count=new Map();for(const train of model.history.trains)for(const event of train.events){const node=model.nodes.byId.get(event.id);if(node?.subdivision&&Number.isFinite(node.fieldMarker))count.set(node.subdivision,(count.get(node.subdivision)||0)+1)}return [...count].sort((a,b)=>b[1]-a[1])[0]?.[0]??null}
  window.RTCOccupancyData={sections,occupied,defaultSubdivision};
})();
