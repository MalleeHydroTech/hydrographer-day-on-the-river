import {describe,it,expect} from 'vitest';
import {surveyDistanceBook} from '../src/survey-distance-book';
import {createFieldLevelRun,placeSurveyOccupation,recordLevelDistance,recordLevelSight} from '../src/field-survey';
import {createSurveyOccupation} from '../src/survey-occupation';
import {fieldSurveyTargets} from '../src/survey-contacts';

const occupied=()=>{
  const run=createFieldLevelRun('book',0,0,456,992,'bed-depth',false,false,true);
  const occupation=createSurveyOccupation(-14,-4,1800,0,fieldSurveyTargets(456,992,80,{x:-14,z:-4}));
  return placeSurveyOccupation(run,1,occupation,0);
};
describe('entered-distance book and superseded evidence',()=>{
  it('preserves historical books and leaves a new book blank',()=>{
    expect(surveyDistanceBook(createFieldLevelRun('old',0,0,456,992))).toBe('');
    const html=surveyDistanceBook(occupied());
    expect(html).toContain('BS - FS m');expect(html).toContain('Water bed');
    expect(html).not.toContain('3.213');expect(html).not.toContain('9.928');
    expect(html).not.toContain('Superseded observations');
  });
  it('propagates imperfect typed hairs into the book rather than true geometric distance',()=>{
    let run=occupied();
    run=recordLevelDistance(run,'bm-bs',280,150,1);
    run=recordLevelDistance(run,'tbm-fs',790,630,1);
    const html=surveyDistanceBook(run);
    expect(html).toContain('<td>0.280</td><td>0.150</td><td>13.000</td>');
    expect(html).toContain('<td>13.000</td><td>16.000</td><td>-3.000</td><td>-3.000</td>');
    expect(html).not.toContain('9.928');expect(html).not.toContain('16.898');
  });
  it('retains old typed values in a separate visible archive after the tripod moves',()=>{
    let run=occupied();run=recordLevelSight(run,'bm-bs',215,1);run=recordLevelDistance(run,'bm-bs',280,150,1);
    const moved=createSurveyOccupation(-14.1,-4,1800,1,fieldSurveyTargets(456,992,80,{x:-14.1,z:-4}));
    run=placeSurveyOccupation(run,1,moved,2);
    const html=surveyDistanceBook(run);
    expect(html).toContain('Superseded observations (3)');
    expect(html).toContain('0.215 m');expect(html).toContain('0.280 / 0.150 m');
    expect(html).not.toContain('<td>0.280</td><td>0.150</td><td>13.000</td>');
    expect(html).toContain('Occupation revision');
  });
});
