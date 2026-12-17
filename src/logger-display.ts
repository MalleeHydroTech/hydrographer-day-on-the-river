import type { VisitState } from './domain/types';
import { loggerFace } from './visit';
import type {IrisMenu} from './iris-menu';

/** One authored LCD surface for both the physical logger and its photograph. */
export const LOGGER_DISPLAY_SIZE = { width: 512, height: 256 } as const;
export const WL3100_DISPLAY_SIZE = { width: 640, height: 160 } as const;
export interface LoggerDisplayStrings {
  rawLevel: string;
  waterLevel: string;
  battery: string;
}
export interface LoggerDisplayRect { x: number; y: number; width: number; height: number }

/** Formatting only. The visit model owns every instrument reading and datum. */
export function loggerDisplayStrings(state: VisitState): LoggerDisplayStrings {
  const face = loggerFace(state);
  return {
    rawLevel: `${(face.rawLevelMm / 1000).toFixed(3)} m`,
    waterLevel: `${(face.waterLevelMm / 1000).toFixed(3)} m`,
    battery: `${face.batteryVolts.toFixed(1)} V`,
  };
}

type DisplayContext = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'translate' | 'scale' | 'fillRect' | 'fillText' |
  'fillStyle' | 'font' | 'textAlign' | 'textBaseline' | 'globalAlpha' |
  'shadowBlur' | 'shadowOffsetX' | 'shadowOffsetY' | 'shadowColor'>;

/** Paint only the active LCD area. The enclosing physical model owns its bezel.
 * Both consumers get identical labels, values, precision and units. The returned
 * strings also let a caller refresh its CanvasTexture only when values change.
 * A 2:1 destination preserves glyph proportions; other ratios fit the same layout.
 */
export function drawLoggerDisplay(
  context: DisplayContext,
  state: VisitState,
  rect: LoggerDisplayRect = { x: 0, y: 0, ...LOGGER_DISPLAY_SIZE },
  menu?: IrisMenu,
): LoggerDisplayStrings {
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) {
    throw new RangeError('Logger display needs a finite, positive rectangle.');
  }
  const strings = loggerDisplayStrings(state);
  context.save();
  try {
    context.translate(rect.x, rect.y);
    context.scale(rect.width / LOGGER_DISPLAY_SIZE.width, rect.height / LOGGER_DISPLAY_SIZE.height);
    context.globalAlpha = 1;
    context.shadowBlur = context.shadowOffsetX = context.shadowOffsetY = 0;
    context.shadowColor = 'transparent';
    context.fillStyle = '#b6c79a'; context.fillRect(0, 0, 512, 256);
    context.fillStyle = '#a4b587'; context.fillRect(0, 0, 512, 52);
    context.fillStyle = '#263728'; context.textBaseline = 'middle'; context.textAlign = 'left';
    if(menu){
      context.font='bold 24px monospace';context.fillText('000902  TAVI CREEK',22,28);
      context.font='40px monospace';
      if(menu.screen==='power'){
        context.fillText('POWER SUPPLY',22,82);
        context.fillText(`Battery   ${strings.battery}`,22,145);
        context.fillText(`Solar     ${loggerFace(state).solarVolts.toFixed(1)} V`,22,208);
      }else if(menu.screen==='menu'){
        context.fillText('MAIN MENU',22,82);context.fillText('> Sensors',22,140);
      }else if(menu.screen==='sensors'){
        context.fillText('SENSORS',22,82);
        context.fillText(`${menu.selection===0?'>':' '} Raw level`,22,135);
        context.fillText(`${menu.selection===1?'>':' '} Gauge height`,22,185);
      }else{
        context.fillText(menu.selection===0?'RAW LEVEL':'GAUGE HEIGHT',22,85);
        context.font='bold 48px monospace';context.fillText(menu.selection===0?strings.rawLevel:strings.waterLevel,22,158);
      }
      return strings;
    }
    context.font = 'bold 24px monospace'; context.fillText('BATTERY', 22, 28);
    context.textAlign = 'right'; context.fillText(strings.battery, 490, 28);
    context.fillStyle = '#61774c'; context.fillRect(20, 53, 472, 1);
    context.fillStyle = '#263728'; context.textAlign = 'left';
    context.font = 'bold 22px monospace'; context.fillText('RAW LEVEL', 22, 80);
    context.font = 'bold 43px monospace'; context.textAlign = 'right'; context.fillText(strings.rawLevel, 488, 116);
    context.textAlign = 'left'; context.font = 'bold 22px monospace'; context.fillText('WATER LEVEL', 22, 163);
    context.textAlign = 'right'; context.font = 'bold 55px monospace'; context.fillText(strings.waterLevel, 488, 210);
  } finally {
    context.restore();
  }
  return strings;
}

/** Simulated WL3100 level page. This site leaves the sensor's calculated offset
 * at zero: its level is pressure head above the orifice, matching iRIS RAW LEVEL.
 * The logger applies the fixed orifice datum once to obtain WATER LEVEL.
 * The manufacturer's firmware revision is deliberately not invented here.
 */
export function drawWL3100Display(context:DisplayContext,state:VisitState,
  rect:LoggerDisplayRect={x:0,y:0,...WL3100_DISPLAY_SIZE}){
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) {
    throw new RangeError('WL3100 display needs a finite, positive rectangle.');
  }
  const strings=loggerDisplayStrings(state);
  context.save();
  try{
    context.translate(rect.x,rect.y);context.scale(rect.width/640,rect.height/160);
    context.globalAlpha=1;context.shadowBlur=context.shadowOffsetX=context.shadowOffsetY=0;
    context.shadowColor='transparent';
    context.fillStyle='#adbd88';context.fillRect(0,0,640,160);
    context.fillStyle='#243321';context.font='bold 47px monospace';context.textBaseline='middle';context.textAlign='left';
    context.fillText('WL3100',20,42);context.fillText(`Level ${strings.rawLevel}`,20,119);
  }finally{context.restore();}
  return strings.rawLevel;
}
