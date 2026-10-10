import {describe,it,expect} from 'vitest';
import * as T from 'three';
import {loadGeometryModel} from './load-model';

describe('exported HS40 operator controls',()=>{
  it('keeps the Series II controls and test accessory independently selectable',async()=>{
    const scene=await loadGeometryModel('station-cabinet.glb');
    const contracts=[
      ['hs40_river_valve_handle','river_line_open_close_purge'],
      ['hs40_calibrate_valve_handle','calibrate_open'],
      ['hs40_bubble_rate_knob','bubble_rate_adjustment'],
      ['hs40_rate_lock_screw','bubble_rate_lock'],
      ['hs40_test_port_socket','quick_test_port'],
      ['hs40_test_kit','pick_up_test_kit'],
      ['hs40_test_orifice','immerse_test_orifice'],
    ] as const;
    const pivots=contracts.map(([name,role])=>{
      const pivot=scene.getObjectByName(name);
      expect(pivot,name).toBeDefined();
      expect(pivot!.userData.hs40Control).toBe(role);
      let meshes=0;pivot!.traverse(child=>{if(child instanceof T.Mesh)meshes++;});
      expect(meshes).toBeGreaterThan(0);
      return pivot!;
    });
    expect(new Set(pivots).size).toBe(contracts.length);
    const river=pivots[0],calibrate=pivots[1];
    // Close-view hardware can be rebuilt without moving the control hit targets.
    // These are the authored Series II coordinates within the HS40 enclosure.
    const fixedPositions:Record<string,[number,number,number]>={
      hs40_river_valve_handle:[-.026,.415,0],
      hs40_calibrate_valve_handle:[.052,.346,0],
      hs40_bubble_rate_knob:[.052,.279,0],
      hs40_rate_lock_screw:[.079,.278,0],
      hs40_test_port_socket:[.052,.417,0],
      hs40_test_kit:[.340,.540,.160],
    };
    for(const [name,expected] of Object.entries(fixedPositions)){
      const actual=scene.getObjectByName(name)!.position.toArray();
      actual.forEach((coordinate,index)=>expect(coordinate,`${name} axis ${index}`).toBeCloseTo(expected[index],5));
    }
    expect(river.userData.positionRadians.open).toBeCloseTo(-Math.PI/2);
    expect(river.userData.positionRadians.purge).toBeCloseTo(Math.PI/2);
    expect(calibrate.userData.positionRadians.open).toBe(0);
    expect(scene.getObjectByName('hs40_test_port')?.userData.hs40Control).toBe('quick_test_port');
    expect(scene.getObjectByName('hs23qc_test_kit')).toBeDefined();
    expect(scene.getObjectByName('hs40_test_kit')?.userData.portable).toBe(true);
    const parkedKit=scene.getObjectByName('hs40_test_kit')!;
    expect(parkedKit.userData.parkedLocalBlender).toEqual([.34,-.16,.54]);
    // The fitting must be in front of the DIN terminals. A front-facing
    // pointer ray aimed at it should encounter the portable kit first.
    const door=scene.getObjectByName('cabinet_door_hinge')!;
    door.rotation.y=-1.9;
    scene.updateMatrixWorld(true);
    const plugTarget=parkedKit.localToWorld(new T.Vector3(0,0,.038));
    const frontRay=new T.Raycaster(plugTarget.clone().add(new T.Vector3(0,0,2)),new T.Vector3(0,0,-1));
    const hits=frontRay.intersectObject(scene,true);
    let hit:T.Object3D|null|undefined=hits[0]?.object;
    while(hit&&!hit.parent?.name.startsWith('hs40_test_kit'))hit=hit.parent;
    expect(hit?.parent?.name).toBe('hs40_test_kit');
    const needle=scene.getObjectByName('hs40_receiver_needle');
    expect(needle?.userData.pressureRangeKpa).toEqual([0,1000]);
    expect(needle?.children.some(child=>child instanceof T.Mesh)).toBe(true);
    const lamp=scene.getObjectByName('hs40_controller_status_led');
    expect(lamp?.userData.hs40Indicator).toBe('controller_status_led');
    expect(lamp?.userData.normalMode).toBe('green flash 1 Hz');
    expect(lamp?.userData.pumpingMode).toBe('steady white');
    expect(lamp?.children.filter(child=>child instanceof T.Mesh)).toHaveLength(1);
    expect(scene.getObjectByName('wl3100_screen')).toBeInstanceOf(T.Mesh);
  });
});
