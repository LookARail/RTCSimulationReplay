/* Derive a simulation window only when both period metadata and clock alignment are available. */
'use strict';
window.RTCPeriod=(()=>{
  const names=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const duration=value=>{const m=(value||'').match(/(\d+):(\d{1,2}):(\d{1,2})/);return m?+m[1]*86400+ +m[2]*3600+ +m[3]*60:null};
  function parse(summary,option){
    let m=(summary||'').match(/Simulation start time:\s*(Su|Mo|Tu|We|Th|Fr|Sa):(\d{1,2}):(\d{2})[\s\S]*?Duration:\s*([\d:]+)[\s\S]*?Warm-up exclusion:\s*([\d:]+)[\s\S]*?Cool-down period:\s*([\d:]+)/i);
    if(m){const day=names.findIndex(n=>n.startsWith(m[1].toLowerCase()));return {day,tod:+m[2]*3600+ +m[3]*60,duration:duration(m[4]),warmup:duration(m[5]),cooldown:duration(m[6]),source:'SUMMARY'}}
    const get=key=>(option||'').match(new RegExp('^\\s*'+key+'\\s*:\\s*(.+)$','im'))?.[1]?.trim();
    const day=names.indexOf((get('Simulation begin day')||'').toLowerCase()),time=(get('Simulation begin time \\(HH:MM\\)')||'').match(/^(\d+):(\d+)/);
    const dur=duration(get('Simulation duration \\(DD:HH:MM\\)')),warmup=duration(get('Warm-up statistical exclusion \\(DD:HH:MM\\)')),cooldown=duration(get('Cool-down statistical exclusion \\(DD:HH:MM\\)'));
    return day>=0&&time&&dur!=null&&warmup!=null&&cooldown!=null?{day,tod:+time[1]*3600+ +time[2]*60,duration:dur,warmup,cooldown,source:'OPTION'}:null;
  }
  function derive(sources,votes,earliest){
    const p=parse(sources.summary,sources.option);if(!p||p.duration<=0||p.warmup+p.cooldown>=p.duration||p.duration>7*86400||p.tod>=86400)return null;
    const counts=Array(7).fill(0);for(const vote of votes||[])counts[vote]++;const best=Math.max(...counts),total=counts.reduce((a,b)=>a+b,0);if(best<3||best/total<.8)return null;
    const offset=counts.indexOf(best),localDay=Math.floor((earliest-18000)/86400),startDay=localDay-((localDay+offset-p.day+700000)%7);let start=startDay*86400+p.tod+18000;if(start>earliest)start-=7*86400;
    if(earliest>=start+p.duration)return null;
    return {...p,start,end:start+p.duration};
  }
  function range(period,includeWarmup,includeCooldown){return {start:period.start+(includeWarmup?0:period.warmup),end:period.end-(includeCooldown?0:period.cooldown)}}
  return {parse,derive,range};
})();
