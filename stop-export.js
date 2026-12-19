/* Export numeric statistics without rounding away uncertainty. */
'use strict';
window.RTCStopExport=(()=>{
  function csvCell(value){
    let s=String(value??'');if(/^[\t\r\n ]*[=+@-]/.test(s))s="'"+s;
    return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
  }
  function number(value){return Number.isFinite(value)?String(Number(value.toFixed(6))):''}
  function range(min,max){const a=number(min),b=number(max);return a&&b&&a!==b?a+'–'+b:a}
  function make(rows,percentile=85){
    const extra=percentile!==50&&percentile!==85;
    const headers=['Train','Stop time (seconds)','Stop %','Runtime (seconds)','Runtime P50 (seconds)','Runtime P85 (seconds)'];if(extra)headers.push(`Runtime P${percentile} (seconds)`);
    const lines=[headers.join(',')];
    for(const row of rows){const v=row.values,fields=[csvCell(row.group.symbol),range(v.stop,v.stopMax),range(v.ratio==null?null:v.ratio*100,v.ratioMax==null?null:v.ratioMax*100),number(v.trip),number(v.tripP50),number(v.tripP85)];if(extra)fields.push(number(v.tripPercentile));lines.push(fields.join(','))}
    return '\uFEFF'+lines.join('\r\n')+'\r\n';
  }
  return {make};
})();
