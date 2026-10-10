/** Optional river diversions. These never award marks or alter measurements. */
export function fishingResult(cast:number):string {
  const outcomes=[
    'A small Murray cod. Back in you go, mate.',
    "Nothing. Time for Riddell's secret spot. The one that used to be a trout farm.",
    'A gum leaf. Excellent repeatability.',
    "If Riddell offers to show you where the horse bit him, keep your knees to yourself.",
    'A nibble, then nothing. The fish declined the site visit.',
    'A yabby lets go at the bank. No further correspondence.',
    "One little rainbow trout was enough for a one-nil lead. Then Riddell remembered his secret spot.",
    "Riddell's secret spot: excellent fishing, suspiciously well organised into channels and pools.",
  ];
  return outcomes[(Math.max(1,Math.floor(cast))-1)%outcomes.length];
}

export function meterQuip(turn:number):string {
  const lines=[
    'A few revolutions. Mick would know the rating.',
    'Before anyone opens PowerPoint, Mick has already produced the standard.',
    'Mick calls it the benchmark. The rest of the conference calls it inevitable.',
    'Still spins. Mick considers the matter settled.',
  ];
  return lines[(Math.max(1,Math.floor(turn))-1)%lines.length];
}

/** Notes found with the illustrative chart recorder. No visit marks depend on them. */
export function recorderFinding(step:number):string {
  const notes=[
    'The pen left a trace. The old clock has nearly stopped.',
    'A rise on the chart. The note beside it says: "Check the datum first."',
    'The peak arrived just as the chart paper ran low. Good timing, river.',
    'Last note: bring spare chart rolls next visit. Biscuits are not a substitute.',
  ];
  return notes[Math.max(0,Math.min(notes.length-1,Math.floor(step)))];
}
