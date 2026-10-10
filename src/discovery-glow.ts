import * as T from 'three';
import { visibilityAt } from './site';

/** A reflected glint, revealed only within the same sight rules as the landscape. */
export class DiscoveryGlow {
  readonly mesh:T.Mesh<T.PlaneGeometry,T.MeshBasicMaterial>;
  readonly ring:T.Mesh<T.RingGeometry,T.MeshBasicMaterial>|null;
  private anchor:T.Vector3;
  constructor(position:T.Vector3,private phase=0,groundY:number|null=null,ringRadius=.42,private ringContrast=0){
    const size=64,pixels=new Uint8Array(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const dx=(x+.5)/size*2-1,dy=(y+.5)/size*2-1,r=Math.hypot(dx,dy);
      const a=Math.max(0,1-r),i=(y*size+x)*4;
      pixels[i]=255;pixels[i+1]=224;pixels[i+2]=151;
      pixels[i+3]=Math.round(255*(a**4*.6+Math.exp(-(dx*dx+dy*dy)*150)*.4));
    }
    const texture=new T.DataTexture(pixels,size,size,T.RGBAFormat);texture.needsUpdate=true;
    texture.colorSpace=T.SRGBColorSpace;
    this.mesh=new T.Mesh(new T.PlaneGeometry(.75,.75),new T.MeshBasicMaterial({
      map:texture,transparent:true,opacity:.5,depthWrite:false,depthTest:true,
      blending:T.AdditiveBlending,toneMapped:false,
    }));
    this.anchor=position.clone();this.mesh.position.copy(position);
    this.mesh.name='Subtle discovery glint';this.mesh.userData.inspectionHidden=true;
    this.ring=groundY===null?null:new T.Mesh(new T.RingGeometry(ringRadius*.76,ringRadius,32),new T.MeshBasicMaterial({
      color:ringContrast>0?'#f2daa2':'#dcc07b',transparent:true,opacity:.30,depthWrite:false,depthTest:true,
      side:T.DoubleSide,toneMapped:false,
    }));
    if(this.ring&&groundY!==null){
      this.ring.name='Subtle discovery ground ring';
      this.ring.position.set(position.x,groundY+.06,position.z);
      this.ring.rotation.x=-Math.PI/2;
      this.ring.userData.inspectionHidden=true;
    }
  }
  update(player:{x:number;z:number},camera:T.Camera,time:number,reduced:boolean,hidden:boolean){
    const visibility=visibilityAt(player,this.anchor);
    this.mesh.visible=!hidden&&visibility>.04;
    if(this.ring)this.ring.visible=this.mesh.visible;
    if(!this.mesh.visible)return;
    const pulse=reduced?.5:.5+.5*Math.sin(time*1.65+this.phase);
    this.mesh.material.opacity=(.36+pulse*.28)*visibility;
    this.mesh.scale.setScalar(.83+pulse*.14);
    this.mesh.quaternion.copy(camera.quaternion);
    this.mesh.position.y=this.anchor.y+(reduced?0:Math.sin(time*.8+this.phase)*.025);
    if(this.ring){
      this.ring.material.opacity=(.25+pulse*.16+this.ringContrast)*visibility;
      this.ring.scale.setScalar(reduced?1:.94+pulse*.10);
    }
  }
  dispose(){this.mesh.geometry.dispose();this.mesh.material.map?.dispose();this.mesh.material.dispose();this.ring?.geometry.dispose();this.ring?.material.dispose();}
}
