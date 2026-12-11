/* Export numeric statistics without rounding away uncertainty. */
'use strict';
window.RTCStopExport=(()=>{
  function csvCell(value){
    let s=String(value??'');if(/^[\t\r\n ]*[=+@-]/.test(s))s="'"+s;
    return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
  }
  function number(value){return Number.isFinite(value)?String(Number(value.toFixed(6))):''}
  function make(rows){
    const lines=[['Train','Stop min (seconds)','Stop max (seconds)','Stop % min','Stop % max','Trip (seconds)'].join(',')];
    for(const row of rows){const v=row.values;lines.push([csvCell(row.group.symbol),number(v.stop),number(v.stopMax),number(v.ratio==null?null:v.ratio*100),number(v.ratioMax==null?null:v.ratioMax*100),number(v.trip)].join(','))}
    return '\uFEFF'+lines.join('\r\n')+'\r\n';
  }
  return {make};
})();
