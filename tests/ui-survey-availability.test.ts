import { describe, expect, it } from 'vitest';
import { FieldInterface } from '../src/ui';
import { createInitialVisitState } from '../src/domain/state';
import { createFieldLevelRun } from '../src/field-survey';
import type { VisitState } from '../src/domain/types';

function panel(site: 'benchmark' | 'benchmark-2', fields: Partial<VisitState> = {}) {
  const ui = Object.create(FieldInterface.prototype) as Record<string, any>;
  ui.state = { ...createInitialVisitState({ runId: 'availability-test' }), ...fields };
  const html: string = ui.panelContent(site);
  return { html, surveyButton: html.match(/<button[^>]*data-ui="survey-scope"[^>]*>.*?<\/button>/)![0] };
}

describe('survey availability feedback', () => {
  it.each(['benchmark', 'benchmark-2'] as const)('identifies the missing level kit at %s even with a raw-reading staff', site => {
    const { html, surveyButton } = panel(site, { rawHeadTool: 'staff' });
    expect(surveyButton).toContain(' disabled');
    expect(surveyButton).toContain('aria-describedby="survey-availability"');
    expect(html).toContain('<p id="survey-availability" class="small-text muted">Level kit is in the vehicle.</p>');
    expect(html).not.toContain('No level run started');
  });

  it('explains why the TBM cannot start a run when the level kit is carried', () => {
    const { html, surveyButton } = panel('benchmark-2', { surveyKitCarried: true });
    expect(surveyButton).toContain(' disabled');
    expect(surveyButton).toContain('aria-describedby="survey-availability"');
    expect(html).toContain('<p id="survey-availability" class="small-text muted">No level run started at BMGS425010.</p>');
    expect(html).not.toContain('Level kit is in the vehicle.');
  });

  it('leaves starting at the permanent mark enabled without a redundant reason', () => {
    const { html, surveyButton } = panel('benchmark', { surveyKitCarried: true });
    expect(surveyButton).toContain('>Set up level</button>');
    expect(surveyButton).not.toContain(' disabled');
    expect(surveyButton).not.toContain('aria-describedby');
    expect(html).not.toContain('survey-availability');
  });

  it.each(['benchmark', 'benchmark-2'] as const)('leaves an active carried-kit run enabled at %s without a stale reason', site => {
    const activeLevelRun = createFieldLevelRun('active', 0, 0, 456, 992);
    const { html, surveyButton } = panel(site, { surveyKitCarried: true, activeLevelRun });
    expect(surveyButton).toContain('>Continue level run</button>');
    expect(surveyButton).not.toContain(' disabled');
    expect(surveyButton).not.toContain('aria-describedby');
    expect(html).not.toContain('survey-availability');
  });
});
