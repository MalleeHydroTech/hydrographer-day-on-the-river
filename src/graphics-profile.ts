export type GraphicsProfile = 'standard' | 'compatible';

/** Touch phones use the conservative path, including when requesting desktop pages. */
export function chooseGraphicsProfile(search: string, device: { touch: boolean; width: number; height: number }): GraphicsProfile {
  const requested = new URLSearchParams(search).get('graphics');
  if (requested === 'standard' || requested === 'compatible') return requested;
  return device.touch && Math.min(device.width, device.height) <= 600 ? 'compatible' : 'standard';
}

export function graphicsSettings(profile: GraphicsProfile, devicePixelRatio: number) {
  return profile === 'compatible'
    ? { antialias: false, preserveDrawingBuffer: false, pixelRatio: 1, shadowMapSize: 1024, environment: false, shadows:false }
    : { antialias: true, preserveDrawingBuffer: true, pixelRatio: Math.min(devicePixelRatio, 1.65), shadowMapSize: 2048, environment: true, shadows:true };
}
