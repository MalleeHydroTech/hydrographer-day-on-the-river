import * as T from 'three';
import { ORIFICE_INSTALLATION } from './orifice-installation';
import { GCO_TOP_ABOVE_ORIFICE_MM, type RawHeadTool } from './raw-head';

/** A one-metre measuring face; its zero is held on the fixed GCO top. */
export function createRawHeadModel(tool: RawHeadTool): T.Group {
  const root = new T.Group();
  root.name = `${tool === 'tape' ? 'Metric tape' : 'Survey staff'} at fixed GCO top`;
  root.position.set(ORIFICE_INSTALLATION.chamber.x,
    ORIFICE_INSTALLATION.datum + GCO_TOP_ABOVE_ORIFICE_MM / 1000,
    ORIFICE_INSTALLATION.chamber.z);
  const face = new T.MeshStandardMaterial({color: tool === 'tape' ? '#e8c344' : '#f2eee0',roughness:.72,metalness:0,side:T.DoubleSide});
  const ink = new T.MeshBasicMaterial({color:'#1b2425',side:T.DoubleSide});
  const body = new T.Mesh(new T.BoxGeometry(tool === 'tape' ? .075 : .115,1.004,.009),face);
  body.position.y=.5;body.name='Fixed-zero measuring face';root.add(body);
  if (tool === 'tape') {
    // The tape retains its printed centimetre and decimetre graduations.
    for(let cm=0;cm<=100;cm++){
      const long=cm%10===0,mid=cm%5===0;
      const tick=new T.Mesh(new T.PlaneGeometry(long?.052:mid?.035:.021,.0017),ink);
      tick.position.set(.012,cm/100,.0055);
      root.add(tick);
    }
    return root;
  }

  // The survey staff uses a white E-face, with each 100 mm band reversing
  // direction and alternating black/red. Its zero remains at the GCO top.
  const colours = [ink, new T.MeshBasicMaterial({color:'#c93435',side:T.DoubleSide})];
  function mark(x: number, y: number, width: number, height: number, material: T.Material): void {
    const mesh = new T.Mesh(new T.PlaneGeometry(width,height),material);
    mesh.position.set(x,y,.0056);
    root.add(mesh);
  }
  for(let band=0;band<10;band++){
    const base=band*.1;
    const reversed=band%2===0;
    const material=colours[band%2];
    const stemX=reversed?-.024:.047;
    const armX=reversed?-.008:.022;
    mark(stemX,base+.075,.014,.05,material);
    for(const offset of [.055,.075,.095])mark(armX,base+offset,.064,.01,material);
    for(const offset of [.015,.035])mark(reversed?-.012:.034,base+offset,.039,.01,material);
    mark(.012,base+.1,.085,.0016,material);
  }
  // A broad base rule makes the physical zero visible in the close view.
  mark(.012,0,.085,.002,ink);
  return root;
}
