/* Export an SVG snapshot to a single landscape PDF without a server or library. */
"use strict";
(() => {
  function makePdf(jpeg,width,height){
    const encoder=new TextEncoder(),parts=[],offsets=[0];let size=0;
    const append=value=>{const bytes=typeof value==='string'?encoder.encode(value):value;parts.push(bytes);size+=bytes.length};
    const object=(number,content)=>{offsets[number]=size;append(number+' 0 obj\n');append(content);append('\nendobj\n')};
    append('%PDF-1.4\n');
    object(1,'<< /Type /Catalog /Pages 2 0 R >>');
    object(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /Chart 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4]=size;append('4 0 obj\n<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');append(jpeg);append('\nendstream\nendobj\n');
    const commands='q\n842 0 0 595 0 0 cm\n/Chart Do\nQ\n';object(5,'<< /Length '+encoder.encode(commands).length+' >>\nstream\n'+commands+'endstream');
    const xref=size;append('xref\n0 6\n0000000000 65535 f \n');for(let i=1;i<=5;i++)append(String(offsets[i]).padStart(10,'0')+' 00000 n \n');append('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }
  function snapshotSvg(svg){
    const clone=svg.cloneNode(true),source=[svg,...svg.querySelectorAll('*')],copies=[clone,...clone.querySelectorAll('*')];
    const properties=['display','visibility','fill','fill-opacity','stroke','stroke-opacity','stroke-width','stroke-dasharray','stroke-linecap','stroke-linejoin','opacity','paint-order','font-family','font-size','font-weight','font-style','text-anchor','shape-rendering'];
    for(let i=0;i<source.length;i++){const style=getComputedStyle(source[i]);for(const name of properties){const value=style.getPropertyValue(name);if(value)copies[i].style.setProperty(name,value)}}
    clone.setAttribute('xmlns','http://www.w3.org/2000/svg');clone.setAttribute('width',String(svg.clientWidth));clone.setAttribute('height',String(svg.clientHeight));
    return new XMLSerializer().serializeToString(clone);
  }
  async function exportView(svg,subtitle){
    if(!svg.clientWidth||!svg.clientHeight)throw new Error('The chart is not visible.');
    const content=snapshotSvg(svg),url=URL.createObjectURL(new Blob([content],{type:'image/svg+xml;charset=utf-8'}));
    try {
      const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('The chart could not be rendered for export.'));image.src=url});
      const canvas=document.createElement('canvas');canvas.width=2800;canvas.height=1979;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('The browser could not create the PDF image.');
      const theme=getComputedStyle(document.documentElement),background=theme.getPropertyValue('--surface-solid').trim()||'#fff',text=theme.getPropertyValue('--text').trim()||'#13283c',muted=theme.getPropertyValue('--muted').trim()||'#64778a';
      ctx.fillStyle=background;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle=text;ctx.font='bold 50px sans-serif';ctx.fillText('Stringline',72,78);ctx.fillStyle=muted;ctx.font='30px sans-serif';ctx.fillText(subtitle,72,125,canvas.width-144);
      const box={x:72,y:160,w:canvas.width-144,h:canvas.height-220},scale=Math.min(box.w/image.width,box.h/image.height),w=image.width*scale,h=image.height*scale;
      ctx.drawImage(image,box.x+(box.w-w)/2,box.y+(box.h-h)/2,w,h);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.96));if(!blob)throw new Error('The browser could not prepare the chart image.');
      const pdf=makePdf(new Uint8Array(await blob.arrayBuffer()),canvas.width,canvas.height),download=URL.createObjectURL(pdf),link=document.createElement('a');
      link.href=download;link.download='stringline-current-view.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(download),1000);
    } finally { URL.revokeObjectURL(url); }
  }
  window.StringlinePdf={makePdf,exportView};
})();
