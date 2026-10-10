import {fieldLevelDistances,fieldSightBalance,levelSightLabel,LEVEL_SIGHTS,type FieldLevelRun} from './field-survey';

const metres=(value:number|null|undefined)=>value===null||value===undefined?'':(value/1000).toFixed(3);
/** All values come from entered hairs. Geometric distances and physical HI
 * never fill blank book cells or replace a superseded observation. */
export function surveyDistanceBook(run:FieldLevelRun):string{
  if(!run.occupations)return '';
  const distances=fieldLevelDistances(run),balance=fieldSightBalance(run);
  const distanceRows=LEVEL_SIGHTS.map(sight=>{
    const entered=distances.find(row=>row.id===sight.id);
    return `<tr><td>${levelSightLabel(run,sight.id)}</td><td>${sight.setup}</td><td>${metres(entered?.upperMm)}</td><td>${metres(entered?.lowerMm)}</td><td>${metres(entered?.distanceMm)}</td></tr>`;
  }).join('');
  const balanceRows=balance.setups.map(setup=>`<tr><td>${setup.setup}</td><td>${metres(setup.backsightDistanceMm)}</td><td>${metres(setup.foresightDistanceMm)}</td><td>${metres(setup.signedDifferenceMm)}</td><td>${metres(setup.cumulativeDifferenceMm)}</td></tr>`).join('');
  const archived=(run.supersededObservations??[]).filter(item=>['reading','water-depth','distance','occupation'].includes(item.kind));
  const archiveRows=archived.map(item=>{
    const value=item.observation;
    const raw=item.kind==='distance'&&'upperMm' in value?`${metres(value.upperMm)} / ${metres(value.lowerMm)} m`
      :'valueMm' in value?`${metres(value.valueMm)} m`
      :'hiMm' in value?`x ${value.x.toFixed(2)}, z ${value.z.toFixed(2)} m; instrument height ${metres(value.instrumentHeightMm)} m`:'';
    const sight=LEVEL_SIGHTS.find(sight=>sight.id===item.id);
    const label=item.kind==='water-depth'?'Water depth':item.kind==='distance'?'Stadia hairs':item.kind==='occupation'?'Occupation':'Staff reading';
    return `<tr><td>${item.setup}</td><td>${sight?levelSightLabel(run,sight.id):'Tripod'}</td><td>${label}</td><td>${raw}</td><td>${item.occupationRevision??''}</td><td>${item.reason==='setup-1-changed'?'First setup moved':'Replaced'}</td></tr>`;
  }).join('');
  return `<section class="survey-distance-book"><h3>Sight distances</h3><div class="table-wrap"><table class="level-book"><thead><tr><th>Point</th><th>Set</th><th>Upper m</th><th>Lower m</th><th>Distance m</th></tr></thead><tbody>${distanceRows}</tbody></table></div><div class="table-wrap"><table class="level-book"><caption>Sight balance</caption><thead><tr><th>Set</th><th>BS distance m</th><th>FS distance m</th><th>BS - FS m</th><th>Cumulative m</th></tr></thead><tbody>${balanceRows}</tbody></table></div>${archived.length?`<details><summary>Superseded observations (${archived.length})</summary><div class="table-wrap"><table class="level-book"><thead><tr><th>Set</th><th>Point</th><th>Observation</th><th>Entered value / position</th><th>Occupation revision</th><th>Reason</th></tr></thead><tbody>${archiveRows}</tbody></table></div></details>`:''}</section>`;
}
