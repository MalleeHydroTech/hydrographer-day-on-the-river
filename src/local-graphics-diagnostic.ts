import type {GraphicsFailure} from './graphics-health';

function sourceExcerpt(source:string,log:string){
  const lines=source.split('\n'),numbers=[...log.matchAll(/(?:ERROR|WARNING):\s*\d+:(\d+)/g)].map(match=>Number(match[1]));
  const context=numbers.slice(0,8).map(line=>lines.slice(Math.max(0,line-6),line+5).map((value,index)=>`${Math.max(1,line-5)+index}: ${value}`).join('\n')).join('\n');
  return (context+'\n'+source).slice(0,28000);
}

/** Opt-in, development-only report to the same local preview. No remote telemetry. */
export async function saveLocalGraphicsDiagnostic(failure:GraphicsFailure,canvas:HTMLCanvasElement,loading:HTMLElement){
  const gl=canvas.getContext('webgl2'),shader=failure.shader;
  const data={code:failure.code,browser:navigator.userAgent,profile:canvas.dataset.graphicsProfile,
    isolation:new URLSearchParams(location.search).get('graphics-isolate'),
    context:gl?.getContextAttributes(),renderer:gl?.getParameter(gl.RENDERER),vendor:gl?.getParameter(gl.VENDOR),
    shader:shader?{contextLost:shader.contextLost,vertexCompiled:shader.vertexCompiled,fragmentCompiled:shader.fragmentCompiled,linked:shader.linked,
      program:shader.program.slice(0,4000),vertex:shader.vertex.slice(0,4000),fragment:shader.fragment.slice(0,4000),
      vertexSource:sourceExcerpt(shader.vertexSource,shader.vertex),fragmentSource:sourceExcerpt(shader.fragmentSource,shader.fragment)}:null};
  const status=document.createElement('p');status.textContent='Saving local graphics diagnostic...';loading.append(status);
  try {
    const response=await fetch('/api/graphics-diagnostic',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    if(!response.ok)throw Error('Diagnostic unavailable');
    status.textContent='Graphics diagnostic saved on your computer.';
  }catch{status.textContent='Could not save the graphics diagnostic.';}
}
